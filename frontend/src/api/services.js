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
import { resolveBackendUrl } from '@/utils/profile.js'
import { getAuthToken } from '@/api/account.js'
import * as advisor from '@/utils/advisor.js'
import { createSseParser } from '@/utils/sse.js'

const LOCATION_KEY = 'sproutsync_weather_location'
const LAST_LIVE_WEATHER_KEY = 'sproutsync_last_live_weather'

function resolveV1Url(path, overrideBaseUrl) {
	return resolveBackendUrl(path, { overrideBaseUrl })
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

		const header = {
			'content-type': 'application/json',
			'cache-control': 'no-cache'
		}
		const token = getAuthToken()
		if (token) header.authorization = 'Bearer ' + token

		uni.request({
			url,
			method,
			data,
			timeout: timeoutMs,
			header,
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
	return { mode: 'city', city: '重庆·北碚', lat: 29.8254, lon: 106.4379 }
}

export function saveLocation(loc) {
	uni.setStorageSync(LOCATION_KEY, loc)
	return loc
}

function isLiveWeather(w) {
	return w && w.type && w.temp != null && w.temp !== '' && Number.isFinite(Number(w.temp)) &&
		w.source !== 'FALLBACK' && w.source !== 'DEMO'
}

export function getLastLiveWeather() {
	const saved = uni.getStorageSync(LAST_LIVE_WEATHER_KEY)
	return isLiveWeather(saved) ? saved : null
}

export function getWeatherFallback(locOverride) {
	const lastLive = getLastLiveWeather()
	if (lastLive) {
		return { ...lastLive, isLive: true, keptLastLive: true, failed: true }
	}
	const loc = locOverride || getSavedLocation()
	return {
		type: 'cloudy',
		label: '待更新',
		temp: '--',
		humidity: null,
		city: loc.city && loc.city !== '当前位置' ? loc.city : '重庆·北碚',
		source: 'FALLBACK',
		isLive: false,
		keptLastLive: false,
		failed: true
	}
}

function saveGpsLocation(latitude, longitude) {
	const prev = getSavedLocation()
	const city = prev.city && prev.city !== '当前位置' ? prev.city : getLastLiveWeather()?.city
	return saveLocation({
		mode: 'gps',
		city: city || '当前位置',
		lat: Number(Number(latitude).toFixed(4)),
		lon: Number(Number(longitude).toFixed(4))
	})
}

/** 从微信原生省市区滚轮结果保存地区（零隐私权限审核） */
export function saveRegionLocation(regionArray) {
	const arr = Array.isArray(regionArray) ? regionArray : []
	const prov = String(arr[0] || '').trim().replace(/(?:省|市|自治区|特别行政区)$/, '')
	const city = String(arr[1] || '').trim().replace(/(?:市|地区|自治州|盟)$/, '')
	const area = String(arr[2] || '').trim().replace(/(?:区|县|市)$/, '') || String(arr[2] || '').trim()
	const major = city && !/^市辖区|县|省直辖/.test(city) ? city : prov
	let label = area || major || '重庆'
	if (major && area && major !== area) {
		label = `${major}·${area}`
	} else if (prov && area && prov !== area) {
		label = `${prov}·${area}`
	}
	return saveLocation({ mode: 'region', city: label, region: arr, lat: null, lon: null })
}

/** 获取模糊定位（微信小程序使用已过审的 wx.getFuzzyLocation，H5 使用浏览器地理定位） */
export function requestUserLocation() {
	return new Promise((resolve, reject) => {
		// #ifdef MP-WEIXIN
		const finishMpLoc = (res) => {
			if (res && res.latitude != null && res.longitude != null) {
				resolve(saveGpsLocation(res.latitude, res.longitude))
				return true
			}
			return false
		}
		if (typeof uni.getFuzzyLocation === 'function') {
			uni.getFuzzyLocation({
				type: 'wgs84',
				success: (res) => {
					if (!finishMpLoc(res)) reject(new Error('未获取到有效位置坐标'))
				},
				fail: (err) => {
					const msg = String((err && err.errMsg) || '')
					if (/frequently|often|limit|30s/i.test(msg)) {
						reject(new Error('定位请求过于频繁，请直接使用上次位置或稍后再试'))
					} else if (/auth deny|authorize|permission/i.test(msg)) {
						reject(new Error('未授权位置权限，可使用下方手动选择省市区'))
					} else {
						reject(new Error(msg || '暂时无法获取当前位置，可使用下方手动选择省市区'))
					}
				}
			})
			return
		}
		if (typeof wx !== 'undefined' && typeof wx.getFuzzyLocation === 'function') {
			wx.getFuzzyLocation({
				type: 'wgs84',
				success: (res) => {
					if (!finishMpLoc(res)) reject(new Error('未获取到有效位置坐标'))
				},
				fail: (err) => {
					const msg = String((err && err.errMsg) || '')
					reject(new Error(msg || '暂时无法获取当前位置，可使用下方手动选择省市区'))
				}
			})
			return
		}
		reject(new Error('当前微信基础库版本过低，请使用下方手动选择省市区'))
		return
		// #endif

		// #ifdef H5
		if (typeof navigator !== 'undefined' && navigator.geolocation) {
			navigator.geolocation.getCurrentPosition(
				(pos) => {
					resolve(saveGpsLocation(pos.coords.latitude, pos.coords.longitude))
				},
				() => reject(new Error('浏览器未开启定位权限，请刷新或使用微信小程序选区')),
				{ timeout: 6000 }
			)
			return
		}
		// #endif

		reject(new Error('请通过地区选择器切换当前所在省市区'))
	})
}

/** 拉取实时天气（支持经纬度并行反查真实区县名，不可用时自动降级） */
export async function fetchWeatherService(locOverride) {
	const loc = locOverride || getSavedLocation()
	let query
	if (loc.lat != null && loc.lon != null) {
		const resolveFlag = loc.mode === 'gps' || !loc.city || loc.city === '当前位置' ? '&resolveCity=1' : ''
		const cityPart = loc.city && loc.city !== '当前位置' ? `&city=${encodeURIComponent(loc.city)}` : ''
		query = `?lat=${encodeURIComponent(loc.lat)}&lon=${encodeURIComponent(loc.lon)}${cityPart}${resolveFlag}`
	} else {
		query = `?city=${encodeURIComponent(loc.city || '重庆·北碚')}`
	}

	try {
		const res = await v1Request('/api/v1/weather' + query, { timeoutMs: 8500 })
		if (isLiveWeather(res)) {
			const resolvedCity = res.city || loc.city || '当前位置'
			if (loc.mode === 'gps' && resolvedCity !== '当前位置') {
				const current = getSavedLocation()
				if (current.mode === 'gps' && current.lat === loc.lat && current.lon === loc.lon) {
					saveLocation({ ...current, city: resolvedCity })
				}
			}
			const weather = {
				type: res.type,
				label: res.label || '晴',
				temp: Math.round(Number(res.temp)),
				humidity: res.humidity != null && Number.isFinite(Number(res.humidity))
					? Math.round(Number(res.humidity)) : null,
				city: resolvedCity,
				source: res.source || 'QWEATHER',
				isLive: true,
				keptLastLive: false,
				failed: false,
				updatedAt: res.updatedAt || new Date().toISOString()
			}
			uni.setStorageSync(LAST_LIVE_WEATHER_KEY, weather)
			return weather
		}
	} catch (e) {
		// 请求异常时优先保留本机上次实况。
	}

	return getWeatherFallback(loc)
}

/** 拉取个性化 AI 建议（优先后端真大模型 + 历史依据，未上线或超时降级本地规则引擎） */
export async function fetchAiAdviceService({ sensor, plant, weather, isReal }) {
	const name = (plant && plant.name) || '沐芽'
	const species = (plant && plant.species) || '桌面绿萝'
	const loc = getSavedLocation()
	const params = [
		'view=enhanced',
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
		const res = await v1Request('/api/v1/ai/advice' + qs, { timeoutMs: 14000 })
		if (res && res.whisper && Array.isArray(res.cards) && res.cards.length && (isReal || !res.degraded)) {
			return {
				whisper: res.whisper,
				cards: res.cards,
				model: res.model || 'LLM',
				degraded: !!res.degraded,
				evidence: Array.isArray(res.evidence) ? res.evidence : [],
				actions: Array.isArray(res.actions) ? res.actions : [],
				asOf: res.asOf || null,
				sourceNote: res.degraded
					? '当前传感器或模型服务受限 · 已切为本地规则建议'
					: '已结合实机状态、近期记录与位置天气实时评估'
			}
		}
	} catch (e) {
		// 后端 AI 接口待接入或暂不可达，平滑降级本地规则
	}

	const local = advisor.buildAdvisorReport(sensor, name, isReal)
	return Object.assign({}, local, {
		model: 'local-rules',
		degraded: true,
		evidence: [],
		actions: [{ type: 'VIEW_ANALYTICS', label: '查看养护记录', target: 'analytics' }],
		asOf: null,
		sourceNote: isReal
			? '基于当前设备实时读数的本地规则建议'
			: '基于当前演示状态的本地规则建议'
	})
}

function buildChatPayload({ question, conversationId, clientTurnId, history = [], plant, weather, isReal }) {
	const name = (plant && plant.name) || '沐芽'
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
		.slice(-8)
		.map((m) => ({ role: m.role, content: String(m.content).trim() }))

	const payload = {
		question: String(question || '').trim(),
		source: isReal ? 'REAL' : 'SIM',
		plantName: name,
		species: (plant && plant.species) || '桌面绿萝',
		weather: cleanWeather
	}
	if (conversationId) payload.conversationId = conversationId
	if (clientTurnId) payload.clientTurnId = clientTurnId
	if (!conversationId || !getAuthToken()) {
		payload.history = cleanHistory
	}
	return payload
}

/** AI 自由多轮对话（增强 JSON 接口，用于流式不可用或降级兜底） */
export async function sendAiChatService({ question, conversationId, clientTurnId, history = [], sensor, plant, weather, isReal }) {
	const name = (plant && plant.name) || '沐芽'
	const payload = buildChatPayload({ question, conversationId, clientTurnId, history, plant, weather, isReal })
	try {
		const res = await v1Request('/api/v1/ai/chat?view=enhanced', {
			method: 'POST',
			timeoutMs: 25000,
			data: payload
		})
		if (res && res.reply && (isReal || !res.degraded)) {
			return {
				conversationId: res.conversationId || conversationId || null,
				messageId: res.messageId || 'msg-' + Date.now(),
				reply: res.reply,
				model: res.model || 'LLM',
				degraded: !!res.degraded,
				evidence: Array.isArray(res.evidence) ? res.evidence : [],
				actions: Array.isArray(res.actions) ? res.actions : [],
				memoryCandidates: Array.isArray(res.memoryCandidates) ? res.memoryCandidates : [],
				finishReason: res.finishReason || 'stop'
			}
		}
	} catch (e) {
		// 降级到本地规则回答
	}

	return {
		conversationId: conversationId || null,
		messageId: 'local-' + Date.now(),
		reply: advisor.answerQuestion(question, sensor, name, isReal),
		model: 'local-rules',
		degraded: true,
		evidence: [],
		actions: [{ type: 'VIEW_HISTORY', label: '查看近期记录', target: 'history' }],
		memoryCandidates: [],
		finishReason: 'stop'
	}
}

function splitLocalTextChunks(text) {
	const raw = String(text || '')
	if (!raw) return []
	const parts = raw.match(/.{1,12}/gs) || [raw]
	return parts
}

function emitFallbackStream({ res, onEvent, startSeq = 1 }) {
	let seq = startSeq
	const emit = (obj) => {
		if (typeof onEvent === 'function') onEvent(obj)
	}
	if (seq === 1) {
		emit({
			seq: seq++,
			phase: 'context',
			conversationId: res.conversationId || null,
			messageId: res.messageId || ('msg-' + Date.now()),
			label: res.degraded ? '正在结合当前状态整理本地建议…' : '已读取植物档案与近期记录'
		})
		emit({
			seq: seq++,
			phase: 'thinking',
			label: res.degraded ? '本地规则分析中…' : '园艺顾问正在梳理建议…',
			evidenceCount: (res.evidence || []).length
		})
	}
	for (const chunk of splitLocalTextChunks(res.reply)) {
		emit({ seq: seq++, phase: 'delta', text: chunk })
	}
	for (const cand of res.memoryCandidates || []) {
		emit({ seq: seq++, phase: 'memory', status: 'pending', candidate: cand })
	}
	emit({
		seq: seq++,
		phase: 'done',
		conversationId: res.conversationId || null,
		messageId: res.messageId || ('msg-' + Date.now()),
		degraded: !!res.degraded,
		model: res.model || 'local-rules',
		finishReason: res.finishReason || 'stop',
		evidence: res.evidence || [],
		actions: res.actions || [],
		memoryCandidates: res.memoryCandidates || []
	})
}

/**
 * 流式 AI 多轮对话（优先 POST /api/v1/ai/chat/stream SSE；小程序走 enableChunked + ASCII-safe JSON）
 * 返回 { abort, promise }
 */
export function streamAiChatService({ question, conversationId, clientTurnId, history = [], sensor, plant, weather, isReal, onEvent }) {
	const payload = buildChatPayload({ question, conversationId, clientTurnId, history, plant, weather, isReal })
	const url = resolveV1Url('/api/v1/ai/chat/stream')
	const header = {
		'content-type': 'application/json',
		accept: 'text/event-stream',
		'cache-control': 'no-cache'
	}
	const token = getAuthToken()
	if (token) header.authorization = 'Bearer ' + token

	let aborted = false
	let mpTask = null
	let h5Controller = null

	const abort = () => {
		if (aborted) return
		aborted = true
		if (mpTask && typeof mpTask.abort === 'function') {
			try { mpTask.abort() } catch (e) {}
		}
		if (h5Controller && typeof h5Controller.abort === 'function') {
			try { h5Controller.abort() } catch (e) {}
		}
	}

	const runFallback = async () => {
		if (aborted) return
		// 若 /stream 阶段已写入 interrupted 占坑，回退普通接口时切换降级 turnId 避免 409 TURN_INTERRUPTED
		const fbTurnId = clientTurnId ? `${clientTurnId}-fb` : undefined
		const res = await sendAiChatService({ question, conversationId, clientTurnId: fbTurnId, history, sensor, plant, weather, isReal })
		if (aborted) return
		emitFallbackStream({ res, onEvent })
	}

	const promise = (async () => {
		// #ifdef MP-WEIXIN
		const requestApi = (typeof wx !== 'undefined' && typeof wx.request === 'function')
			? wx.request.bind(wx)
			: (typeof uni !== 'undefined' && typeof uni.request === 'function' ? uni.request.bind(uni) : null)

		if (requestApi) {
			const ok = await new Promise((resolve) => {
				let receivedChunk = false
				let sawTerminal = false
				let deltaBuffer = ''
				let maxSeq = 0
				const parser = createSseParser({
					onEvent: (evt) => {
						if (aborted) return
						if (typeof evt.seq === 'number' && evt.seq > maxSeq) maxSeq = evt.seq
						if (evt.phase === 'delta' && evt.text) deltaBuffer += evt.text
						if (evt.phase === 'done' || evt.phase === 'error') sawTerminal = true
						if (typeof onEvent === 'function') onEvent(evt)
					}
				})

				const finishSuccess = async (res) => {
					if (aborted) {
						resolve(true)
						return
					}
					if (!receivedChunk && res && res.data) {
						try { parser.feed(res.data) } catch (e) {}
					}
					let endSummary = { sawDone: sawTerminal, sawError: false }
					try { endSummary = parser.end() } catch (e) {}
					if (res && res.statusCode >= 200 && res.statusCode < 300) {
						if (!sawTerminal && !endSummary.sawDone && !endSummary.sawError && deltaBuffer) {
							if (typeof onEvent === 'function') {
								onEvent({
									seq: maxSeq + 1,
									phase: 'done',
									degraded: false,
									finishReason: 'interrupted',
									evidence: [],
									actions: [],
									memoryCandidates: []
								})
							}
							resolve(true)
							return
						}
						resolve(sawTerminal || receivedChunk)
						return
					}
					resolve(false)
				}

				try {
					mpTask = requestApi({
						url,
						method: 'POST',
						data: payload,
						header,
						timeout: 75000,
						enableChunked: true,
						responseType: 'arraybuffer',
						success: (res) => { finishSuccess(res) },
						fail: () => { resolve(false) }
					})
					if (mpTask && typeof mpTask.onChunkReceived === 'function') {
						mpTask.onChunkReceived((res) => {
							if (aborted) return
							receivedChunk = true
							try {
								parser.feed(res && res.data)
							} catch (e) {
								sawTerminal = true
								if (typeof onEvent === 'function') {
									onEvent({ seq: maxSeq + 1, phase: 'error', code: 'PARSE_ERROR', message: '流式帧解析失败', retryable: true })
								}
							}
						})
					}
				} catch (e) {
					resolve(false)
				}
			})

			if (ok || aborted) return
			await runFallback()
			return
		}
		// #endif

		// #ifdef H5
		if (typeof fetch === 'function' && typeof AbortController !== 'undefined') {
			h5Controller = new AbortController()
			try {
				const resp = await fetch(url, {
					method: 'POST',
					headers: header,
					body: JSON.stringify(payload),
					signal: h5Controller.signal
				})
				if (!resp.ok || !resp.body || typeof resp.body.getReader !== 'function') {
					await runFallback()
					return
				}
				const reader = resp.body.getReader()
				let sawTerminal = false
				let maxSeq = 0
				let deltaBuffer = ''
				const parser = createSseParser({
					onEvent: (evt) => {
						if (aborted) return
						if (typeof evt.seq === 'number' && evt.seq > maxSeq) maxSeq = evt.seq
						if (evt.phase === 'delta' && evt.text) deltaBuffer += evt.text
						if (evt.phase === 'done' || evt.phase === 'error') sawTerminal = true
						if (typeof onEvent === 'function') onEvent(evt)
					}
				})
				while (!aborted) {
					const { value, done } = await reader.read()
					if (done) break
					if (value && value.byteLength) parser.feed(value)
				}
				const summary = parser.end()
				if (!aborted && !sawTerminal && !summary.sawDone && !summary.sawError) {
					if (deltaBuffer) {
						if (typeof onEvent === 'function') {
							onEvent({
								seq: maxSeq + 1,
								phase: 'done',
								degraded: false,
								finishReason: 'interrupted',
								evidence: [],
								actions: [],
								memoryCandidates: []
							})
						}
					} else {
						await runFallback()
					}
				}
				return
			} catch (e) {
				if (aborted || (e && e.name === 'AbortError')) return
				await runFallback()
				return
			}
		}
		// #endif

		await runFallback()
	})()

	return { abort, promise }
}

/** 真实历史养护时间线（与记录页/AI依据共享） */
export async function fetchCareHistoryService({ days = 14, limit = 30, source = 'REAL' } = {}) {
	try {
		const res = await v1Request(`/api/v1/care/history?days=${days}&limit=${limit}&source=${source}`, { timeoutMs: 6000 })
		if (res && Array.isArray(res.events)) return res
	} catch (e) {
		// 后端历史接口未就绪或暂不可达时返回空态
	}
	return { accessState: 'FALLBACK', source, windowDays: days, observedDays: 0, events: [] }
}

export async function fetchAiConversations() {
	try {
		const res = await v1Request('/api/v1/ai/conversations', { timeoutMs: 6000 })
		return Array.isArray(res?.conversations) ? res.conversations : []
	} catch (e) {
		return []
	}
}

export async function createAiConversation() {
	return v1Request('/api/v1/ai/conversations', { method: 'POST', data: {}, timeoutMs: 6000 })
}

export async function fetchAiMessages(conversationId) {
	const res = await v1Request(`/api/v1/ai/conversations/${encodeURIComponent(conversationId)}/messages`, { timeoutMs: 6000 })
	return res || { conversation: null, messages: [] }
}

export async function deleteAiConversation(conversationId) {
	return v1Request(`/api/v1/ai/conversations/${encodeURIComponent(conversationId)}`, { method: 'DELETE', data: {}, timeoutMs: 6000 })
}

export async function fetchAiMemories() {
	try {
		const res = await v1Request('/api/v1/ai/memories', { timeoutMs: 6000 })
		return Array.isArray(res?.memories) ? res.memories : []
	} catch (e) {
		return []
	}
}

export async function createAiMemory({ content, memoryKey }) {
	return v1Request('/api/v1/ai/memories', {
		method: 'POST',
		data: { content, ...(memoryKey ? { memoryKey } : {}) },
		timeoutMs: 6000
	})
}

export async function updateAiMemory(id, patch) {
	return v1Request(`/api/v1/ai/memories/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		data: patch || {},
		timeoutMs: 6000
	})
}

export async function deleteAiMemory(id) {
	return v1Request(`/api/v1/ai/memories/${encodeURIComponent(id)}`, {
		method: 'DELETE',
		data: {},
		timeoutMs: 6000
	})
}

export async function fetchAiPreferences() {
	try {
		return await v1Request('/api/v1/ai/preferences', { timeoutMs: 5000 })
	} catch (e) {
		return { historyEnabled: true, memoryEnabled: true, autoSuggestMemory: true }
	}
}

export async function updateAiPreferences(patch) {
	return v1Request('/api/v1/ai/preferences', {
		method: 'PATCH',
		data: patch || {},
		timeoutMs: 5000
	})
}

/**
 * 构建可审计的 7 天 / 30 天养护构成数据与多维趋势线
 * 评分公开透明：总分 100 = 光照达标(0-40) + 水分舒适(0-40) + 守护稳定(0-20)
 */
export async function fetchAnalyticsService({ days = 7, source = 'SIM' } = {}) {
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
		// 后端聚合接口不可达时，实机等待同步，演示模式使用本地样本。
	}
	if (source === 'REAL') {
		return { days, isLive: false, rangeText: '暂无实时养护数据', daily: [], breakdown: [] }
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

	const daily = []

	for (let i = count - 1; i >= 0; i--) {
		const d = new Date(today.getTime() - i * 86400000)
		const label = `${d.getMonth() + 1}月${d.getDate()}日`
		const { light, water, guard, lux, soil, note } = sampleProfiles[(count - 1 - i) % sampleProfiles.length]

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
		isLive: false,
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
