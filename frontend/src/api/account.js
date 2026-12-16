/**
 * 用户认证（Auth）、控制板 B 单舱绑定（NFC / 扫码 / 配对码）与科学默认守护规则客户端
 *
 * 与后端 /api/v1/* 契约对齐：
 *   POST /api/v1/auth/register | login | wechat | demo | logout
 *   GET  /api/v1/auth/me
 *   POST /api/v1/auth/qr/create | poll | scan | confirm | reject | exchange
 *   GET  /api/v1/console/overview | history
 *   GET  /api/v1/chambers/current
 *   POST /api/v1/chambers/bind | unbind
 *   PUT  /api/v1/plants/current
 *   GET  /api/v1/care-profile
 *   PUT  /api/v1/care-profile
 *   POST /api/v1/care-profile/reset
 */
import { getConnectionPrefs, saveConnectionPrefs, saveProfile } from '@/utils/profile.js'

const TOKEN_KEY = 'sproutsync_auth_token'
const USER_KEY = 'sproutsync_auth_user'
const CHAMBER_KEY = 'sproutsync_bound_chamber'
const CARE_RULES_KEY = 'sproutsync_care_rules_v1'

export const DEFAULT_CARE_RULES = {
	luxLowThreshold: 2000,
	soilDryThresholdPct: 30,
	waterMaxSec: 3,
	waterCooldownSec: 60
}

export const CARE_RULE_SPECS = [
	{
		key: 'luxLowThreshold',
		label: '柔和补光参考线',
		hint: '低于此光照时提示补光',
		unit: 'lx',
		min: 500,
		max: 5000,
		step: 250,
		defaultVal: 2000,
		presets: [1000, 2000, 3000, 4000],
		safetyNote: '室内耐阴观叶植物推荐 1500–2500 lx，喜阳多肉可调至 3500 lx 以上。'
	},
	{
		key: 'soilDryThresholdPct',
		label: '土壤偏干提醒线',
		hint: '低于此湿度提示补水',
		unit: '%',
		min: 15,
		max: 60,
		step: 5,
		defaultVal: 30,
		presets: [20, 30, 40, 50],
		safetyNote: '绿萝/常春藤推荐 30%；多肉可调低至 20%，蕨类/喜湿盆栽可调至 45%。'
	},
	{
		key: 'waterMaxSec',
		label: '单次浇水安全上限',
		hint: '硬件本地强制限时停泵（只允许调低更保守）',
		unit: '秒',
		min: 1,
		max: 3,
		step: 1,
		defaultVal: 3,
		presets: [1, 2, 3],
		safetyNote: '受节点 B 固件本地 3 秒硬保护限制，云端只允许设为 1–3 秒，绝不突破硬件安全上限。'
	},
	{
		key: 'waterCooldownSec',
		label: '浇水保护间隔',
		hint: '防止短时间重复浇水（不可低于 1 分钟）',
		unit: '分钟',
		displayScale: 60,
		min: 60,
		max: 600,
		step: 60,
		defaultVal: 60,
		presets: [60, 120, 300, 600],
		safetyNote: '受节点 B 固件 1 分钟最小冷却保护限制，可设为 1–10 分钟防止短时间重复浇水。'
	}
]

export function formatRuleValue(spec, rawVal) {
	const v = Number(rawVal != null ? rawVal : spec.defaultVal)
	if (spec.displayScale) {
		return `${Math.round(v / spec.displayScale)} ${spec.unit}`
	}
	return `${v} ${spec.unit}`
}

export function isDefaultCareRules(values) {
	if (!values) return true
	return CARE_RULE_SPECS.every((s) => Number(values[s.key]) === s.defaultVal)
}

export function getAuthToken() {
	return String(uni.getStorageSync(TOKEN_KEY) || '')
}

export function getCachedUser() {
	const u = uni.getStorageSync(USER_KEY)
	return u && typeof u === 'object' ? u : null
}

export function getCachedChamber() {
	const c = uni.getStorageSync(CHAMBER_KEY)
	return c && typeof c === 'object' ? c : null
}

