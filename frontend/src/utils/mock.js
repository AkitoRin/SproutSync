/**
 * 本地演示数据源（字段名对齐《02 系统架构设计 v0.6》）
 * 当处于「演示预览」模式时使用；切换到「实时连线」时由 api/live.js 接管。
 */
import { getProfile } from './profile.js'

/** 植物情绪枚举 */
export const PLANT_STATES = {
	happy: { key: 'happy', label: '心情舒畅', shortLabel: '舒畅', bubble: '今天阳光软软的，谢谢你来看我～', face: 'happy' },
	thirsty: { key: 'thirsty', label: '有点口渴', shortLabel: '口渴', bubble: '泥土有点干啦，想喝一口小水～', face: 'thirsty' },
	lowLight: { key: 'lowLight', label: '想要晒光', shortLabel: '偏暗', bubble: '房间暗暗的，能给我开点柔光吗？', face: 'lowLight' },
	sleeping: { key: 'sleeping', label: '安静休眠', shortLabel: '休眠', bubble: '晚安啦… 明天早上再见 Zzz', face: 'sleeping' },
	maint: { key: 'maint', label: '保护暂停', shortLabel: '保护', bubble: '正在贴心照料中，水泵已自动锁定', face: 'maint' }
}

/** 质量枚举友好文案 */
export const QUALITY = {
	ok: '正常',
	stale: '已过期',
	invalid: '待校验',
	not_installed: '待接入',
	calibrating: '校准中'
}

/** 摸摸叶子随机台词 */
export const PET_LINES = [
	'嘿嘿，叶尖痒痒的，好舒服～',
	'再轻轻摸一下嘛～',
	'被你照顾的每一天都很开心！',
	'感受到你的温度啦，我要努力长新叶～'
]

/** 近期养护与成长记录（演示模式） */
export const DIARY = [
	{ id: 1, date: '今天 09:20', text: '清晨阳光刚好，沐芽舒展了两片嫩叶', mood: 'happy', tag: '自然光' },
	{ id: 2, date: '昨天 19:45', text: '傍晚室内偏暗，自动柔和补光陪伴了 20 分钟', mood: 'lowLight', tag: '补光' },
	{ id: 3, date: '12-08', text: '完成了一次 3 秒定量浇水，喝饱后精神满满', mood: 'thirsty', tag: '浇水' },
	{ id: 4, date: '12-07', text: '打开舱盖修剪了叶尖，期间安全守护自动生效', mood: 'maint', tag: '照料' },
	{ id: 5, date: '12-06', text: '空气温润、光线柔和，安安静静长高了一点点', mood: 'happy', tag: '陪伴' }
]

/** 近 7 日状态趋势 */
export const MOOD_SERIES = [
	{ date: '12-04', score: 54, detail: '光照温和，静静蓄力的一天' },
	{ date: '12-05', score: 66, tag: '浇水', detail: '定量补水后叶片立刻挺括' },
	{ date: '12-06', score: 60, detail: '微阴天，保持舒适湿度' },
	{ date: '12-07', score: 78, tag: '照料', detail: '开盖整理叶面，守护状态正常' },
	{ date: '12-08', score: 72, tag: '补光', detail: '傍晚柔和补光，色泽鲜亮' },
	{ date: '12-09', score: 86, detail: '各项指标平衡，状态极佳' },
	{ date: '今天', score: 92, tag: '佳', detail: '晨光透亮，心情满分' }
]

/** 演示模式基础原始数据 */
export const RAW_DATA = [
	{ label: '环境光照', value: '3280 lx', quality: 'ok' },
	{ label: '土壤湿度', value: '48 %', quality: 'ok' },
	{ label: '舱盖状态', value: '已闭合', quality: 'ok' },
	{ label: '空气温度', value: '—', quality: 'not_installed' },
	{ label: '空气湿度', value: '—', quality: 'not_installed' }
]

/** 基础 mock 快照 */
export const MOCK = {
	plant: {
		name: '沐芽',
		species: '桌面绿萝',
		stage: 'grow',
		birthday: '2026-11-28',
		daysTogether: 12
	},
	sensor: {
		lux: 3280,
		soilRaw: 2150,
		soilMoisturePct: 48,
		temperatureC: null,
		humidityPct: null,
		feedbackLux: 3120,
		safetyMode: 'NORMAL',
		pumpMode: 'IDLE',
		lightOn: false,
		coverState: 'CLOSED',
		pitchDeg: 1.2,
		rollDeg: 0.4,
		quality: { lux: 'ok', soil: 'ok', air: 'not_installed', imu: 'ok' },
		source: 'SIM',
		lastUpdatedAt: null
	},
	state: 'happy',
	waterButton: { enabled: true, reasonCode: null, reason: '' },
	diary: DIARY,
	moodSeries: MOOD_SERIES,
	rawData: RAW_DATA,
	quality: '演示预览'
}

export function clone(obj) {
	return JSON.parse(JSON.stringify(obj))
}

export function getSnapshot(overrides) {
	const data = clone(MOCK)
	data.plant = Object.assign({}, data.plant, getProfile())
	if (overrides && typeof overrides === 'object') {
		Object.assign(data.sensor, overrides)
		if (overrides.quality && typeof overrides.quality === 'object') {
			data.sensor.quality = Object.assign({}, MOCK.sensor.quality, overrides.quality)
		}
	}
	return data
}
