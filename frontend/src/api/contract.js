/**
 * 契约层：MQTT / REST 消息的解析、校验与字段映射。
 * 严格对齐《02｜系统架构设计 v0.6》第 3 章：
 *   · 3.2 Topic 约定（command/B 按目标设备路由）
 *   · 3.3 统一消息信封与字段字典
 *   · 3.4 五类消息负载（telemetry / state / event / command / ack）
 *   · 3.5 命令生命周期与回执状态
 *
 * 本文件只做纯函数转换，不发起网络请求（网络在 client.js）。
 * 任何字段缺失都返回带 ok:false 的结果，由调用方决定降级策略。
 */

/* ============================================================
 * 一、版本与 Topic
 * ============================================================ */

export const SCHEMA_VERSION = 1
export const TOPIC_PREFIX = 'sproutsync/v1'

/** Topic 构造器：设备上行主题末段是发送节点，命令主题末段是目标节点 */
export const TOPICS = {
	telemetry: (nodeId) => `${TOPIC_PREFIX}/telemetry/${nodeId}`,
	state: (nodeId) => `${TOPIC_PREFIX}/state/${nodeId}`,
	event: (nodeId) => `${TOPIC_PREFIX}/event/${nodeId}`,
	commandB: `${TOPIC_PREFIX}/command/B`,
	ackB: `${TOPIC_PREFIX}/ack/B`
}

/** 五类消息 kind（必须与 Topic 类别一致） */
export const KINDS = {
	telemetry: 'telemetry',
	state: 'state',
	event: 'event',
	command: 'command',
	ack: 'ack'
}

/** 设备与平台身份 */
export const SENDERS = { A: 'A', B: 'B', C: 'C', SERVER: 'SERVER' }
export const DATA_SOURCES = { REAL: 'REAL', SIM: 'SIM' }

/* ============================================================
 * 二、命令与回执枚举（文档 3.5）
 * ============================================================ */

/** 命令动作。WATER_ONCE 的 durationMs 受 B 的固件硬上限约束，后端无权上调 */
export const ACTIONS = {
	WATER_ONCE: 'WATER_ONCE',
	SET_LIGHT: 'SET_LIGHT',
	STOP_ALL: 'STOP_ALL',
	UPDATE_CONFIG: 'UPDATE_CONFIG'
}

/** B 的业务回执状态（不是 MQTT 的 PUBACK） */
export const ACK_STATUS = {
	accepted: 'accepted',
	rejected: 'rejected',
	running: 'running',
	completed: 'completed',
	failed: 'failed'
}

/** 平台视角的审计状态（后端补充，含无 ACK 时的确定性结论） */
export const PLATFORM_STATUS = {
	requested: 'requested',
	published: 'published',
	accepted: 'accepted',
	rejected: 'rejected',
	running: 'running',
	completed: 'completed',
	failed: 'failed',
	timeout: 'timeout',
	unknown: 'unknown'
}

/** 协议层面无回执时的判定：不能推断"泵一定没工作" */
export const UNKNOWN_OUTCOME_CODES = ['timeout', 'unknown']

/** 事件码（文档 4.2 列举的部分，完整码表仍待冻结） */
export const EVENT_CODES = {
	COVER_OPENED: 'COVER_OPENED',
	COVER_CLOSED_STABLE: 'COVER_CLOSED_STABLE',
	PUMP_STARTED: 'PUMP_STARTED',
	PUMP_STOPPED: 'PUMP_STOPPED',
	SAFETY_LOCKED: 'SAFETY_LOCKED',
	FAULT: 'FAULT'
}

/* ============================================================
 * 三、信封解析与校验（文档 3.3）
 * ============================================================ */

/**
 * 解析一条 MQTT payload（字符串或已解析对象）。
 * 校验：JSON 合法性、schemaVersion、kind、senderId、data 存在且为对象。
 * @returns {{ok:boolean, envelope?:object, error?:string}}
 */
export function parseEnvelope(raw) {
	let obj = raw
	if (typeof raw === 'string') {
		try {
			obj = JSON.parse(raw)
		} catch (e) {
			return { ok: false, error: 'INVALID_JSON' }
		}
	}
	if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
		return { ok: false, error: 'INVALID_PAYLOAD' }
	}
	if (obj.schemaVersion !== SCHEMA_VERSION) {
		// 不兼容版本直接拒绝处理（文档 3.3）
		return { ok: false, error: 'UNSUPPORTED_SCHEMA_VERSION' }
	}
	if (Object.values(KINDS).indexOf(obj.kind) === -1) {
		return { ok: false, error: 'UNKNOWN_KIND' }
	}
	if (!obj.senderId) {
		return { ok: false, error: 'MISSING_SENDER_ID' }
	}
	if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) {
		return { ok: false, error: 'INVALID_DATA' }
	}
	return { ok: true, envelope: obj }
}

/** 判断设备报文是否含完整会话身份（bootId + seq + uptimeMs） */
export function hasSessionIdentity(envelope) {
	return !!(envelope && envelope.bootId && envelope.seq != null && envelope.uptimeMs != null)
}

/**
 * 会话连续性检查：同一 bootId 下新 seq 应大于旧 seq。
 * 用于识别重启（bootId 变化）、重复投递（seq 相同）与乱序。
 * @returns {'NEW_SESSION'|'IN_ORDER'|'DUPLICATE_OR_OUT_OF_ORDER'}
 */
export function compareSession(prev, next) {
	if (!prev || !next) return 'NEW_SESSION'
	if (prev.bootId !== next.bootId) return 'NEW_SESSION'
	if (next.seq === prev.seq) return 'DUPLICATE_OR_OUT_OF_ORDER'
	return next.seq > prev.seq ? 'IN_ORDER' : 'DUPLICATE_OR_OUT_OF_ORDER'
}