export function getLocalCareRules() {
	const saved = uni.getStorageSync(CARE_RULES_KEY)
	if (saved && saved.values) {
		return {
			values: Object.assign({}, DEFAULT_CARE_RULES, saved.values),
			revision: Number(saved.revision || 1)
		}
	}
	return {
		values: Object.assign({}, DEFAULT_CARE_RULES),
		revision: 1
	}
}

export function saveLocalCareRules(values, revision) {
	const next = {
		values: Object.assign({}, DEFAULT_CARE_RULES, values || {}),
		revision: Number(revision || 1)
	}
	uni.setStorageSync(CARE_RULES_KEY, next)
	return next
}

function resolveUserAvatarUrl(rawUrl) {
	if (!rawUrl || typeof rawUrl !== 'string') return ''
	const trimmed = rawUrl.trim()
	if (!trimmed) return ''
	if (/^(https?:|data:)/i.test(trimmed)) return trimmed
	return resolveApiUrl(trimmed.startsWith('/') ? trimmed : '/' + trimmed)
}

function normalizeUserRecord(user, sessionLike) {
	if (!user || typeof user !== 'object') return null
	const authMethod =
		(sessionLike && sessionLike.authMethod) ||
		user.authMethod ||
		''
	const rawAvatar = user.avatarUrl || ''
	const normalized = Object.assign({}, user, {
		avatarUrl: resolveUserAvatarUrl(rawAvatar),
		rawAvatarUrl: rawAvatar
	})
	if (authMethod) normalized.authMethod = authMethod
	return normalized
}

export function getResolvedAvatarUrl(user) {
	if (!user || typeof user !== 'object') return ''
	return resolveUserAvatarUrl(user.rawAvatarUrl || user.avatarUrl || '')
}

function saveAuthSession({ token, user, session, authMethod }) {
	if (token) uni.setStorageSync(TOKEN_KEY, token)
	if (user) {
		uni.setStorageSync(USER_KEY, normalizeUserRecord(user, session || { authMethod }))
	}
}

export function clearAuthSession() {
	uni.removeStorageSync(TOKEN_KEY)
	uni.removeStorageSync(USER_KEY)
	uni.removeStorageSync(CHAMBER_KEY)
}

function saveBoundChamber(chamber) {
	if (chamber && typeof chamber === 'object') {
		uni.setStorageSync(CHAMBER_KEY, chamber)
	} else {
		uni.removeStorageSync(CHAMBER_KEY)
	}
}

function resolveApiUrl(path) {
	const prefs = getConnectionPrefs()
	const base = (prefs.baseUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '')

	// #ifdef H5
	const isLocalDefault = base === 'http://127.0.0.1:3000' || base === 'http://localhost:3000'
	const isSameOrigin = typeof window !== 'undefined' && window.location && base === window.location.origin
	if (isLocalDefault || isSameOrigin) {
		return path
	}
	// #endif

	return base + path
}

function apiRequest(path, { method = 'GET', data, auth = false, timeoutMs = 8000 } = {}) {
	const url = resolveApiUrl(path)
	const header = {
		'content-type': 'application/json',
		'cache-control': 'no-cache'
	}
	const token = getAuthToken()
	if (auth && token) {
		header.authorization = 'Bearer ' + token
	}

	return new Promise((resolve, reject) => {
		let settled = false
		const timer = setTimeout(() => {
			if (settled) return
			settled = true
			reject(Object.assign(new Error('服务响应超时，请确认后端已启动'), { statusCode: 0 }))
		}, timeoutMs + 300)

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
					return
				}
				if (res.statusCode === 401 && auth) {
					clearAuthSession()
				}
				const msg = (res.data && (res.data.error || res.data.message)) || `请求失败 (${res.statusCode})`
				reject(Object.assign(new Error(msg), {
					statusCode: res.statusCode,
					code: res.data && res.data.code,
					payload: res.data
				}))
			},
			fail: (err) => {
				if (settled) return
				settled = true
				clearTimeout(timer)
				const raw = (err && err.errMsg) || ''
				let friendly = raw || '后端暂不可达'
				if (/url not in domain list/i.test(raw)) {
					friendly = '微信拦截了未备案 IP 请求：请点右上角「··· → 打开调试」后重试'
				} else if (/timeout/i.test(raw) || /failed to connect|ERR_CONNECTION/i.test(raw)) {
					friendly = '连接不到后端：真机请连电脑热点并切换为 192.168.137.1:3000'
				}
				reject(Object.assign(new Error(friendly), { statusCode: 0, rawErrMsg: raw }))
			}
		})
	})
}

