/**
 * 双端通用实机数据层（微信小程序 + H5 均可直接运行）
 *
 * 复用当前后端已经上线的真实只读接口：
 *   GET /health
 *   GET /devices?source=REAL
 *   GET /devices/{A|B|C}/telemetry?source=REAL&limit=20
 *   GET /devices/{B|C}/state?source=REAL
 *
 * 平台适配：
 *   · H5 默认且为本机地址时走 Vite / Nginx 同域 `/api` 代理，避免跨域；
 *   · 微信小程序（以及用户手动填写自定义公网地址时）直接通过 uni.request 访问 baseUrl。
 *   · 严格保留 REAL / SIM 边界，不把 UNKNOWN 盖态当成 CLOSED，也不伪造未安装传感器的数值。
 */
import { getConnectionPrefs } from '@/utils/profile.js'

const NODE_IDS = ['A', 'B', 'C']
const OBSERVATION_WINDOW_MS = 30_000

function resolveEndpoint(path, overrideBaseUrl) {
	const prefs = getConnectionPrefs()
	const base = (overrideBaseUrl || prefs.baseUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '')

	// #ifdef H5
	const isLocalDefault = base === 'http://127.0.0.1:3000' || base === 'http://localhost:3000'
	const isSameOrigin = typeof window !== 'undefined' && window.location && base === window.location.origin
	if (isLocalDefault || isSameOrigin) {
		return '/api' + path
	}
	// #endif

	return base + path
}

export function requestJson(path, { timeoutMs = 5000, baseUrl } = {}) {
	const url = resolveEndpoint(path, baseUrl)
	return new Promise((resolve, reject) => {
		let settled = false
		const timer = setTimeout(() => {
			if (settled) return
			settled = true
			reject(new Error('请求超时'))
		}, timeoutMs + 300)

		uni.request({
			url,
			method: 'GET',
			timeout: timeoutMs,
			header: {
				'cache-control': 'no-cache'
			},
			success: (res) => {
				if (settled) return
				settled = true
				clearTimeout(timer)
				if (res.statusCode >= 200 && res.statusCode < 300) {
					resolve(res.data)
				} else {
					reject(new Error('接口返回异常 (' + res.statusCode + ')'))
				}
			},
			fail: (err) => {
				if (settled) return
				settled = true
				clearTimeout(timer)
				reject(new Error((err && err.errMsg) || '无法连接到后端服务'))
			}
		})
	})
}

function safeParseJson(text) {
	if (!text) return null
	if (typeof text === 'object') return text
	try {
		return JSON.parse(text)
	} catch (e) {
		return null
	}
}

function parseQuality(sample) {
	if (!sample) return {}
	const parsed = sample.quality || safeParseJson(sample.qualityJson) || safeParseJson(sample.payloadJson)?.quality
	return parsed && typeof parsed === 'object' ? parsed : {}
}

export function emptyLiveSensor() {
	return {
		lux: null, soilRaw: null, soilMoisturePct: null, temperatureC: null, humidityPct: null,
		feedbackLux: null, safetyMode: 'INIT', pumpMode: 'IDLE', lightOn: false, faultCode: null,
		coverState: 'UNKNOWN', potTilt: null, pitchDeg: null, rollDeg: null,
		quality: { lux: 'offline', soil: 'offline', air: 'offline', feedbackLux: 'offline', imu: 'offline' },
		source: 'REAL',
		lastUpdatedAt: null
	}
}

function observationWindow(row) {
	if (row?.observedFresh !== true) return 0
	return Math.max(1, (row.maxAgeMs ?? OBSERVATION_WINDOW_MS) - (row.ageMs ?? 0) + 1)
}

// /telemetry 是历史接口。状态或事件刚上报时，最近一条遥测仍可能来自旧会话或已经过期。
function telemetryWindow(sample, observation, fetchedAt) {
	if (!sample || sample.observedFresh === false || sample.retained === true || sample.metadata?.known === false) return 0
	const bootId = observation?.activeBootId || observation?.bootId
	if (bootId && sample.bootId && sample.bootId !== bootId) return 0
	const receivedAt = Date.parse(sample.receivedAt)
	const observedAt = Date.parse(observation?.lastSeenAt ?? observation?.receivedAt)
	const serverNow = Number.isFinite(observedAt) && Number.isFinite(observation?.ageMs)
		? observedAt + observation.ageMs
		: fetchedAt
	if (!Number.isFinite(receivedAt) || receivedAt > serverNow) return 0
	return Math.max(0, (observation?.maxAgeMs ?? OBSERVATION_WINDOW_MS) - (serverNow - receivedAt) + 1)
}

