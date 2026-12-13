/**
 * 天气接口层：优先通过后端和风天气代理获取实况，不可用时优雅降级本地示例
 */
import { fetchWeatherService } from '@/api/services.js'

const MOCK_WEATHER = { type: 'sunny', label: '晴', temp: 22, humidity: 54, city: '重庆', isLive: false }

export function fetchWeather(locOverride) {
	return fetchWeatherService(locOverride).catch(() => Object.assign({}, MOCK_WEATHER))
}

export function setMockWeather(type) {
	const labels = { sunny: '晴', cloudy: '多云', rainy: '小雨', night: '晴夜' }
	MOCK_WEATHER.type = type
	MOCK_WEATHER.label = labels[type] || '晴'
	return Object.assign({}, MOCK_WEATHER)
}