/** 同步当前登录态、绑定舱体、植物档案与守护规则 */
export async function syncSessionFromServer() {
	if (!getAuthToken()) return null
	const res = await apiRequest('/api/v1/auth/me', { auth: true })
	if (res && res.user) {
		uni.setStorageSync(USER_KEY, normalizeUserRecord(res.user, res.session || res))
		saveBoundChamber(res.chamber || null)
		if (res.plant) {
			saveProfile({
				name: res.plant.plantName || res.plant.name || '沐芽',
				species: res.plant.species || '桌面绿萝',
				daysTogether: Number(res.plant.daysTogether || 1)
			})
		}
		if (res.careProfile && res.careProfile.values) {
			saveLocalCareRules(res.careProfile.values, res.careProfile.revision)
		}
	}
	return res
}

export async function registerAccount({ login, password, nickname }) {
	const res = await apiRequest('/api/v1/auth/register', {
		method: 'POST',
		data: { login, password, ...(nickname ? { nickname } : {}) }
	})
	saveAuthSession(res)
	await syncSessionFromServer().catch(() => {})
	return res
}

export async function loginAccount({ login, password }) {
	const res = await apiRequest('/api/v1/auth/login', {
		method: 'POST',
		data: { login, password }
	})
	saveAuthSession(res)
	await syncSessionFromServer().catch(() => {})
	return res
}

export async function loginDemoAccount() {
	const res = await apiRequest('/api/v1/auth/demo', { method: 'POST', data: {} })
	saveAuthSession(res)
	await syncSessionFromServer().catch(() => {})
	return res
}

export async function loginWechatAccount(nickname) {
	const code = await new Promise((resolve, reject) => {
		// #ifdef MP-WEIXIN
		uni.login({
			provider: 'weixin',
			success: (res) => {
				if (res && res.code) resolve(res.code)
				else reject(new Error('未获取到微信登录凭证'))
			},
			fail: (err) => reject(new Error((err && err.errMsg) || '微信登录调用失败'))
		})
		return
		// #endif
		reject(new Error('微信一键登录仅在微信小程序内可用，网页端请使用微信扫码登录'))
	})
	const res = await apiRequest('/api/v1/auth/wechat', {
		method: 'POST',
		data: { code, ...(nickname ? { nickname } : {}) }
	})
	saveAuthSession(res)
	await syncSessionFromServer().catch(() => {})
	return res
}

export async function logoutAccount() {
	try {
		if (getAuthToken()) {
			await apiRequest('/api/v1/auth/logout', { method: 'POST', data: {}, auth: true })
		}
	} catch (e) {
		// 即使后端离线也确保清理本地会话
	} finally {
		clearAuthSession()
	}
}

export async function bindChamberRemote({ method, payload, claimCode, plantName, species }) {
	const body = { method, payload }
	if (claimCode) body.claimCode = claimCode
	if (plantName) body.plantName = plantName
	if (species) body.species = species
	const res = await apiRequest('/api/v1/chambers/bind', {
		method: 'POST',
		data: body,
		auth: true
	})
	saveBoundChamber(res.chamber || null)
	if (res.chamber && res.chamber.source === 'REAL') {
		saveConnectionPrefs({ dataMode: 'real', dataModeManual: false })
	}
	if (res.plant) {
		saveProfile({
			name: res.plant.plantName || res.plant.name || '沐芽',
			species: res.plant.species || '桌面绿萝',
			daysTogether: Number(res.plant.daysTogether || 1)
		})
	}
	return res
}

