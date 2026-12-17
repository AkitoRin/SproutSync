/**
 * 跨端 SSE (Server-Sent Events) 流式分帧解析器
 *
 * 兼容：
 *   - 微信小程序 uni.request({ enableChunked: true }) 的 onChunkReceived ArrayBuffer 回调
 *   - H5 Fetch ReadableStream (Uint8Array)
 *   - 任意大小分块、跨块截断 \r\n、多字节 UTF-8 跨块切分、ASCII 安全 JSON (\uXXXX)
 *   - 心跳注释（: ping）、多行 data 拼接、seq 去重、异常断连丢弃半截尾帧
 */

const DEFAULT_MAX_FRAME_BYTES = 128 * 1024
const DEFAULT_MAX_BUFFER_BYTES = 512 * 1024

function toBytes(chunk) {
	if (chunk == null) return null
	if (chunk instanceof Uint8Array) return chunk
	if (typeof ArrayBuffer !== 'undefined' && chunk instanceof ArrayBuffer) {
		return new Uint8Array(chunk)
	}
	if (ArrayBuffer.isView && ArrayBuffer.isView(chunk)) {
		return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
	}
	return null
}

/** Stateful pure-JS UTF-8 byte decoder (works even where global TextDecoder is absent in old MP runtimes). */
function createUtf8ByteDecoder() {
	let pending = []
	let expected = 0

	function pushCp(out, cp) {
		if (cp <= 0xffff) {
			out.push(String.fromCharCode(cp))
		} else {
			const adj = cp - 0x10000
			out.push(String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff)))
		}
	}

	function flushInvalid(out) {
		if (pending.length) {
			out.push('\ufffd')
			pending = []
			expected = 0
		}
	}

	return {
		decode(bytes, flush = false) {
			const out = []
			if (bytes && bytes.length) {
				let fastAscii = pending.length === 0
				if (fastAscii) {
					for (let i = 0; i < bytes.length; i++) {
						if (bytes[i] >= 0x80) {
							fastAscii = false
							break
						}
					}
					if (fastAscii) {
						// 分片拼接避免极长数组 apply 栈溢出
						const CHUNK = 8192
						for (let i = 0; i < bytes.length; i += CHUNK) {
							out.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK)))
						}
						return out.join('')
					}
				}

				for (let i = 0; i < bytes.length; i++) {
					const b = bytes[i]
					if (expected === 0) {
						if (b < 0x80) {
							out.push(String.fromCharCode(b))
						} else if ((b & 0xe0) === 0xc0 && b >= 0xc2) {
							pending = [b]
							expected = 2
						} else if ((b & 0xf0) === 0xe0) {
							pending = [b]
							expected = 3
						} else if ((b & 0xf8) === 0xf0 && b <= 0xf4) {
							pending = [b]
							expected = 4
						} else {
							out.push('\ufffd')
						}
					} else if ((b & 0xc0) === 0x80) {
						pending.push(b)
						if (pending.length === expected) {
							let cp
							if (expected === 2) {
								cp = ((pending[0] & 0x1f) << 6) | (pending[1] & 0x3f)
							} else if (expected === 3) {
								cp = ((pending[0] & 0x0f) << 12) | ((pending[1] & 0x3f) << 6) | (pending[2] & 0x3f)
							} else {
								cp = ((pending[0] & 0x07) << 18) | ((pending[1] & 0x3f) << 12) |
									((pending[2] & 0x3f) << 6) | (pending[3] & 0x3f)
							}
							const valid =
								(expected === 2 && cp >= 0x80) ||
								(expected === 3 && cp >= 0x800 && (cp < 0xd800 || cp > 0xdfff)) ||
								(expected === 4 && cp >= 0x10000 && cp <= 0x10ffff)
							if (valid) pushCp(out, cp)
							else out.push('\ufffd')
							pending = []
							expected = 0
						}
					} else {
						flushInvalid(out)
						i -= 1
					}
				}
			}
			if (flush) flushInvalid(out)
			return out.join('')
		}
	}
}

