import assert from 'node:assert/strict'
import test from 'node:test'
import { createSseParser } from '../src/utils/sse.js'

function toAsciiEscapedJson(obj) {
	return JSON.stringify(obj).replace(/[^\x20-\x7e]/g, (c) =>
		'\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')
	)
}

test('parses ASCII-safe SSE JSON across arbitrary byte splits including multi-byte emoji', () => {
	const received = []
	const parser = createSseParser({
		onEvent: (data, meta) => received.push({ data, meta })
	})

	const frames = [
		`: ping\n\n`,
		`event: chat\ndata: ${toAsciiEscapedJson({ seq: 1, phase: 'context', label: '正在读取沐芽记录🌱' })}\n\n`,
		`event: chat\ndata: ${toAsciiEscapedJson({ seq: 2, phase: 'delta', text: '今天光线柔和，' })}\r\n\r\n`,
		`event: chat\ndata: ${toAsciiEscapedJson({ seq: 3, phase: 'done', degraded: false })}\n\n`
	].join('')

	const bytes = new TextEncoder().encode(frames)
	for (let i = 0; i < bytes.length; i++) {
		parser.feed(bytes.slice(i, i + 1).buffer)
	}
	const summary = parser.end()

	assert.equal(summary.framesProcessed, 3)
	assert.equal(summary.sawDone, true)
	assert.equal(summary.truncated, false)
	assert.deepEqual(received.map((item) => item.data), [
		{ seq: 1, phase: 'context', label: '正在读取沐芽记录🌱' },
		{ seq: 2, phase: 'delta', text: '今天光线柔和，' },
		{ seq: 3, phase: 'done', degraded: false }
	])
})

test('decodes raw UTF-8 Chinese + 4-byte Emoji safely even when split mid-codepoint', () => {
	const events = []
	const parser = createSseParser({ onEvent: (e) => events.push(e) })
	const raw = `event: chat\ndata: ${JSON.stringify({ seq: 1, phase: 'delta', text: '沐芽🌱生长中' })}\n\n`
	const bytes = new TextEncoder().encode(raw)

	// Cut through UTF-8 multi-byte character boundaries byte-by-byte
	for (let i = 0; i < bytes.length; i += 2) {
		parser.feed(bytes.subarray(i, i + 2))
	}
	const res = parser.end()

	assert.equal(res.framesProcessed, 1)
	assert.equal(res.truncated, true)
	assert.equal(events[0].text, '沐芽🌱生长中')
})

test('handles split CRLF, duplicate seq dedup, multi-line data and drops incomplete tail frame', () => {
	const events = []
	const parser = createSseParser({ onEvent: (e) => events.push(e) })

	parser.feed(new TextEncoder().encode('data: {"seq":1,"phase":"delta",\r'))
	parser.feed(new TextEncoder().encode('\ndata: "text":"hi"}\r\n\r\n'))
	// Duplicate seq should be ignored
	parser.feed('data: {"seq":1,"phase":"delta","text":"dup"}\n\n')
	// Incomplete tail without blank line must be discarded
	parser.feed('data: {"seq":2,"phase":"done"}')

	const res = parser.end()
	assert.equal(res.framesProcessed, 1)
	assert.equal(events.length, 1)
	assert.deepEqual(events[0], { seq: 1, phase: 'delta', text: 'hi' })
})
