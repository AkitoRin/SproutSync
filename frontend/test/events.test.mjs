import assert from 'node:assert/strict'
import test from 'node:test'
import {
	eventCategory,
	filterDiaryEvents,
	formatEventTime,
	mapCareEventToDiaryItem,
	normalizeDemoDiaryItem
} from '../src/utils/events.js'

test('formatEventTime distinguishes today, yesterday and earlier dates in UTC+8', () => {
	const now = Date.parse('2026-12-17T01:40:00+08:00')
	assert.equal(formatEventTime('2026-12-17T01:10:00+08:00', now), '今天 01:10')
	assert.equal(formatEventTime('2026-12-16T18:10:00+08:00', now), '昨天 18:10')
	assert.equal(formatEventTime('2026-12-15T09:05:00+08:00', now), '12-15 09:05')
})

test('mapCareEventToDiaryItem maps pump and lighting moods, categories and tags consistently', () => {
	const now = Date.parse('2026-12-17T01:40:00+08:00')
	const pumpRun = mapCareEventToDiaryItem({
		id: 'p1', kind: 'pump', at: '2026-12-16T16:34:00+08:00',
		status: 'running', origin: 'STATE', title: '观测到水泵运行', detail: 'B 板运行状态'
	}, now)
	assert.equal(pumpRun.category, 'watering')
	assert.equal(pumpRun.mood, 'thirsty')
	assert.equal(pumpRun.tag, '设备变化')
	assert.equal(pumpRun.date, '昨天 16:34')

	const rejected = mapCareEventToDiaryItem({
		id: 'w2', kind: 'watering', at: '2026-12-17T00:50:00+08:00',
		status: 'rejected', origin: 'MP', title: '浇水被拒绝', detail: '水泵冷却中'
	}, now)
	assert.equal(rejected.category, 'watering')
	assert.equal(rejected.mood, 'maint')
	assert.equal(rejected.tag, '小程序操作')

	const lightOn = mapCareEventToDiaryItem({
		id: 'l1', kind: 'lighting', at: '2026-12-16T18:06:00+08:00',
		status: 'on', origin: 'STATE', title: '观测到补光开启', detail: 'B 板状态变化'
	}, now)
	assert.equal(lightOn.category, 'lighting')
	assert.equal(lightOn.mood, 'lowLight')

	const filtered = filterDiaryEvents([pumpRun, rejected, lightOn], 'lighting')
	assert.deepEqual(filtered.map((i) => i.id), ['l1'])
})

test('normalizeDemoDiaryItem categorizes demo diary items and interpolates plant name', () => {
	const item = normalizeDemoDiaryItem({ id: 1, date: '今天', text: '沐芽很舒服', mood: 'thirsty', tag: '浇水' }, '小芽')
	assert.equal(item.text, '小芽很舒服')
	assert.equal(item.category, 'watering')
	assert.equal(eventCategory({ kind: 'tilt' }), 'guard')
})
