/**
 * 后端 v1 业务服务层（天气 / 真 AI 建议 / AI 对话 / 可审计聚合分析）
 *
 * 与 Codex 后端契约对齐：
 *   GET  /api/v1/weather?lat=&lon=&city=
 *   GET  /api/v1/ai/advice?source=REAL|SIM&plantName=&species=&lat=&lon=&city=
 *   POST /api/v1/ai/chat
 *   GET  /api/v1/analytics?days=7|30&source=REAL|SIM
 *
 * 设计原则：
 *   1. 前端不持有任何外部 API Key（和风天气 Key / 大模型 Key 全部留在后端 .env）；
 *   2. 后端接口尚未上线或外部 API 超时时，自动无感降级到本地规则并诚实标记 source/degraded；
 *   3. 微信小程序定位优先使用 uni.getFuzzyLocation（更易过审、查天气精度足够）。
 */
import { getConnectionPrefs } from '@/utils/profile.js'
import * as advisor from '@/utils/advisor.js'

const LOCATION_KEY = 'sproutsync_weather_location'

export const CITY_PRESETS = [
	{ name: '重庆', lat: 29.563, lon: 106.5516 },
	{ name: '杭州', lat: 30.2741, lon: 120.1551 },
	{ name: '北京', lat: 39.9042, lon: 116.4074 },
	{ name: '上海', lat: 31.2304, lon: 121.4737 },
	{ name: '深圳', lat: 22.5431, lon: 114.0579 }
]

function resolveV1Url(path, overrideBaseUrl) {
	const prefs = getConnectionPrefs()
	const base = (overrideBaseUrl || prefs.baseUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '')

	// #ifdef H5
	const isLocalDefault = base === 'http://127.0.0.1:3000' || base === 'http://localhost:3000'
	const isSameOrigin = typeof window !== 'undefined' && window.location && base === window.location.origin
	if (isLocalDefault || isSameOrigin) {
		return path
	}
	// #endif

	return base + path
}

function v1Request(path, { method = 'GET', data, timeoutMs = 8000, baseUrl } = {}) {
	const url = resolveV1Url(path, baseUrl)
	return new Promise((resolve, reject) => {
		let settled = false
		const timer = setTimeout(() => {
			if (settled) return
			settled = true
			reject(new Error('服务响应超时'))
		}, timeoutMs + 300)

		uni.request({
			url,
			method,
			data,
			timeout: timeoutMs,
			header: {
				'content-type': 'application/json',
				'cache-control': 'no-cache'
			},
			success: (res) => {
				if (settled) return
				settled = true
				clearTimeout(timer)
				if (res.statusCode >= 200 && res.statusCode < 300) {
					resolve(res.data)
				} else {
					reject(new Error('接口未就绪 (' + res.statusCode + ')'))
				}
			},
			fail: (err) => {
				if (settled) return
				settled = true
				clearTimeout(timer)
				reject(new Error((err && err.errMsg) || '后端暂不可达'))
			}
		})
	})
}

export function getSavedLocation() {
	const saved = uni.getStorageSync(LOCATION_KEY)
	if (saved && typeof saved === 'object') return saved
	return { mode: 'city', city: '重庆', lat: 29.563, lon: 106.5516 }
}

export function saveLocation(loc) {
	uni.setStorageSync(LOCATION_KEY, loc)
	return loc
}

/** 请求微信模糊定位（或 H5 定位）以获取当前位置实况天气 */
export function requestUserLocation() {
	return new Promise((resolve, reject) => {
		// #ifdef MP-WEIXIN
		if (typeof uni.getFuzzyLocation === 'function') {
			uni.getFuzzyLocation({
				type: 'wgs84',
				success: (res) => {
					const loc = saveLocation({
						mode: 'gps',
						city: '当前位置',
						lat: Number(res.latitude.toFixed(4)),
						lon: Number(res.longitude.toFixed(4))
					})
					resolve(loc)
				},
				fail: (err) => reject(new Error((err && err.errMsg) || '未获得位置权限'))
			})
			return
		}
		// #endif

		// #ifdef H5
		if (typeof navigator !== 'undefined' && navigator.geolocation) {
			navigator.geolocation.getCurrentPosition(
				(pos) => {
					const loc = saveLocation({
						mode: 'gps',
						city: '当前位置',
						lat: Number(pos.coords.latitude.toFixed(4)),
						lon: Number(pos.coords.longitude.toFixed(4))
					})
					resolve(loc)
				},
				() => reject(new Error('浏览器未开启定位权限，请直接选择城市')),
				{ timeout: 6000 }
			)
			return
		}
		// #endif

		reject(new Error('当前环境不支持定位，请直接选择城市'))
	})
}

