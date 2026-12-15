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
	const parsed = safeParseJson(sample.qualityJson) || safeParseJson(sample.payloadJson)?.quality
	return parsed && typeof parsed === 'object' ? parsed : {}
}

/**
 * 一次性拉取后端健康、三板设备摘要、遥测历史与 C/B 状态快照，
 * 并合成与前端 state.js 完全同构的 sensor 结构（严守 REAL 真实性与保守安全语义）。
 */
export async function fetchLiveOverview({ source = 'REAL', limit = 16, baseUrl } = {}) {
	const qs = `?source=${source}`
	const [health, devices, telA, telB, telC, stateB, stateC] = await Promise.all([
		requestJson('/health', { baseUrl }),
		requestJson(`/devices${qs}`, { baseUrl }).catch(() => []),
		requestJson(`/devices/A/telemetry${qs}&limit=${limit}`, { baseUrl }).catch(() => []),
		requestJson(`/devices/B/telemetry${qs}&limit=${limit}`, { baseUrl }).catch(() => []),
		requestJson(`/devices/C/telemetry${qs}&limit=${limit}`, { baseUrl }).catch(() => []),
		requestJson(`/devices/B/state${qs}`, { baseUrl }).catch(() => null),
		requestJson(`/devices/C/state${qs}`, { baseUrl }).catch(() => null)
	])

	const latestA = Array.isArray(telA) && telA.length ? telA[0] : null
	const latestB = Array.isArray(telB) && telB.length ? telB[0] : null
	const latestC = Array.isArray(telC) && telC.length ? telC[0] : null

	const stateBPayload = safeParseJson(stateB && stateB.payloadJson)
	const stateCPayload = safeParseJson(stateC && stateC.payloadJson)
	const qA = parseQuality(latestA)
	const qB = parseQuality(latestB)
	const qC = parseQuality(latestC)

	const rawCover = stateCPayload?.data?.coverState
	const coverFresh = !!(stateC && stateC.observedFresh)
	const coverState = coverFresh && (rawCover === 'OPEN' || rawCover === 'CLOSED' || rawCover === 'UNKNOWN')
		? rawCover
		: 'UNKNOWN'

	const rawSafety = stateBPayload?.data?.safetyMode
	const safetyFresh = !!(stateB && stateB.observedFresh)
	const safetyMode = safetyFresh && ['INIT', 'NORMAL', 'MAINT', 'FAULT'].includes(rawSafety)
		? rawSafety
		: 'INIT'

	const pumpMode = safetyFresh && ['IDLE', 'RUNNING', 'COOLDOWN'].includes(stateBPayload?.data?.pumpMode)
		? stateBPayload.data.pumpMode
		: 'IDLE'

	const lightOn = safetyFresh ? stateBPayload?.data?.lightOn === true : false

	const deviceMap = {}
	if (Array.isArray(devices)) {
		devices.forEach((d) => {
			if (d && d.nodeId) deviceMap[d.nodeId] = d
		})
	}

	const timestamps = [latestA?.receivedAt, latestB?.receivedAt, latestC?.receivedAt, stateC?.receivedAt]
		.filter(Boolean)
		.map((t) => new Date(t).getTime())
		.filter((n) => Number.isFinite(n))
	const lastUpdatedAt = timestamps.length ? Math.max(...timestamps) : null

	const sensor = {
		lux: latestA && latestA.lux != null ? latestA.lux : null,
		soilRaw: latestA && latestA.soilRaw != null ? latestA.soilRaw : null,
		soilMoisturePct: latestA && latestA.soilMoisturePct != null ? latestA.soilMoisturePct : null,
		temperatureC: latestA && latestA.temperatureC != null ? latestA.temperatureC : null,
		humidityPct: latestA && latestA.humidityPct != null ? latestA.humidityPct : null,
		feedbackLux: latestB && latestB.feedbackLux != null ? latestB.feedbackLux : null,
		safetyMode,
		pumpMode,
		lightOn,
		coverState,
		potTilt: deviceMap.C?.potTilt || null,
		pitchDeg: latestC && latestC.pitchDeg != null ? latestC.pitchDeg : null,
		rollDeg: latestC && latestC.rollDeg != null ? latestC.rollDeg : null,
		quality: {
			lux: qA.lux || (latestB && latestB.feedbackLux != null ? (qB.feedbackLux || 'ok') : 'not_installed'),
			soil: qA.soil || 'not_installed',
			air: qA.air || 'not_installed',
			imu: qC.imu || (stateCPayload?.quality?.imu) || 'invalid'
		},
		source,
		lastUpdatedAt
	}

	return {
		ok: true,
		ready: !!(health && health.mqttConnected && health.subscriptionsReady),
		health,
		sensor,
		nodes: {
			A: { summary: deviceMap.A || null, latest: latestA, count: Array.isArray(telA) ? telA.length : 0 },
			B: { summary: deviceMap.B || null, latest: latestB, state: stateB, count: Array.isArray(telB) ? telB.length : 0 },
			C: {
				summary: deviceMap.C || null,
				latest: latestC,
				state: stateC,
				rawCover: rawCover || null,
				staleCover: !!rawCover && !coverFresh,
				count: Array.isArray(telC) ? telC.length : 0
			}
		},
		history: {
			A: Array.isArray(telA) ? telA : [],
			B: Array.isArray(telB) ? telB : [],
			C: Array.isArray(telC) ? telC : []
		},
		fetchedAt: Date.now()
	}
}
