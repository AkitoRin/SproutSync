/**
 * 后端接入层：REST 快照 + 实时事件 + 命令发送。
 *
 * ⚠️ 平台差异（重要）：
 *   文档《02》3.5 写的是「REST + SSE」，但微信小程序没有 EventSource，
 *   SSE 无法直接使用。因此实时通道在此改用 WebSocket（uni.connectSocket），
 *   若后端只提供 SSE，需在小程序侧降级为轮询（见 startPolling）。
 *   后端若同时提供 WS 与 SSE 双通道，前端优先 WS。
 *
 * 当前默认 useMock = true：不发任何网络请求，直接返回本地 mock，
 * 保证在没有后端的环境下页面照常运行。接入真实后端时把 useMock 置 false
 * 并填好 baseUrl / wsUrl 即可，页面代码无需改动。
 */
import {
	PLATFORM_STATUS,
	TOPICS,
	buildCommand,
	mapAckToPlatform,
	isTerminalStatus,
	parseEnvelope,
	toSensorSnapshot
} from './contract.js'
import { getSnapshot } from '@/utils/mock.js'

/* ============================================================
 * 一、默认配置
 * ============================================================ */

export const DEFAULT_CONFIG = {
	// 后端地址（局域网 Fastify 服务）
	baseUrl: 'http://127.0.0.1:3000',
	// 实时事件通道（WebSocket）。后端若只有 SSE，留空并开启 fallbackPolling
	wsUrl: 'ws://127.0.0.1:3000/events',
	// 单次 HTTP 请求超时
	timeoutMs: 8000,
	// 命令等待 ack 的超时（超过即标记 timeout，不得推断未执行）
	commandTimeoutMs: 10000,
	// WebSocket 重连退避
	reconnectBaseMs: 1000,
	reconnectMaxMs: 15000,
	// SSE 不可用时的降级轮询
	fallbackPolling: false,
	pollIntervalMs: 5000,
	// true = 纯本地 mock，不联网
	useMock: true
}

/* ============================================================
 * 二、HTTP 封装（uni.request + 超时）
 * ============================================================ */

function httpRequest(cfg, options) {
	const url = cfg.baseUrl.replace(/\/$/, '') + options.path
	return new Promise((resolve, reject) => {
		let settled = false
		const task = uni.request({
			url,
			method: options.method || 'GET',
			data: options.data,
			header: Object.assign({ 'content-type': 'application/json' }, options.header || {}),
			timeout: cfg.timeoutMs,
			success: (res) => {
				if (settled) return
				settled = true
				const code = res.statusCode
				if (code >= 200 && code < 300) {
					resolve(res.data)
				} else {
					reject({ kind: 'HTTP_ERROR', statusCode: code, body: res.data })
				}
			},
			fail: (err) => {
				if (settled) return
				settled = true
				reject({ kind: 'NETWORK_ERROR', error: err })
			}
		})
		// 双保险：uni.request 的 timeout 在部分环境不生效
		setTimeout(() => {
			if (settled) return
			settled = true
			if (task && typeof task.abort === 'function') task.abort()
			reject({ kind: 'TIMEOUT' })
		}, cfg.timeoutMs + 200)
	})
}

/* ============================================================
 * 三、客户端
 * ============================================================ */

/**
 * @param {object} userConfig 覆盖 DEFAULT_CONFIG 的字段
 * @returns 客户端实例
 */