/** 拉取实时天气（优先后端和风天气代理，不可用时自动降级示例天气） */
export async function fetchWeatherService(locOverride) {
	const loc = locOverride || getSavedLocation()
	const query = loc.lat != null && loc.lon != null
		? `?lat=${encodeURIComponent(loc.lat)}&lon=${encodeURIComponent(loc.lon)}&city=${encodeURIComponent(loc.city || '')}`
		: `?city=${encodeURIComponent(loc.city || '重庆')}`

	try {
		const res = await v1Request('/api/v1/weather' + query, { timeoutMs: 5000 })
		if (res && res.type && res.temp != null) {
			return {
				type: res.type,
				label: res.label || '晴',
				temp: Math.round(Number(res.temp)),
				humidity: res.humidity != null ? Math.round(Number(res.humidity)) : null,
				city: res.city || loc.city || '当前位置',
				source: res.source || 'QWEATHER',
				isLive: res.source !== 'FALLBACK' && res.source !== 'DEMO',
				updatedAt: res.updatedAt || new Date().toISOString()
			}
		}
	} catch (e) {
		// 后端尚未上线和风天气代理，诚实降级为示例数据
	}

	const savedMock = uni.getStorageSync('sproutsync_weather') || 'sunny'
	const labels = { sunny: '晴', cloudy: '多云', rainy: '小雨', night: '晴夜' }
	return {
		type: savedMock,
		label: labels[savedMock] || '晴',
		temp: 22,
		humidity: 54,
		city: loc.city || '重庆',
		source: 'DEMO',
		isLive: false,
		updatedAt: null
	}
}

/** 拉取个性化 AI 建议（优先后端真大模型，未上线或超时降级本地规则引擎） */
export async function fetchAiAdviceService({ sensor, plant, weather, isReal }) {
	const name = (plant && plant.name) || '沐芽'
	const species = (plant && plant.species) || '桌面绿萝'
	const loc = getSavedLocation()
	const params = [
		`source=${isReal ? 'REAL' : 'SIM'}`,
		`plantName=${encodeURIComponent(name)}`,
		`species=${encodeURIComponent(species)}`,
		`city=${encodeURIComponent((weather && weather.city) || loc.city || '')}`
	]
	if (loc.lat != null && loc.lon != null) {
		params.push(`lat=${encodeURIComponent(loc.lat)}`, `lon=${encodeURIComponent(loc.lon)}`)
	}
	const qs = '?' + params.join('&')

	try {
		const res = await v1Request('/api/v1/ai/advice' + qs, { timeoutMs: 12000 })
		if (res && res.whisper && Array.isArray(res.cards) && res.cards.length && (isReal || !res.degraded)) {
			return {
				whisper: res.whisper,
				cards: res.cards,
				model: res.model || 'LLM',
				degraded: !!res.degraded,
				sourceNote: res.degraded
					? '后端大模型暂不可用 · 已自动降级为规则分析'
					: `由 ${res.model || 'AI 大模型'} 结合实机与天气实时生成`
			}
		}
	} catch (e) {
		// 后端 AI 接口待接入或暂不可达，平滑降级本地规则
	}

	const local = advisor.buildAdvisorReport(sensor, name, isReal)
	return Object.assign({}, local, {
		model: 'local-rules',
		degraded: true,
		sourceNote: isReal
			? '本地规则分析（基于实时读数 · 填入后端大模型 Key 后切换真 AI）'
			: '本地规则顾问（演示快照 · 填入后端大模型 Key 后切换真 AI）'
	})
}

/** AI 自由多轮对话（优先后端大模型，降级本地规则问答） */
export async function sendAiChatService({ question, history = [], sensor, plant, weather, isReal }) {
	const name = (plant && plant.name) || '沐芽'
	// 严格对齐后端 routes.mjs 的 additionalProperties: false 天气字段白名单
	const cleanWeather = weather && typeof weather === 'object'
		? {
			city: String(weather.city || ''),
			label: String(weather.label || ''),
			source: String(weather.source || 'DEMO'),
			temp: weather.temp != null && Number.isFinite(Number(weather.temp)) ? Number(weather.temp) : null,
			humidity: weather.humidity != null && Number.isFinite(Number(weather.humidity))
				? Math.max(0, Math.min(100, Number(weather.humidity)))
				: null
		}
		: null
	const cleanHistory = (history || [])
		.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
		.slice(-6)
		.map((m) => ({ role: m.role, content: String(m.content).trim() }))
	try {
		const res = await v1Request('/api/v1/ai/chat', {
			method: 'POST',
			timeoutMs: 15000,
			data: {
				question,
				history: cleanHistory,
				source: isReal ? 'REAL' : 'SIM',
				plantName: name,
				species: (plant && plant.species) || '桌面绿萝',
				weather: cleanWeather
			}
		})
		if (res && res.reply && (isReal || !res.degraded)) {
			return {
				reply: res.reply,
				model: res.model || 'LLM',
				degraded: !!res.degraded
			}
		}
	} catch (e) {
		// 降级到本地规则回答
	}

	return {
		reply: advisor.answerQuestion(question, sensor, name, isReal),
		model: 'local-rules',
		degraded: true
	}
}

