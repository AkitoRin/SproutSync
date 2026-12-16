/**
 * 状态模型：传感器快照 → 设备安全状态 → 植物表现
 * 对齐《02｜系统架构设计 v0.6》第 3、4 章的状态与命令契约。
 * 纯函数，无 UI、无定时器；定时器句柄由页面持有并在 onUnload 清理。
 *
 * 重要分层（勿混用）：
 *   · safetyMode / pumpMode / lightOn  —— B 节点的真实设备状态（文档 4.2）
 *   · coverState                       —— C 节点的舱盖感知（OPEN/CLOSED/UNKNOWN）
 *   · plantState                       —— 本项目 P1「数字植物」情绪，由上述状态派生
 *   · WATER_FSM                        —— 前端 UI 交互流程，不是业务回执状态
 *   · ack status                       —— B 的业务回执，见 api/contract.js
 */
import { PLANT_STATES } from './mock.js'

/* ============================================================
 * 一、契约常量（严格对齐 02 文档，新增枚举必须先在 contract 评审）
 * ============================================================ */

/** 协议主版本；不兼容版本应拒绝处理 */
export const SCHEMA_VERSION = 1

/** B 的系统安全状态（文档 4.2） */
export const SAFETY_MODES = {
	INIT: 'INIT',     // 自检与安全初始化
	NORMAL: 'NORMAL', // 允许在满足条件时启动执行器
	MAINT: 'MAINT',   // 维护锁定
	FAULT: 'FAULT'    // 故障锁定
}

/** B 的水泵状态（文档 4.2），与 safetyMode 正交 */
export const PUMP_MODES = {
	IDLE: 'IDLE',
	RUNNING: 'RUNNING',
	COOLDOWN: 'COOLDOWN'
}

/** C 的舱盖状态（文档 3.4 / 4.2） */
export const COVER_STATES = {
	OPEN: 'OPEN',
	CLOSED: 'CLOSED',
	UNKNOWN: 'UNKNOWN'
}

/** 字段质量枚举（文档 3.3），只说明数据有效性，不代表执行结果 */
export const QUALITY_ENUMS = {
	ok: 'ok',
	stale: 'stale',
	invalid: 'invalid',
	not_installed: 'not_installed',
	calibrating: 'calibrating'
}

/** 后端策略阈值（与 settings 页展示值一致，接后端后由 strategy_configs 下发） */
export const SOIL_DRY_THRESHOLD_PCT = 30   // 土壤干燥阈值
export const SOIL_WET_THRESHOLD_PCT = 70   // 判定"已经很湿"，拒绝浇水
export const LUX_LOW_THRESHOLD = 2000      // 光照下限 lx

/** B 的业务拒绝码（文档 3.5）→ 前端可读文案 */
export const REJECT_CODES = {
	REJECTED_MAINT_OPEN: '维护中，暂不可浇水',
	REJECTED_STALE_SENSOR: '传感器数据已过期，稍后再试',
	REJECTED_IN_COOLDOWN: '刚浇过水，正在冷却',
	REJECTED_EXPIRED: '请求已过期，请重新发起',
	REJECTED_UNSYNCED_TIME: '设备时间未同步，暂不接受远程启动',
	// 以下为前端本地保守拦截的补充码（非 B 回执，语义同族）
	REJECTED_UNKNOWN_COVER: '舱盖状态未知，暂不浇水',
	REJECTED_INIT: '设备初始化中，请稍候',
	REJECTED_FAULT: '设备故障中，暂不可浇水',
	REJECTED_NO_SENSOR: '土壤传感器不可用',
	REJECTED_SOIL_WET: '土壤已经很湿啦',
	REJECTED_ALREADY_RUNNING: '正在浇水，请稍候',
	REJECTED_SLEEPING: '植物休眠中，明天再浇吧',
	REJECTED_BOARD_OFFLINE: '控制板 B 当前离线，暂不可浇水',
	REJECTED_POT_TIPPED: '花盆已倾倒，水泵和补光已锁定',
	REJECTED_POT_UNCONFIRMED: '等待 C 板确认花盆直立，暂时禁止浇水',
	REJECTED_STOP_LATCHED: '当前处于紧急停机锁定，请先解除急停',
	REJECTED_UNKNOWN_PUMP: '水泵状态待确认，暂不可浇水'
}

/** 取拒绝码的中文文案；未知码原样返回，便于排查 */
export function rejectText(code) {
	return REJECT_CODES[code] || code || ''
}

