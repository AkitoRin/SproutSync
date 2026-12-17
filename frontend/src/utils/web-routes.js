/**
 * H5 桌面网站干净路由与登录重定向工具
 *
 * 站点完整 URL 体系（History 模式）：
 *   /                   公开产品艺术展示主页（右上角「控制台」「登录 / 注册」）
 *   /login              登录页（自动展开「微信登录」浮动窗口，支持 ?redirect=... 回跳）
 *   /bind               已登录但未绑定控制板 B 的专属绑定引导页（未登录访问重定向至 /login?redirect=/bind）
 *   /console            控制台总览（同 /console/overview，未登录重定向至 /login）
 *   /console/overview   控制台 · 运行总览
 *   /console/devices    控制台 · 三板硬件监测
 *   /console/records    控制台 · 审计与养护记录
 *   /console/rules      控制台 · 舱体与守护规则
 *   /console/settings   控制台 · 账户与系统设置
 */

export const CONSOLE_TABS = ['overview', 'devices', 'records', 'rules', 'settings']

export function getWebPathname() {
	// #ifdef H5
	if (typeof window !== 'undefined' && window.location) {
		return window.location.pathname || '/'
	}
	// #endif
	return '/'
}

export function getWebSearchParams() {
	// #ifdef H5
	if (typeof window !== 'undefined' && window.location) {
		return new URLSearchParams(window.location.search || '')
	}
	// #endif
	return new URLSearchParams()
}

export function resolveTabFromPath(pathname) {
	const p = String(pathname || '').replace(/\/+$/, '')
	const m = p.match(/^\/console\/([a-z]+)$/)
	if (m && CONSOLE_TABS.includes(m[1])) return m[1]
	return 'overview'
}

export function sanitizeRedirectTarget(raw) {
	if (!raw || typeof raw !== 'string') return '/console/overview'
	const trimmed = raw.trim()
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/login')) {
		return '/console/overview'
	}
	return trimmed
}

export function navigateWeb(targetUrl, { replace = false } = {}) {
	// #ifdef H5
	if (typeof window === 'undefined') return
	const app = typeof getApp === 'function' ? getApp() : null
	const router = (app && (app.$router || (app.$vm && app.$vm.$router))) || null
	if (router) {
		if (replace) router.replace(targetUrl).catch(() => {})
		else router.push(targetUrl).catch(() => {})
		return
	}
	if (replace) uni.redirectTo({ url: targetUrl })
	else uni.navigateTo({ url: targetUrl })
	// #endif
}

/** 在同一页面组件内部无刷新同步浏览器地址栏（例如侧边栏切 Tab 或打开/关闭登录浮窗） */
export function syncBrowserUrl(targetUrl, { replace = false } = {}) {
	// #ifdef H5
	if (typeof window === 'undefined' || !window.history) return
	const current = window.location.pathname + window.location.search
	if (current === targetUrl) return
	if (replace) window.history.replaceState({}, '', targetUrl)
	else window.history.pushState({}, '', targetUrl)
	// #endif
}