export function createSseParser({
	onEvent,
	onParseError,
	maxFrameBytes = DEFAULT_MAX_FRAME_BYTES,
	maxBufferBytes = DEFAULT_MAX_BUFFER_BYTES
} = {}) {
	const decoder = createUtf8ByteDecoder()
	let lineBuffer = ''
	let pendingCr = false
	let currentEvent = ''
	let currentId = ''
	let dataLines = []
	let frameChars = 0
	let framesProcessed = 0
	let seenSeqs = new Set()
	let sawDone = false
	let sawError = false

	function dispatchFrame() {
		if (!dataLines.length && !currentEvent && !currentId) {
			frameChars = 0
			return
		}
		const rawData = dataLines.join('\n')
		const evtName = currentEvent || 'message'
		const evtId = currentId || ''
		currentEvent = ''
		currentId = ''
		dataLines = []
		frameChars = 0

		if (!rawData) return

		let payload
		try {
			payload = JSON.parse(rawData)
		} catch (err) {
			if (typeof onParseError === 'function') onParseError(err, rawData)
			return
		}

		if (payload && typeof payload === 'object' && typeof payload.seq === 'number') {
			if (seenSeqs.has(payload.seq)) return
			seenSeqs.add(payload.seq)
		}
		if (payload && payload.phase === 'done') sawDone = true
		if (payload && payload.phase === 'error') sawError = true

		framesProcessed += 1
		if (typeof onEvent === 'function') {
			onEvent(payload, { event: evtName, id: evtId })
		}
	}

	function processLine(line) {
		if (line === '') {
			dispatchFrame()
			return
		}
		frameChars += line.length + 1
		if (frameChars > maxFrameBytes) {
			throw new Error('SSE 单帧超出安全限制')
		}
		if (line.charCodeAt(0) === 58) {
			// ':' comment / keepalive (: ping)
			return
		}
		const colon = line.indexOf(':')
		const field = colon === -1 ? line : line.slice(0, colon)
		let value = colon === -1 ? '' : line.slice(colon + 1)
		if (value.charCodeAt(0) === 32) value = value.slice(1)

		if (field === 'data') dataLines.push(value)
		else if (field === 'event') currentEvent = value
		else if (field === 'id') currentId = value
	}

	function appendNormalizedText(text) {
		if (!text) return
		let normalized = text
		if (pendingCr) {
			pendingCr = false
			if (normalized.charCodeAt(0) === 10) {
				normalized = '\n' + normalized.slice(1)
			} else {
				normalized = '\n' + normalized
			}
		}
		if (normalized.charCodeAt(normalized.length - 1) === 13) {
			pendingCr = true
			normalized = normalized.slice(0, -1)
		}
		normalized = normalized.replace(/\r\n?/g, '\n')
		if (lineBuffer.length + normalized.length > maxBufferBytes) {
			throw new Error('SSE 接收缓冲区超出限制')
		}
		lineBuffer += normalized

		let start = 0
		while (true) {
			const idx = lineBuffer.indexOf('\n', start)
			if (idx === -1) break
			processLine(lineBuffer.slice(start, idx))
			start = idx + 1
		}
		if (start > 0) lineBuffer = lineBuffer.slice(start)
	}

	return {
		feed(chunk) {
			if (typeof chunk === 'string') {
				appendNormalizedText(chunk)
				return
			}
			const bytes = toBytes(chunk)
			if (!bytes || !bytes.length) return
			appendNormalizedText(decoder.decode(bytes, false))
		},
		end() {
			const tail = decoder.decode(null, true)
			if (tail) appendNormalizedText(tail)
			if (pendingCr) {
				pendingCr = false
				appendNormalizedText('\n')
			}
			// WHATWG SSE: 若末尾存在空行前的完整已消费行（但无末尾空行），依规范丢弃未结束的末帧
			lineBuffer = ''
			dataLines = []
			currentEvent = ''
			currentId = ''
			frameChars = 0
			return {
				framesProcessed,
				sawDone,
				sawError,
				truncated: !sawDone && !sawError
			}
		}
	}
}
