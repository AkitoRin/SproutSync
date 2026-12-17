import assert from 'node:assert/strict'
import test from 'node:test'
import { QUICK_QUESTIONS, answerQuestion, buildAdvisorReport, parseRichBlocks } from '../src/utils/advisor.js'

test('parseRichBlocks formats paragraphs, bullet lists, numbered lists and bold spans safely', () => {
	const input = [
		'当前光照情况良好。',
		'',
		'- **照度**：约 2400 lx',
		'1. **浇水建议**：见干见湿',
		'2. 保持观察'
	].join('\n')
	const blocks = parseRichBlocks(input)
	assert.equal(blocks.length, 4)
	assert.deepEqual(blocks[0], { kind: 'p', marker: '', runs: [{ text: '当前光照情况良好。', bold: false }] })
	assert.deepEqual(blocks[1], {
		kind: 'li',
		marker: '•',
		runs: [{ text: '照度', bold: true }, { text: '：约 2400 lx', bold: false }]
	})
	assert.equal(blocks[2].kind, 'li')
	assert.equal(blocks[2].marker, '1.')
	assert.equal(blocks[2].runs[0].bold, true)
	assert.equal(blocks[3].kind, 'li')
	assert.equal(blocks[3].marker, '2.')
})

test('local advisor cards and fallback answers recognize calibrating soilRaw honestly', () => {
	const sensor = {
		lux: 220,
		soilRaw: 565,
		soilMoisturePct: null,
		safetyMode: 'NORMAL',
		pumpMode: 'IDLE',
		coverState: 'UNKNOWN',
		quality: { lux: 'ok', soil: 'calibrating', imu: 'ok' }
	}
	const report = buildAdvisorReport(sensor, '沐芽', true)
	const waterCard = report.cards.find((c) => c.key === 'water')
	assert.equal(waterCard.badge, '探头校准中')
	assert.match(waterCard.summary, /ADC 565/)

	const reply = answerQuestion('现在适合浇水吗？', sensor, '沐芽', true)
	assert.match(reply, /ADC 565/)
	assert.equal(QUICK_QUESTIONS.length, 4)
})
