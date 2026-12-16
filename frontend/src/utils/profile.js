/**
 * 植物档案、账号状态与连接偏好存储
 * 纯本地持久化，不伪造未部署的云端登录接口。
 */
const PROFILE_KEY = 'sproutsync_plant_profile'
const ACCOUNT_KEY = 'sproutsync_account_preview'
const CONNECTION_KEY = 'sproutsync_connection_prefs'

export const DEFAULT_PROFILE = {
	name: '沐芽',
	species: '桌面绿萝',
	birthday: '2026-11-28',
	daysTogether: 12
}

export const SPECIES_PRESETS = [
	'桌面绿萝',
	'白掌',
	'多肉植物',
	'文竹',
	'虎皮兰',
	'豆瓣绿',
	'迷迭香',
	'薄荷'
]

export const BACKEND_PRESETS = [
	{ key: 'hotspot', label: '热点真机', url: 'http://192.168.137.1:3000' },
	{ key: 'cloud', label: '云服务器', url: 'http://121.196.100.183' },
	{ key: 'local', label: '本机模拟器', url: 'http://127.0.0.1:3000' }
]

export function getProfile() {
	const saved = uni.getStorageSync(PROFILE_KEY)
	if (saved && typeof saved === 'object') {
		return Object.assign({}, DEFAULT_PROFILE, saved)
	}
	return Object.assign({}, DEFAULT_PROFILE)
}

export function saveProfile(patch) {
	const next = Object.assign({}, getProfile(), patch || {})
	if (!next.name || !String(next.name).trim()) {
		next.name = DEFAULT_PROFILE.name
	} else {
		next.name = String(next.name).trim().slice(0, 8)
	}
	uni.setStorageSync(PROFILE_KEY, next)
	return next
}

export function getAccount() {
	const saved = uni.getStorageSync(ACCOUNT_KEY)
	if (saved && typeof saved === 'object') {
		return saved
	}
	return {
		signedIn: false,
		nickname: '微信园艺师',
		bio: '登录后可同步养护档案与设备绑定'
	}
}

export function saveAccount(next) {
	uni.setStorageSync(ACCOUNT_KEY, next)
	return next
}

export function getConnectionPrefs() {
	const saved = uni.getStorageSync(CONNECTION_KEY)
	const defaults = {
		dataMode: 'real',
		dataModeManual: false,
		baseUrl: 'http://127.0.0.1:3000',
		autoRefresh: true
	}
	if (!saved || typeof saved !== 'object') return defaults

	const prefs = Object.assign({}, defaults, saved)
	prefs.dataModeManual = prefs.dataModeManual === true
	prefs.dataMode = prefs.dataMode === 'demo' && prefs.dataModeManual ? 'demo' : 'real'
	if (saved.dataMode === 'demo' && prefs.dataMode === 'real') {
		uni.setStorageSync(CONNECTION_KEY, prefs)
	}
	return prefs
}

export function saveConnectionPrefs(patch) {
	const next = Object.assign({}, getConnectionPrefs(), patch || {})
	if (next.baseUrl) {
		next.baseUrl = String(next.baseUrl).trim().replace(/\/+$/, '')
	}
	uni.setStorageSync(CONNECTION_KEY, next)
	return next
}

/** 适配微信右上角胶囊与状态栏高度，供自定义沉浸式顶栏使用 */
export function getNavMetrics() {
	let statusBarHeight = 20
	let navHeight = 44
	let rightSafePx = 16
	try {
		const win = typeof uni.getWindowInfo === 'function'
			? uni.getWindowInfo()
			: uni.getSystemInfoSync()
		if (win && typeof win.statusBarHeight === 'number') {
			statusBarHeight = win.statusBarHeight
		}
		// #ifdef MP-WEIXIN
		if (typeof uni.getMenuButtonBoundingClientRect === 'function') {
			const menu = uni.getMenuButtonBoundingClientRect()
			if (menu && menu.height) {
				navHeight = (menu.top - statusBarHeight) * 2 + menu.height
				rightSafePx = (win.windowWidth - menu.left) + 10
			}
		}
		// #endif
	} catch (e) {
		// 使用安全默认值
	}
	return {
		statusBarHeight,
		navHeight: Math.max(navHeight, 44),
		rightSafePx
	}
}