/**
 * 构建可审计的 7 天 / 30 天养护构成数据与多维趋势线
 * 评分公开透明：总分 100 = 光照达标(0-40) + 水分舒适(0-40) + 守护稳定(0-20)
 */
export async function fetchAnalyticsService({ days = 7, source = 'SIM', liveHistory = null } = {}) {
	try {
		const res = await v1Request(`/api/v1/analytics?days=${days}&source=${source}`, { timeoutMs: 5000 })
		if (res && Array.isArray(res.daily) && res.daily.length) {
			// REAL 模式严格按后端 SQLite 真审计数据原样展示；SIM 演示模式下仅当库内有样本才覆盖本地示例
			const hasSamples = res.daily.some((d) => Number(d.total || 0) > 0)
			if (source === 'REAL' || hasSamples) {
				return Object.assign({}, res, { isLive: source === 'REAL' })
			}
		}
	} catch (e) {
		// 后端聚合接口不可达时使用本地透明模型
	}

	const count = days === 30 ? 12 : 7
	const today = new Date()
	const sampleProfiles = [
		{ light: 26, water: 24, guard: 18, lux: 1840, soil: 38, note: '室内光线偏柔，建议傍晚补光' },
		{ light: 30, water: 28, guard: 20, lux: 2620, soil: 44, note: '定量补水后叶片迅速舒展' },
		{ light: 24, water: 30, guard: 20, lux: 1560, soil: 49, note: '阴天散射光，土壤湿度平稳' },
		{ light: 34, water: 32, guard: 16, lux: 3420, soil: 52, note: '开盖整理叶面 1 次，保护正常触发' },
		{ light: 36, water: 26, guard: 20, lux: 3890, soil: 36, note: '光线充足，水分轻微下降' },
		{ light: 35, water: 34, guard: 20, lux: 3510, soil: 47, note: '全天三项指标均衡稳定' },
		{ light: 38, water: 35, guard: 20, lux: 3280, soil: 48, note: '晨光透亮、土壤舒适、守护在线' }
	]

	// 若处于实时模式且后端已有真实 B/C 遥测历史，把最新一天直接用实测值覆写
	const hasRealB = !!(liveHistory && Array.isArray(liveHistory.B) && liveHistory.B.length)
	const hasRealA = !!(liveHistory && Array.isArray(liveHistory.A) && liveHistory.A.length)
	const daily = []

	for (let i = count - 1; i >= 0; i--) {
		const d = new Date(today.getTime() - i * 86400000)
		const label = `${d.getMonth() + 1}月${d.getDate()}日`
		const base = sampleProfiles[(count - 1 - i) % sampleProfiles.length]
		let light = base.light
		let water = base.water
		let guard = base.guard
		let lux = base.lux
		let soil = base.soil
		let note = base.note

		if (i === 0 && (hasRealA || hasRealB)) {
			const latestLux = hasRealA ? Number(liveHistory.A[0].lux || 0) : Number(liveHistory.B[0].feedbackLux || 0)
			lux = Math.round(latestLux)
			light = Math.min(40, Math.max(8, Math.round((latestLux / 3000) * 40)))
			water = 0 // 土壤探头未接入时诚实记 0（不编造）
			soil = 0
			guard = 14
			note = `实测参考光照 ${lux} lx；土壤探头待接入，按实测维度公开计分`
		}

		daily.push({
			date: label,
			shortDate: `${d.getMonth() + 1}/${d.getDate()}`,
			light,
			water,
			guard,
			total: light + water + guard,
			lux,
			soil,
			note
		})
	}

	const sumLight = daily.reduce((a, b) => a + b.light, 0)
	const sumWater = daily.reduce((a, b) => a + b.water, 0)
	const sumGuard = daily.reduce((a, b) => a + b.guard, 0)
	const grand = Math.max(1, sumLight + sumWater + sumGuard)

	return {
		days,
		isLive: hasRealA || hasRealB,
		rangeText: `${today.getFullYear()}/${daily[0].shortDate} – ${today.getFullYear()}/${daily[daily.length - 1].shortDate}`,
		formulaNote: '满分 100 = 光照达标(40) + 水分舒适(40) + 守护稳定(20)',
		daily,
		breakdown: [
			{ key: 'light', label: '光照达标', color: '#0a66d6', pct: ((sumLight / grand) * 100).toFixed(1) + '%', avg: Math.round(sumLight / daily.length) },
			{ key: 'water', label: '水分舒适', color: '#ea7b2a', pct: ((sumWater / grand) * 100).toFixed(1) + '%', avg: Math.round(sumWater / daily.length) },
			{ key: 'guard', label: '守护稳定', color: '#2b9e63', pct: ((sumGuard / grand) * 100).toFixed(1) + '%', avg: Math.round(sumGuard / daily.length) }
		]
	}
}