/* ============================================================
 * 四、设备报文 → 前端聚合快照（字段映射）
 * ============================================================ */

/** 质量对象的安全归一：只保留已知枚举，未知值降级为 invalid */
export function normalizeQuality(q) {
	const allowed = ['ok', 'stale', 'invalid', 'not_installed', 'calibrating']
	const out = {}
	if (q && typeof q === 'object') {
		Object.keys(q).forEach((k) => {
			out[k] = allowed.indexOf(q[k]) !== -1 ? q[k] : 'invalid'
		})
	}
	return out
}

/**
 * 把 A/B/C 三类消息合并成一个前端可直接消费的 sensor 快照。
 * 参数可为 undefined（节点未上线），此时相应字段保持 null 且质量记为 invalid。
 *
 * @param {{telemetry?:object, stateB?:object, stateC?:object, receivedAt?:number}} parts
 * @returns {object} 与 utils/mock.js 的 MOCK.sensor 同构
 */
export function toSensorSnapshot(parts) {
	const p = parts || {}
	const tel = (p.telemetry && p.telemetry.data) || {}
	const b = (p.stateB && p.stateB.data) || {}
	const c = (p.stateC && p.stateC.data) || {}
	const tq = normalizeQuality(p.telemetry && p.telemetry.quality)
	const bq = normalizeQuality(p.stateB && p.stateB.quality)
	const cq = normalizeQuality(p.stateC && p.stateC.quality)

	return {
		// A 遥测（字段名保持契约原名，不做简写）
		lux: tel.lux != null ? tel.lux : null,
		soilRaw: tel.soilRaw != null ? tel.soilRaw : null,
		soilMoisturePct: tel.soilMoisturePct != null ? tel.soilMoisturePct : null,
		temperatureC: tel.temperatureC != null ? tel.temperatureC : null,
		humidityPct: tel.humidityPct != null ? tel.humidityPct : null,

		// B 状态
		feedbackLux: tel.feedbackLux != null ? tel.feedbackLux : null,
		safetyMode: b.safetyMode || 'INIT',   // 缺失按最保守的 INIT
		pumpMode: b.pumpMode || 'IDLE',
		lightOn: b.lightOn === true,

		// C 状态：缺失或非法一律 UNKNOWN，绝不默认 CLOSED
		coverState: ['OPEN', 'CLOSED', 'UNKNOWN'].indexOf(c.coverState) !== -1
			? c.coverState
			: 'UNKNOWN',
		pitchDeg: c.pitchDeg != null ? c.pitchDeg : null,

		// 质量合并：A 的值质量 + B/C 的状态质量
		quality: {
			lux: tq.lux || 'invalid',
			soil: tq.soil || 'invalid',
			air: tq.air || 'not_installed',
			imu: cq.imu || 'invalid'
		},

		source: (p.telemetry && p.telemetry.source) || 'SIM',
		lastUpdatedAt: p.receivedAt || null
	}
}

/* ============================================================
 * 五、命令构造与回执映射（文档 3.5）
 * ============================================================ */

/** 生成 requestId：时间戳 + 随机段，保证前端发起时唯一 */
export function createRequestId(prefix) {
	const ts = Date.now()
	const rnd = Math.random().toString(36).slice(2, 8)
	return `${prefix || 'req'}-${ts}-${rnd}`
}

/**
 * 构造 command/B 的 payload。
 * @param {{action:string, params?:object, ttlMs?:number, requestId?:string}} opts
 */
export function buildCommand(opts) {
	const o = opts || {}
	if (Object.values(ACTIONS).indexOf(o.action) === -1) {
		throw new Error('UNSUPPORTED_ACTION: ' + o.action)
	}
	const now = Date.now()
	const payload = {
		schemaVersion: SCHEMA_VERSION,
		kind: KINDS.command,
		senderId: SENDERS.SERVER,
		targetNodeId: 'B',
		requestId: o.requestId || createRequestId('req'),
		issuedAtMs: now,
		ttlMs: o.ttlMs != null ? o.ttlMs : 5000,
		data: Object.assign({ action: o.action, origin: 'WEB' }, o.params || {})
	}
	return payload
}

/**
 * 把 B 的 ack 映射为平台审计状态。
 * 关键：没有 ack 时不能推断执行结果，只能是 timeout/unknown。
 *
 * @param {object|null} ack  ack 信封；传 null 表示等待超时
 * @returns {{status:string, reasonCode:string|null, actualDurationMs:number|null, safetyModeAfter:string|null}}
 */
export function mapAckToPlatform(ack) {
	if (!ack) {
		return {
			status: PLATFORM_STATUS.unknown,
			reasonCode: null,
			actualDurationMs: null,
			safetyModeAfter: null
		}
	}
	const d = ack.data || {}
	const s = d.status
	const status = Object.values(ACK_STATUS).indexOf(s) !== -1 ? s : PLATFORM_STATUS.unknown
	return {
		status,
		reasonCode: d.reasonCode || null,
		actualDurationMs: d.actualDurationMs != null ? d.actualDurationMs : null,
		safetyModeAfter: d.safetyModeAfter || null
	}
}

/** 该状态是否已终结（可停止轮询/等待） */
export function isTerminalStatus(status) {
	return [
		PLATFORM_STATUS.rejected,
		PLATFORM_STATUS.completed,
		PLATFORM_STATUS.failed,
		PLATFORM_STATUS.timeout,
		PLATFORM_STATUS.unknown
	].indexOf(status) !== -1
}

/** 该状态是否代表"结果不确定"，UI 措辞必须避免断言未执行 */
export function isUncertainStatus(status) {
	return UNKNOWN_OUTCOME_CODES.indexOf(status) !== -1
}