/* ============================================================
 * 二、三维设备状态派生（文档 4.2 的拆分）
 * ============================================================ */

/** 质量对象的安全读取：兼容契约对象与旧的扁平字段 */
export function getQuality(sensor, field) {
	if (!sensor) return QUALITY_ENUMS.invalid
	const q = sensor.quality
	if (q && typeof q === 'object' && q[field]) return q[field]
	// 兼容：旧结构用 luxStatus / soilStatus 表达质量
	if (field === 'lux' && sensor.luxStatus) return sensor.luxStatus
	if (field === 'soil' && sensor.soilStatus) return sensor.soilStatus
	return QUALITY_ENUMS.invalid
}

/**
 * 从后端聚合快照派生 B/C 的设备状态。
 * 任何字段缺失都按「最保守」解释：安全状态视为 INIT、舱盖视为 UNKNOWN。
 */
export function deriveDeviceState(sensor) {
	const s = sensor || {}
	const safetyMode = Object.values(SAFETY_MODES).indexOf(s.safetyMode) !== -1
		? s.safetyMode
		: SAFETY_MODES.INIT
	const pumpMode = Object.values(PUMP_MODES).indexOf(s.pumpMode) !== -1
		? s.pumpMode
		: PUMP_MODES.IDLE
	const coverRaw = s.coverState
	const coverState = Object.values(COVER_STATES).indexOf(coverRaw) !== -1
		? coverRaw
		: COVER_STATES.UNKNOWN

	return {
		safetyMode,
		pumpMode,
		lightOn: s.lightOn === true,
		coverState,
		// 关键：只有明确 CLOSED 才算"已确认闭合"，UNKNOWN 不能当合盖
		coverConfirmedClosed: coverState === COVER_STATES.CLOSED,
		pumpRunning: pumpMode === PUMP_MODES.RUNNING,
		pumpCooling: pumpMode === PUMP_MODES.COOLDOWN
	}
}

/* ============================================================
 * 三、植物情绪派生（P1 数字植物，由设备状态派生，不替代设备状态）
 * ============================================================ */

/**
 * 情绪优先级（从高到低）：
 * 1. 手动休眠
 * 2. FAULT / MAINT / INIT   → maint
 * 3. 开盖、倾倒或急停       → maint（演示场景中 UNKNOWN 也进入维护态）
 * 4. 土壤有效且低于干燥阈值  → thirsty
 * 5. 光照有效且低于下限、土壤正常 → lowLight
 * 6. 其余                   → happy
 */
export function derivePlantState(sensor, manualState, { isRealMode = false } = {}) {
	if (manualState === 'sleeping') return 'sleeping'

	const dev = deriveDeviceState(sensor)
	const s = sensor || {}

	if (dev.safetyMode === SAFETY_MODES.FAULT) return 'maint'
	if (dev.safetyMode === SAFETY_MODES.MAINT) return 'maint'
	if (dev.safetyMode === SAFETY_MODES.INIT) return 'maint'

	if (dev.coverState === COVER_STATES.OPEN) return 'maint'
	if (!isRealMode && dev.coverState === COVER_STATES.UNKNOWN) return 'maint'
	if (isRealMode && (s.potTilt?.state === 'TIPPED' || ['POT_TIPPED', 'MANUAL_STOP'].includes(s.faultCode))) return 'maint'

	const soilQ = getQuality(s, 'soil')
	const luxQ = getQuality(s, 'lux')

	if (soilQ === QUALITY_ENUMS.ok && s.soilMoisturePct != null
		&& s.soilMoisturePct < SOIL_DRY_THRESHOLD_PCT) {
		return 'thirsty'
	}
	if (luxQ === QUALITY_ENUMS.ok && s.lux != null
		&& s.lux < LUX_LOW_THRESHOLD && soilQ === QUALITY_ENUMS.ok) {
		return 'lowLight'
	}
	return 'happy'
}

/* ============================================================
 * 四、浇水可用性（文档 4.3 的启动前置条件，任一不满足即拒绝）
 * ============================================================ */

function deny(reasonCode) {
	return { enabled: false, reasonCode, reason: rejectText(reasonCode) }
}

function allow() {
	return { enabled: true, reasonCode: null, reason: '' }
}

/**
 * @param {object} sensor  后端聚合快照
 * @param {string} stateKey 当前植物情绪（用于休眠判断）
 * @param {object} options 实机模式及 B 板在线状态
 * @returns {{enabled:boolean, reasonCode:string|null, reason:string}}
 */