export async function updateUserProfileRemote({ nickname, avatarDataUrl } = {}) {
	const data = {}
	if (typeof nickname === 'string' && nickname.trim()) {
		data.nickname = nickname.trim().slice(0, 40)
	}
	if (avatarDataUrl !== undefined) {
		data.avatarDataUrl = avatarDataUrl
	}
	const res = await apiRequest('/api/v1/auth/profile', {
		method: 'PUT',
		data,
		auth: true
	})
	if (res && res.user) {
		const cached = getCachedUser()
		uni.setStorageSync(USER_KEY, normalizeUserRecord(res.user, cached))
	}
	return res
}

export async function unbindChamberRemote(bindingRevision) {
	const res = await apiRequest('/api/v1/chambers/unbind', {
		method: 'POST',
		data: { bindingRevision: Number(bindingRevision || 1) },
		auth: true
	})
	saveBoundChamber(null)
	return res
}

export async function savePlantProfileRemote({ plantName, species }) {
	saveProfile({ name: plantName, species })
	if (!getAuthToken()) return null
	return apiRequest('/api/v1/plants/current', {
		method: 'PUT',
		data: { plantName, species },
		auth: true
	})
}

export async function saveCareProfileRemote(values, expectedRevision) {
	const cleanValues = {
		luxLowThreshold: Math.round(Number(values.luxLowThreshold)),
		soilDryThresholdPct: Math.round(Number(values.soilDryThresholdPct)),
		waterMaxSec: Math.round(Number(values.waterMaxSec)),
		waterCooldownSec: Math.round(Number(values.waterCooldownSec))
	}
	saveLocalCareRules(cleanValues, expectedRevision)
	if (!getAuthToken()) {
		return { values: cleanValues, revision: expectedRevision, localOnly: true }
	}
	try {
		const res = await apiRequest('/api/v1/care-profile', {
			method: 'PUT',
			data: { values: cleanValues, expectedRevision: Math.round(Number(expectedRevision || 1)) },
			auth: true
		})
		if (res && res.values) saveLocalCareRules(res.values, res.revision)
		return res
	} catch (err) {
		// 若遇 409 版本冲突，刷新最新 revision 后再由调用方知晓
		if (err && err.statusCode === 409 && err.payload && err.payload.current) {
			saveLocalCareRules(err.payload.current.values, err.payload.current.revision)
		}
		throw err
	}
}

export async function resetCareProfileRemote(expectedRevision, field) {
	const nextLocal = field
		? Object.assign({}, getLocalCareRules().values, { [field]: DEFAULT_CARE_RULES[field] })
		: Object.assign({}, DEFAULT_CARE_RULES)
	saveLocalCareRules(nextLocal, expectedRevision)
	if (!getAuthToken()) {
		return { values: nextLocal, revision: expectedRevision, localOnly: true }
	}
	const body = { expectedRevision: Number(expectedRevision || 1) }
	if (field) body.field = field
	const res = await apiRequest('/api/v1/care-profile/reset', {
		method: 'POST',
		data: body,
		auth: true
	})
	if (res && res.values) saveLocalCareRules(res.values, res.revision)
	return res
}

function bytesToHexUid(buffer) {
	if (!buffer) return ''
	const arr = new Uint8Array(buffer)
	return Array.from(arr)
		.map((b) => b.toString(16).padStart(2, '0').toUpperCase())
		.join(':')
}

function isSproutSyncBindNdef(text) {
	return /^sproutsync:\/\/bind\b/i.test(text) || /^SS-[A-Z0-9-]+$/i.test(text)
}

function decodeNdefPayload(messages) {
	if (!Array.isArray(messages) || !messages.length) return ''
	let firstText = ''
	for (const msg of messages) {
		const records = (msg && msg.records) || []
		for (const rec of records) {
			if (!rec || !rec.payload) continue
			const bytes = new Uint8Array(rec.payload)
			if (!bytes.length) continue
			// NDEF Text Record (RTD 'T'): byte 0 低 6 位为语言码长度
			const typeBytes = rec.type ? new Uint8Array(rec.type) : new Uint8Array(0)
			const typeChar = typeBytes.length === 1 ? String.fromCharCode(typeBytes[0]) : ''
			let start = 0
			let prefix = ''
			if (typeChar === 'T') {
				start = 1 + (bytes[0] & 0x3f)
			} else if (typeChar === 'U') {
				const uriPrefixes = ['', 'http://www.', 'https://www.', 'http://', 'https://']
				prefix = uriPrefixes[bytes[0]] || ''
				start = 1
			}
			let text = prefix
			for (let i = start; i < bytes.length; i++) {
				text += String.fromCharCode(bytes[i])
			}
			text = text.trim()
			if (isSproutSyncBindNdef(text)) return text
			if (!firstText && text) firstText = text
		}
	}
	return firstText
}