function nodeStatus(summary, samples, state, online) {
	const latest = samples[0] || null
	const lastSeenAt = [summary?.lastSeenAt, latest?.receivedAt, state?.receivedAt]
		.filter((value) => typeof value === 'string' && Number.isFinite(Date.parse(value)))
		.sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null
	return {
		summary: summary || null,
		latest,
		count: samples.length,
		online,
		hasFreshCandidate: Boolean(summary?.hasFreshCandidate),
		candidateBootId: summary?.candidateBootId ?? null,
		candidateLastSeenAt: summary?.candidateLastSeenAt ?? null,
		hasHistory: Boolean(latest || state || lastSeenAt),
		lastSeenAt
	}
}

function readNumber(value, quality) {
	return quality === 'ok' && Number.isFinite(value) ? value : null
}

function buildOverview({ health, deviceMap, history, stateB, stateC, source, fetchedAt }, elapsedMs = 0) {
	const summaryAWindow = observationWindow(deviceMap.A)
	const summaryBWindow = observationWindow(deviceMap.B)
	const summaryCWindow = observationWindow(deviceMap.C)
	const safetyWindow = observationWindow(stateB)
	const coverWindow = observationWindow(stateC)
	const safetyFresh = safetyWindow > elapsedMs
	const coverFresh = coverWindow > elapsedMs
	const onlineMap = {
		A: summaryAWindow > elapsedMs,
		B: summaryBWindow > elapsedMs || safetyFresh,
		C: summaryCWindow > elapsedMs || coverFresh
	}
	const offlineNodes = NODE_IDS.filter((id) => !onlineMap[id])
	const stateBPayload = safeParseJson(stateB?.payloadJson)
	const stateCPayload = safeParseJson(stateC?.payloadJson)
	const rawCover = stateCPayload?.data?.coverState
	const nodes = {
		A: nodeStatus(deviceMap.A, history.A, null, onlineMap.A),
		B: { ...nodeStatus(deviceMap.B, history.B, stateB, onlineMap.B), state: stateB },
		C: {
			...nodeStatus(deviceMap.C, history.C, stateC, onlineMap.C),
			state: stateC,
			rawCover: rawCover || null,
			staleCover: Boolean(rawCover) && !coverFresh
		}
	}

	const aWindow = telemetryWindow(nodes.A.latest, deviceMap.A, fetchedAt)
	const bWindow = telemetryWindow(nodes.B.latest, summaryBWindow ? deviceMap.B : stateB, fetchedAt)
	const cWindow = telemetryWindow(nodes.C.latest, summaryCWindow ? deviceMap.C : stateC, fetchedAt)
	const a = onlineMap.A && aWindow > elapsedMs ? nodes.A.latest : null
	const b = onlineMap.B && bWindow > elapsedMs ? nodes.B.latest : null
	const c = onlineMap.C && cWindow > elapsedMs ? nodes.C.latest : null
	const pose = c || (coverFresh ? stateCPayload?.data : null)
	const qA = parseQuality(a)
	const missingA = !onlineMap.A
		? (nodes.A.hasHistory ? 'stale' : 'offline')
		: (nodes.A.latest ? 'stale' : 'invalid')
	const quality = {
		lux: a ? (qA.lux || (a.lux != null ? 'ok' : 'invalid')) : missingA,
		soil: a ? (qA.soil || 'not_installed') : missingA,
		air: a ? (qA.air || 'not_installed') : missingA,
		feedbackLux: b
			? (parseQuality(b).feedbackLux || (b.feedbackLux != null ? 'ok' : 'invalid'))
			: (!onlineMap.B && !nodes.B.hasHistory ? 'offline' : (nodes.B.latest || !onlineMap.B ? 'stale' : 'invalid')),
		imu: pose
			? (parseQuality(c || stateC).imu || 'invalid')
			: (nodes.C.latest || stateC ? 'stale' : (onlineMap.C ? 'invalid' : 'offline'))
	}
	const rawSafety = stateBPayload?.data?.safetyMode
	const rawPump = stateBPayload?.data?.pumpMode
	const timestamps = [
		summaryAWindow > elapsedMs ? deviceMap.A?.lastSeenAt : null,
		summaryBWindow > elapsedMs ? deviceMap.B?.lastSeenAt : null,
		summaryCWindow > elapsedMs ? deviceMap.C?.lastSeenAt : null,
		safetyFresh ? stateB?.receivedAt : null,
		coverFresh ? stateC?.receivedAt : null,
		a?.receivedAt, b?.receivedAt, c?.receivedAt
	].map((value) => Date.parse(value)).filter(Number.isFinite)
	const expirations = [
		summaryAWindow, summaryBWindow, summaryCWindow, safetyWindow, coverWindow,
		a ? aWindow : 0, b ? bWindow : 0, c ? cWindow : 0
	].filter((window) => window > elapsedMs)

	return {
		ok: true,
		ready: Boolean(health?.mqttConnected && health?.subscriptionsReady),
		health,
		sensor: {
			lux: readNumber(a?.lux, quality.lux),
			soilRaw: readNumber(a?.soilRaw, quality.soil),
			soilMoisturePct: readNumber(a?.soilMoisturePct, quality.soil),
			temperatureC: readNumber(a?.temperatureC, quality.air),
			humidityPct: readNumber(a?.humidityPct, quality.air),
			feedbackLux: readNumber(b?.feedbackLux, quality.feedbackLux),
			safetyMode: safetyFresh && ['INIT', 'NORMAL', 'MAINT', 'FAULT'].includes(rawSafety) ? rawSafety : 'INIT',
			pumpMode: safetyFresh && ['IDLE', 'RUNNING', 'COOLDOWN'].includes(rawPump) ? rawPump : 'IDLE',
			lightOn: safetyFresh && stateBPayload?.data?.lightOn === true,
			faultCode: safetyFresh ? (stateBPayload?.data?.faultCode ?? null) : null,
			coverState: coverFresh && ['OPEN', 'CLOSED'].includes(rawCover) ? rawCover : 'UNKNOWN',
			potTilt: summaryCWindow > elapsedMs ? (deviceMap.C?.potTilt || null) : null,
			pitchDeg: readNumber(pose?.pitchDeg, quality.imu),
			rollDeg: readNumber(pose?.rollDeg, quality.imu),
			quality,
			source,
			lastUpdatedAt: timestamps.length ? Math.max(...timestamps) : null
		},
		nodes,
		offlineNodes,
		candidateNodes: NODE_IDS.filter((id) => Boolean(deviceMap[id]?.hasFreshCandidate)),
		onlineCount: NODE_IDS.length - offlineNodes.length,
		history,
		fetchedAt,
		expiresAt: expirations.length ? fetchedAt + Math.min(...expirations) : null
	}
}