export function deriveWaterButton(sensor, stateKey, { isRealMode = false, onlineB = false } = {}) {
	const s = sensor || {}
	const dev = deriveDeviceState(s)

	if (isRealMode) {
		if (!onlineB) return deny('REJECTED_BOARD_OFFLINE')
		if (s.faultCode === 'MANUAL_STOP') return deny('REJECTED_STOP_LATCHED')
		if (s.faultCode === 'POT_TIPPED' || s.potTilt?.state === 'TIPPED') return deny('REJECTED_POT_TIPPED')
		if (s.safetyMode === SAFETY_MODES.INIT) return deny('REJECTED_POT_UNCONFIRMED')
	}

	// 1. 初始化 / 故障 / 维护锁定（safetyMode 全局约束）
	if (dev.safetyMode === SAFETY_MODES.INIT) return deny('REJECTED_INIT')
	if (dev.safetyMode === SAFETY_MODES.FAULT) return deny('REJECTED_FAULT')
	if (dev.safetyMode === SAFETY_MODES.MAINT) return deny('REJECTED_MAINT_OPEN')

	// 2. 无舱单盆实机只拦截明确开盖，演示仍保留盖态未知的演练。
	if (dev.coverState === COVER_STATES.OPEN) return deny('REJECTED_MAINT_OPEN')
	if (!isRealMode && dev.coverState === COVER_STATES.UNKNOWN) return deny('REJECTED_UNKNOWN_COVER')

	// 3. 泵状态：运行中 / 冷却中都不接受新的启动请求
	if (dev.pumpRunning) return deny('REJECTED_ALREADY_RUNNING')
	if (dev.pumpCooling) return deny('REJECTED_IN_COOLDOWN')

	if (isRealMode) return s.pumpMode === PUMP_MODES.IDLE ? allow() : deny('REJECTED_UNKNOWN_PUMP')

	// 4. 土壤数据必须有效（stale 视为过期，invalid/未安装视为不可用）
	const soilQ = getQuality(s, 'soil')
	if (soilQ === QUALITY_ENUMS.stale) return deny('REJECTED_STALE_SENSOR')
	if (soilQ !== QUALITY_ENUMS.ok || s.soilMoisturePct == null) {
		return deny('REJECTED_NO_SENSOR')
	}

	// 5. 土壤已湿则无需浇水
	if (s.soilMoisturePct >= SOIL_WET_THRESHOLD_PCT) {
		return deny('REJECTED_SOIL_WET')
	}

	// 6. 手动休眠
	if (stateKey === 'sleeping') return deny('REJECTED_SLEEPING')

	return allow()
}

/* ============================================================
 * 五、表现层取状态文案
 * ============================================================ */

export function getPresentation(stateKey) {
	return PLANT_STATES[stateKey] || PLANT_STATES.happy
}

/* ============================================================
 * 六、前端 UI 交互状态机（注意：这不是 B 的业务回执状态）
 * IDLE →(点浇水,可用)→ CONFIRMING →(确认)→ WAITING →(2s)→ DONE →(1.5s)→ IDLE
 * 业务回执（accepted/rejected/running/completed/failed）见 api/contract.js
 * ============================================================ */

export const WATER_FSM = {
	IDLE: 'IDLE',
	CONFIRMING: 'CONFIRMING',
	WAITING: 'WAITING',
	DONE: 'DONE'
}

export const WATER_WAIT_MS = 2000
export const WATER_DONE_MS = 1500

export const WATER_TRANSITIONS = {
	IDLE: ['CONFIRMING'],
	CONFIRMING: ['IDLE', 'WAITING'],
	WAITING: ['DONE'],
	DONE: ['IDLE']
}

export function canTransition(from, to) {
	return (WATER_TRANSITIONS[from] || []).indexOf(to) !== -1
}

/* ============================================================
 * 七、成长阶段（与情绪状态正交）
 * 发芽 0-2 天 / 成长 3-9 天 / 成熟 10 天以上
 * ============================================================ */

export const STAGES = ['sprout', 'grow', 'mature']
export const STAGE_LABELS = { sprout: '发芽', grow: '成长', mature: '成熟' }

export function deriveStage(days) {
	const d = Number(days) || 0
	if (d < 3) return 'sprout'
	if (d < 10) return 'grow'
	return 'mature'
}

export function nextStage(cur) {
	const i = STAGES.indexOf(cur)
	return STAGES[(i + 1) % STAGES.length]
}