/**
 * 碰一碰读取 BearPi-HM Nano 控制板 B 板载 NFC（NT3H1101/1201）
 * 使用 SproutSync 绑定 NDEF，其他标签内容走芯片 UID。
 */
export function startBoardBNfcScan({ onReady, timeoutMs = 20000 } = {}) {
	let stopped = false
	let adapter = null
	let timer = null

	const stop = () => {
		if (stopped) return
		stopped = true
		if (timer) {
			clearTimeout(timer)
			timer = null
		}
		if (adapter && typeof adapter.stopDiscovery === 'function') {
			try { adapter.stopDiscovery() } catch (e) {}
		}
	}

	const promise = new Promise((resolve, reject) => {
		// #ifdef MP-WEIXIN
		const wxApi = typeof wx !== 'undefined' ? wx : null
		if (!wxApi || typeof wxApi.getNFCAdapter !== 'function') {
			reject(new Error('当前环境不支持微信 NFC 读卡，请改用「扫码」或「输入设备码」'))
			return
		}
		try {
			adapter = wxApi.getNFCAdapter()
		} catch (e) {
			reject(new Error('无法初始化 NFC 适配器，请改用扫码或设备码绑定'))
			return
		}
		if (!adapter) {
			reject(new Error('当前设备未检测到 NFC 硬件，请改用扫码或设备码绑定'))
			return
		}

		adapter.onDiscovered((res) => {
			if (stopped) return
			const ndefText = decodeNdefPayload(res && res.messages)
			const uid = bytesToHexUid(res && res.id)
			stop()
			if (isSproutSyncBindNdef(ndefText)) {
				resolve({ payload: ndefText, uid, sourceType: 'ndef' })
			} else if (uid) {
				resolve({ payload: uid, uid, sourceType: 'uid', ignoredNdef: ndefText || '' })
			} else {
				reject(new Error('已感应到卡片，但未读到有效设备标识'))
			}
		})

		adapter.startDiscovery({
			success: () => {
				if (stopped) return
				if (typeof onReady === 'function') onReady()
				timer = setTimeout(() => {
					stop()
					reject(new Error('未在 20 秒内感应到控制板 B，请贴近主板 NFC 标志重试'))
				}, timeoutMs)
			},
			fail: (err) => {
				stop()
				const code = err && err.errCode
				if (code === 13000) reject(new Error('当前手机不支持 NFC，请改用扫码或设备码绑定'))
				else if (code === 13001) reject(new Error('请先在手机系统设置中开启 NFC 开关'))
				else reject(new Error('当前环境（模拟器或 iOS 限制）不支持直接读 NFC，请使用扫码或设备码'))
			}
		})
		return
		// #endif

		reject(new Error('浏览器 H5 暂不支持直接读 NFC，请在安卓微信小程序中使用或改用设备码绑定'))
	})

	return { promise, stop }
}

export function showUnregisteredNfcUid(uid) {
	const modal = {
		title: '已读取板 B 芯片 UID',
		content: `UID：${uid}\n后端尚未登记此 UID，请将该 UID 填入后端 .env 的 SPROUTSYNC_REAL_CHAMBER_NFC_UID 后重启即可一碰秒绑；当前也可点「实验舱 B」先完成绑定。`,
		success: (res) => {
			if (res.confirm) uni.setClipboardData({ data: uid })
		}
	}
	uni.showModal({
		...modal,
		confirmText: '复制 UID',
		fail: () => {
			uni.showModal({ ...modal, confirmText: '复制' })
		}
	})
}