/** 轮询关闭时也让已过观察窗口的读数失效，保留实验室可查看的历史。 */
export function expireLiveOverview(overview, now = Date.now()) {
	if (!overview?.expiresAt || now < overview.expiresAt) return overview
	const { health, nodes, history, sensor, fetchedAt } = overview
	return buildOverview({
		health,
		deviceMap: { A: nodes.A.summary, B: nodes.B.summary, C: nodes.C.summary },
		history,
		stateB: nodes.B.state,
		stateC: nodes.C.state,
		source: sensor.source,
		fetchedAt
	}, now - fetchedAt)
}

/**
 * 一次性拉取后端健康、三板设备摘要、遥测历史与 C/B 状态快照，
 * 并合成与前端 state.js 完全同构的 sensor 结构（严守 REAL 真实性与保守安全语义）。
 */
export async function fetchLiveOverview({ source = 'REAL', limit = 16, baseUrl } = {}) {
	const qs = `?source=${source}`
	const [health, devices, telA, telB, telC, stateB, stateC] = await Promise.all([
		requestJson('/health', { baseUrl }),
		requestJson(`/devices${qs}`, { baseUrl }),
		requestJson(`/devices/A/telemetry${qs}&limit=${limit}`, { baseUrl }).catch(() => []),
		requestJson(`/devices/B/telemetry${qs}&limit=${limit}`, { baseUrl }).catch(() => []),
		requestJson(`/devices/C/telemetry${qs}&limit=${limit}`, { baseUrl }).catch(() => []),
		requestJson(`/devices/B/state${qs}`, { baseUrl }).catch(() => null),
		requestJson(`/devices/C/state${qs}`, { baseUrl }).catch(() => null)
	])

	if (!health || health.ok === false || !Array.isArray(devices)) {
		throw new Error('后端设备接口返回异常')
	}
	const deviceMap = Object.fromEntries(NODE_IDS.map((id) => [id, devices.find((device) => device?.nodeId === id)]))
	return buildOverview({
		health,
		deviceMap,
		history: {
			A: Array.isArray(telA) ? telA : [],
			B: Array.isArray(telB) ? telB : [],
			C: Array.isArray(telC) ? telC : []
		},
		stateB,
		stateC,
		source,
		fetchedAt: Date.now()
	})
}
