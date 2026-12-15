/**
 * 天气接口层：通过后端代理获取实况，失败时读取上次实况或显示待更新。
 */
import { fetchWeatherService, getWeatherFallback } from '@/api/services.js'

export function fetchWeather(locOverride) {
	return fetchWeatherService(locOverride).catch(() => getWeatherFallback(locOverride))
}

export function setMockWeather(type) {
	const labels = { sunny: '晴', cloudy: '多云', rainy: '小雨', night: '晴夜' }
	uni.setStorageSync('sproutsync_weather', type)
	return { type, label: labels[type] || '晴', temp: '--', humidity: null, city: '重庆', isLive: false }
}