export function createApiClient(userConfig) {
	const cfg = Object.assign({}, DEFAULT_CONFIG, userConfig || {})

	let socketTask = null
	let reconnectTimer = null
	let pollTimer = null
	let reconnectAttempt = 0
	let closedByUser = false
	let handlers = {}
	// 命令追踪：requestId → { action, status, reasonCode, timer, issuedAt }
	const commands = {}

	/* ---------- 快照 ---------- */

	/**
	 * 拉取聚合快照（A 遥测 + B/C 状态）。
	 * mock 模式直接返回本地数据；真实模式若接口异常则抛出，由调用方决定降级。
	 */
	async function fetchSnapshot() {
		if (cfg.useMock) {
			const data = getSnapshot()
			return {
				sensor: data.sensor,
				plant: data.plant,
				receivedAt: Date.now()
			}
		}
		const res = await httpRequest(cfg, { path: '/api/v1/snapshot' })
		// 后端约定：返回 { telemetry, stateB, stateC, plant, receivedAt }
		return {
			sensor: toSensorSnapshot({
				telemetry: res.telemetry,
				stateB: res.stateB,
				stateC: res.stateC,
				receivedAt: res.receivedAt || Date.now()
			}),
			plant: res.plant || null,
			receivedAt: res.receivedAt || Date.now()
		}
	}

	/* ---------- 命令 ---------- */

	/**
	 * 发送控制命令并追踪生命周期。
	 * 返回值中的 status 是「平台视角」，不是 B 的业务回执本身。
	 *
	 * @param {string} action  ACTIONS 中的动作
	 * @param {object} params  附加参数（如 durationMs）
	 * @param {function} onUpdate 状态变化回调 (entry) => void
	 */
	async function sendCommand(action, params, onUpdate) {
		const payload = buildCommand({ action, params })
		const entry = {
			requestId: payload.requestId,
			action,
			status: PLATFORM_STATUS.requested,
			reasonCode: null,
			issuedAt: payload.issuedAtMs,
			timer: null
		}
		commands[payload.requestId] = entry
		const notify = () => {
			if (typeof onUpdate === 'function') onUpdate(Object.assign({}, entry))
		}
		notify()

		if (cfg.useMock) {
			// mock：直接给一个 accepted→running→completed 的演示轨迹
			entry.status = PLATFORM_STATUS.accepted
			notify()
			setTimeout(() => {
				entry.status = PLATFORM_STATUS.running
				notify()
			}, 400)
			setTimeout(() => {
				entry.status = PLATFORM_STATUS.completed
				notify()
				delete commands[entry.requestId]
			}, 1200)
			return entry
		}

		try {
			await httpRequest(cfg, {
				path: '/api/v1/command',
				method: 'POST',
				data: payload
			})
			entry.status = PLATFORM_STATUS.published
			notify()
		} catch (err) {
			entry.status = PLATFORM_STATUS.unknown
			entry.reasonCode = err && err.kind ? err.kind : 'PUBLISH_FAILED'
			notify()
			delete commands[entry.requestId]
			throw err
		}

		// 等待 ack；超时只能标记 timeout，不能推断执行结果
		entry.timer = setTimeout(() => {
			if (!commands[entry.requestId]) return
			entry.status = PLATFORM_STATUS.timeout
			notify()
			delete commands[entry.requestId]
		}, cfg.commandTimeoutMs)

		return entry
	}

	/** 收到 ack 时更新命令状态 */
	function handleAck(envelope) {
		const requestId = envelope.requestId
		if (!requestId) return
		const entry = commands[requestId]
		const mapped = mapAckToPlatform(envelope)
		if (!entry) {
			// 未知 requestId 的 ack 也上报，便于排查（可能是别的客户端发起）
			if (typeof handlers.onAck === 'function') handlers.onAck(mapped, envelope)
			return
		}
		entry.status = mapped.status
		entry.reasonCode = mapped.reasonCode
		if (typeof handlers.onAck === 'function') handlers.onAck(mapped, envelope)
		if (isTerminalStatus(mapped.status)) {
			if (entry.timer) clearTimeout(entry.timer)
			delete commands[requestId]
		}
	}

	/* ---------- 实时通道 ---------- */

	/** 建立 WebSocket；onSnapshot/onAck/onError/onStatus 由调用方提供 */
	function connect() {
		if (cfg.useMock || !cfg.wsUrl || closedByUser) return
		if (typeof handlers.onStatus === 'function') handlers.onStatus('connecting')

		const task = uni.connectSocket({
			url: cfg.wsUrl,
			complete: () => {}
		})
		socketTask = task

		task.onOpen(() => {
			reconnectAttempt = 0
			if (typeof handlers.onStatus === 'function') handlers.onStatus('connected')
		})

		task.onMessage((res) => {
			const parsed = parseEnvelope(res.data)
			if (!parsed.ok) {
				if (typeof handlers.onError === 'function') {
					handlers.onError({ kind: 'BAD_MESSAGE', error: parsed.error })
				}
				return
			}
			const env = parsed.envelope
			if (env.kind === 'ack') {
				handleAck(env)
				return
			}
			// 状态/遥测/事件：后端推送聚合快照时直接给 snapshot 字段
			if (typeof handlers.onSnapshot === 'function') {
				if (env.data && env.data.snapshot) {
					handlers.onSnapshot({
						sensor: toSensorSnapshot(env.data.snapshot),
						receivedAt: Date.now()
					})
				} else {
					handlers.onSnapshot({ envelope: env, receivedAt: Date.now() })
				}
			}
		})

		task.onError((err) => {
			if (typeof handlers.onError === 'function') handlers.onError({ kind: 'SOCKET_ERROR', error: err })
		})

		task.onClose(() => {
			socketTask = null
			if (typeof handlers.onStatus === 'function') handlers.onStatus('disconnected')
			if (closedByUser) return
			scheduleReconnect()
		})
	}

	/** 指数退避重连，上限 reconnectMaxMs */
	function scheduleReconnect() {
		if (reconnectTimer || closedByUser) return
		const delay = Math.min(
			cfg.reconnectBaseMs * Math.pow(2, reconnectAttempt),
			cfg.reconnectMaxMs
		)
		reconnectAttempt += 1
		reconnectTimer = setTimeout(() => {
			reconnectTimer = null
			connect()
		}, delay)
	}

	/** SSE 不可用时的降级：定时拉快照 */
	function startPolling() {
		if (pollTimer || closedByUser) return
		const tick = async () => {
			try {
				const snap = await fetchSnapshot()
				if (typeof handlers.onSnapshot === 'function') handlers.onSnapshot(snap)
			} catch (err) {
				if (typeof handlers.onError === 'function') handlers.onError({ kind: 'POLL_FAILED', error: err })
			}
		}
		tick()
		pollTimer = setInterval(tick, cfg.pollIntervalMs)
	}

	/**
	 * 订阅实时数据。
	 * @param {{onSnapshot?:function, onAck?:function, onError?:function, onStatus?:function}} h
	 */
	function subscribe(h) {
		handlers = h || {}
		closedByUser = false
		if (cfg.useMock) {
			// mock 模式：立刻给一次初始快照，之后由页面自行驱动
			fetchSnapshot().then((snap) => {
				if (typeof handlers.onSnapshot === 'function') handlers.onSnapshot(snap)
			})
			if (typeof handlers.onStatus === 'function') handlers.onStatus('mock')
			return
		}
		if (cfg.wsUrl) {
			connect()
		} else if (cfg.fallbackPolling) {
			startPolling()
		}
	}

	/** 关闭连接与所有定时器（页面 onUnload 必须调用） */
	function close() {
		closedByUser = true
		if (reconnectTimer) {
			clearTimeout(reconnectTimer)
			reconnectTimer = null
		}
		if (pollTimer) {
			clearInterval(pollTimer)
			pollTimer = null
		}
		Object.keys(commands).forEach((id) => {
			if (commands[id].timer) clearTimeout(commands[id].timer)
			delete commands[id]
		})
		if (socketTask) {
			try {
				socketTask.close({})
			} catch (e) {
				// 忽略关闭异常
			}
			socketTask = null
		}
	}

	/** 当前配置（调试页展示用） */
	function getConfig() {
		return Object.assign({}, cfg)
	}

	return {
		fetchSnapshot,
		sendCommand,
		subscribe,
		close,
		getConfig,
		// 便于调试与测试
		_topics: TOPICS
	}
}