/** 扫码识别养成舱二维码 */
export function scanChamberQrCode() {
	return new Promise((resolve, reject) => {
		// #ifdef MP-WEIXIN
		uni.scanCode({
			onlyFromCamera: false,
			scanType: ['qrCode'],
			success: (res) => {
				if (res && res.result) resolve(String(res.result).trim())
				else reject(new Error('未识别到二维码内容'))
			},
			fail: (err) => {
				const msg = (err && err.errMsg) || ''
				if (/cancel/i.test(msg)) reject(new Error('已取消扫码'))
				else reject(new Error('扫码不可用，请直接输入设备码绑定'))
			}
		})
		return
		// #endif

		reject(new Error('网页端请直接输入设备码绑定'))
	})
}

/**
 * 解析网页端扫码登录二维码或微信太阳码 scene 中的票据
 * 支持：
 *   - 纯 32 位十六进制票据（微信 getwxacodeunlimit scene 原文）
 *   - sproutsync://web-login?ticket=<ticket>
 *   - t=<ticket> / ticket=<ticket> / scene=<ticket>
 */
export function parseWebLoginTicket(raw) {
	if (!raw) return ''
	const text = String(raw).trim()
	if (!text) return ''

	// 1. 尝试直接匹配 URL / query 参数中的 ticket 或 t
	const match = text.match(/(?:[?&]|^)(?:ticket|t|scene)=([A-Za-z0-9_-]{12,64})/i)
	if (match && match[1]) {
		return match[1]
	}

	// 2. 纯票据字符串（例如 32 位 hex）
	if (/^[A-Za-z0-9_-]{16,64}$/.test(text)) {
		return text
	}

	return ''
}

/** 微信小程序内调用原生相机扫描电脑网页端登录二维码 */
export function scanWebLoginQrCode() {
	return new Promise((resolve, reject) => {
		// #ifdef MP-WEIXIN
		uni.scanCode({
			onlyFromCamera: false,
			scanType: ['qrCode', 'wxCode'],
			success: (res) => {
				const raw = (res && (res.result || res.path)) || ''
				const ticket = parseWebLoginTicket(raw)
				if (ticket) {
					resolve({ ticket, raw })
				} else {
					reject(new Error('未识别到 SproutSync 网页登录二维码'))
				}
			},
			fail: (err) => {
				const msg = (err && err.errMsg) || ''
				if (/cancel/i.test(msg)) reject(new Error('已取消扫码'))
				else reject(new Error('扫码暂不可用，请稍后重试'))
			}
		})
		return
		// #endif

		reject(new Error('请在微信小程序内扫码登录网页控制台'))
	})
}

/** 桌面端：申请一次性微信/小程序扫码登录会话（返回 ticket、pollSecret、4 位确认码及可选微信太阳码） */
export async function createWebQrLogin() {
	return apiRequest('/api/v1/auth/qr/create', {
		method: 'POST',
		data: {},
		timeoutMs: 10000
	})
}

/** 桌面端：轮询扫码登录状态（PENDING | SCANNED | CONFIRMED | REJECTED | EXPIRED | CONSUMED） */
export async function pollWebQrLogin({ ticket, pollSecret }) {
	return apiRequest('/api/v1/auth/qr/poll', {
		method: 'POST',
		data: { ticket, pollSecret },
		timeoutMs: 8000
	})
}

/** 小程序端：扫码后上报已扫描，获取 4 位确认短码并让网页端即时反馈 */
export async function scanWebQr(ticket) {
	return apiRequest('/api/v1/auth/qr/scan', {
		method: 'POST',
		data: { ticket },
		auth: true
	})
}

/** 小程序端：用户核对 4 位短码后确认授权桌面端登录 */
export async function confirmWebQr(ticket) {
	return apiRequest('/api/v1/auth/qr/confirm', {
		method: 'POST',
		data: { ticket },
		auth: true
	})
}

/** 小程序端：拒绝本次桌面端登录请求 */
export async function rejectWebQr(ticket) {
	return apiRequest('/api/v1/auth/qr/reject', {
		method: 'POST',
		data: { ticket },
		auth: true
	})
}

