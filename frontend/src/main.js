import App from './App'
import { createSSRApp } from 'vue'

// #ifdef H5
function registerCleanWebRoutes() {
	if (typeof window === 'undefined' || !Array.isArray(window.__uniRoutes)) return
	const routes = window.__uniRoutes
	const loginRoute = routes.find((r) => r.path === '/pages/login/login')
	if (loginRoute && !loginRoute.alias) {
		loginRoute.alias = '/login'
	}
	const consoleRoute = routes.find((r) => r.path === '/pages/console/console')
	if (consoleRoute) {
		if (!consoleRoute.alias) {
			consoleRoute.alias = '/console'
		}
		const cleanPaths = [
			'/bind',
			'/console/overview',
			'/console/devices',
			'/console/records',
			'/console/rules',
			'/console/settings'
		]
		cleanPaths.forEach((cleanPath) => {
			if (!routes.some((r) => r.path === cleanPath || r.alias === cleanPath)) {
				const copy = Object.assign({}, consoleRoute, {
					path: cleanPath,
					meta: Object.assign({}, consoleRoute.meta)
				})
				delete copy.alias
				routes.push(copy)
			}
		})
	}
}
registerCleanWebRoutes()
// #endif

export function createApp() {
	const app = createSSRApp(App)
	return { app }
}
