/**
 * 天气接口层（预留接入点）
 * 当前返回本地 mock，默认「晴」。接真实天气时只改 fetchWeather 内部即可。
 *
 * 支持的类型：sunny / cloudy / rainy / night
 * 返回值：{ type, label, temp }
 *
 * 接入真实 API 示例（需在小程序后台配置 request 合法域名）：
 *   uni.request({
 *     url: 'https://your-weather-api.com/now',
 *     data: { lat, lon },
 *     success: (res) => mapToType(res.data)
 *   })
 * 注意：Demo 阶段不发任何网络请求，保持纯前端。
 */

const MOCK_WEATHER = { type: 'sunny', label: '晴', temp: 22 }

/**
 * 获取当前天气（Promise 化，便于日后换真实请求）
 * @returns {Promise<{type:string,label:string,temp:number}>}
 */
export function fetchWeather() {
	return new Promise((resolve) => {
		// TODO: 接入真实天气 API 时替换此处
		resolve(Object.assign({}, MOCK_WEATHER))
	})
}

/** 调试用：手动指定天气 */
export function setMockWeather(type) {
	const labels = { sunny: '晴', cloudy: '多云', rainy: '雨', night: '夜' }
	MOCK_WEATHER.type = type
	MOCK_WEATHER.label = labels[type] || '晴'
	return Object.assign({}, MOCK_WEATHER)
}