/** 桌面端：在状态变为 CONFIRMED 后原子换取正式 Web 会话 token（单次有效） */
export async function exchangeWebQr({ ticket, pollSecret }) {
	const res = await apiRequest('/api/v1/auth/qr/exchange', {
		method: 'POST',
		data: { ticket, pollSecret }
	})
	saveAuthSession(res)
	await syncSessionFromServer().catch(() => {})
	return res
}

/** 桌面控制台：拉取用户权限状态（READY / BINDING_REQUIRED）、绑定舱体、三板实时监测、告警中心与规则 */
export async function fetchConsoleOverview() {
	return apiRequest('/api/v1/console/overview', {
		method: 'GET',
		auth: true,
		timeoutMs: 10000
	})
}

/** 桌面控制台：拉取历史聚合审计数据（7d / 30d）与事件日志 */
export async function fetchConsoleHistory({ days = 7, limit = 30 } = {}) {
	const qs = `?days=${encodeURIComponent(String(days))}&limit=${encodeURIComponent(String(limit))}`
	return apiRequest(`/api/v1/console/history${qs}`, {
		method: 'GET',
		auth: true,
		timeoutMs: 10000
	})
}

export function issueWaterCommand(data) {
	return apiRequest('/api/v1/commands/water', { method: 'POST', data, auth: true })
}

export function issueLightCommand(data) {
	return apiRequest('/api/v1/commands/light', { method: 'POST', data, auth: true })
}

export function issueStopCommand(data) {
	return apiRequest('/api/v1/commands/stop', { method: 'POST', data, auth: true })
}

export function fetchCommandById(requestId) {
	return apiRequest(`/api/v1/commands/${encodeURIComponent(requestId)}`, { auth: true })
}

export function fetchRecentCommands({ limit = 20 } = {}) {
	return apiRequest(`/api/v1/commands?limit=${encodeURIComponent(limit)}`, { auth: true })
}

export function fetchDeviceSessions() {
	return apiRequest('/api/v1/devices/sessions', { auth: true })
}

export function confirmOnlineDeviceSessions(data = {}) {
	return apiRequest('/api/v1/devices/sessions/confirm-online', { method: 'POST', data, auth: true })
}

const COMMAND_REASONS = {
	REJECTED_COOLDOWN: '水泵正在冷却保护中（至少间隔 1 分钟）',
	REJECTED_BUSY: '水泵正在运行中，泵灯互斥暂不可操作',
	REJECTED_PUMP_BUSY: '水泵正在运行中，泵灯互斥暂不可操作',
	REJECTED_POT_TIPPED: '花盆已倾倒，水泵和补光已锁定',
	REJECTED_POT_UNCONFIRMED: '等待 C 板确认花盆直立，暂时禁止浇水',
	REJECTED_MAINT_OPEN: '舱盖打开维护中，水泵和补光已锁定',
	REJECTED_STOP_LATCHED: '当前处于紧急停机锁定，请先解除急停',
	ABORTED_SAFETY: '触发保护，已中止本次操作',
	REJECTED_REQUIRE_COVER: '守护规则要求确认舱盖已闭合',
	REJECTED_FAULT: '控制板 B 处于故障保护中',
	REJECTED_EXPIRED: '指令已过期，请重新发起',
	REJECTED_DUPLICATE: '控制板 B 已处理过这条指令',
	REJECTED_RETAINED: '控制板 B 拒绝执行保留消息',
	REJECTED_INVALID_COMMAND: '控制板 B 无法识别这条指令',
	REJECTED_INVALID_CONFIG: '控制板 B 未接受本次守护配置',
	MQTT_NOT_CONNECTED: '后端尚未连接 MQTT，暂无法下发指令',
	MQTT_PUBLISH_FAILED: '后端未能通过 MQTT 下发指令'
}

export function formatCommandReason(reasonCode) {
	if (!reasonCode || reasonCode === 'OK') return ''
	return Object.prototype.hasOwnProperty.call(COMMAND_REASONS, reasonCode)
		? COMMAND_REASONS[reasonCode]
		: reasonCode
}
