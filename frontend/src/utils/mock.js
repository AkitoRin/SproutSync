/**
 * 单一数据源：后续接后端只替换本文件。
 * 纯本地 mock，无网络请求、无 MQTT、不下发命令。
 * 注意：界面文案全部口语化，技术语义只存在于此层与 state.js。
 */

/** 植物状态枚举 */
export const PLANT_STATES = {
	happy: { key: 'happy', label: '开心', bubble: '谢谢你来看我！', face: 'happy' },
	thirsty: { key: 'thirsty', label: '口渴', bubble: '我有点渴了…', face: 'thirsty' },
	lowLight: { key: 'lowLight', label: '缺光', bubble: '有点没精神呢', face: 'lowLight' },
	sleeping: { key: 'sleeping', label: '休眠', bubble: '晚安…Zzz', face: 'sleeping' },
	maint: { key: 'maint', label: '维护中', bubble: '正在维护，请稍等', face: 'maint' }
}

/** 质量枚举（映射架构文档）：ok / stale / invalid / not_installed / calibrating */
export const QUALITY = {
	ok: '正常',
	stale: '数据陈旧',
	invalid: '数据无效',
	not_installed: '未安装',
	calibrating: '校准中'
}

/** 摸摸头随机台词（4 条，500ms 内不重复由页面层控制） */
export const PET_LINES = [
	'嘿嘿，好舒服～',
	'再摸一下嘛～',
	'今天的你最好啦！',
	'咯咯咯，痒痒的～'
]

/** 生长日记（至少 5 条，覆盖 happy/thirsty/maint/lowLight） */
export const DIARY = [
	{ id: 1, date: '11-20', text: '今天晒了 6 小时太阳，暖洋洋的', mood: 'happy' },
	{ id: 2, date: '11-21', text: '有点渴啦，想起你浇的水', mood: 'thirsty' },
	{ id: 3, date: '11-22', text: '做了开盖维护，被照顾得很好', mood: 'maint' },
	{ id: 4, date: '11-23', text: '光线暗暗的，有点没精神', mood: 'lowLight' },
	{ id: 5, date: '11-24', text: '喝饱水啦，叶子都精神了', mood: 'happy' },
	{ id: 6, date: '11-25', text: '你来看我，超级开心！', mood: 'happy' }
]

/** 心情曲线（≥7 条，跨度一周） */
export const MOOD_SERIES = [
	{ date: '11-20', score: 42 },
	{ date: '11-21', score: 60, tag: '浇水' },
	{ date: '11-22', score: 48 },
	{ date: '11-23', score: 78, tag: '补光' },
	{ date: '11-24', score: 68 },
	{ date: '11-25', score: 86, tag: '维护' },
	{ date: '11-26', score: 92 }
]

/** 原始数据（含 not_installed 项，演示"未安装 ≠ 测得 0"） */
export const RAW_DATA = [
	{ label: '光照', value: '6120 lx', quality: 'ok' },
	{ label: '土壤湿度', value: '45 %', quality: 'ok' },
	{ label: '舱盖状态', value: 'CLOSED', quality: 'ok' },
	{ label: '空气温度', value: '—', quality: 'not_installed' },
	{ label: '空气湿度', value: '—', quality: 'not_installed' }
]

/** 基础 mock 数据对象（字段名对齐 02 文档 3.3 / 4.1 的契约命名） */
export const MOCK = {
	plant: {
		name: '小绿',
		species: '绿萝',
		stage: 'young',
		birthday: '2026-11-14',
		daysTogether: 12
	},
	sensor: {
		// ===== A 环境感知节点（telemetry/A） =====
		lux: 6120,
		soilRaw: 2150,
		soilMoisturePct: 45,
		temperatureC: null,
		humidityPct: null,

		// ===== B 执行与安全节点（state/B）=====
		feedbackLux: null,
		safetyMode: 'NORMAL',   // INIT / NORMAL / MAINT / FAULT
		pumpMode: 'IDLE',       // IDLE / RUNNING / COOLDOWN
		lightOn: false,

		// ===== C 舱体维护节点（state/C）=====
		coverState: 'CLOSED',   // OPEN / CLOSED / UNKNOWN
		pitchDeg: 1.2,

		// ===== 字段质量（文档 3.3：ok/stale/invalid/not_installed/calibrating）=====
		quality: { lux: 'ok', soil: 'ok', air: 'not_installed', imu: 'ok' },

		// ===== 元信息（接后端后由服务端 receivedAt 填充）=====
		source: 'SIM',
		lastUpdatedAt: null
	},
	state: 'happy',
	waterButton: { enabled: true, reasonCode: null, reason: '' },
	diary: DIARY,
	moodSeries: MOOD_SERIES,
	rawData: RAW_DATA,
	quality: '演示数据'
}

/** 深拷贝返回，避免页面间共享引用被污染 */
export function clone(obj) {
	return JSON.parse(JSON.stringify(obj))
}

/**
 * 取当前数据快照；overrides 用于调试模式覆盖传感器
 * 例：getSnapshot({ coverState: 'OPEN' }) → 派生 maint
 */
export function getSnapshot(overrides) {
	const data = clone(MOCK)
	if (overrides && typeof overrides === 'object') {
		Object.assign(data.sensor, overrides)
	}
	return data
}
