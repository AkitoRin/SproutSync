import {createTtlCache} from './upstream.mjs';

const DEFAULT_CITY = '重庆';
const CITY_COORDINATES = new Map([
  ['重庆', [106.5516, 29.563]],
  ['杭州', [120.1551, 30.2741]],
  ['北京', [116.4074, 39.9042]],
  ['上海', [121.4737, 31.2304]],
  ['深圳', [114.0579, 22.5431]]
]);
const WEATHER_CACHE_MS = 15 * 60_000;
// GeoAPI 和实况共享时限，为前端建议请求中的 10 秒模型调用留出时间。
const WEATHER_TIMEOUT_MS = 1_800;
const WEATHER_LABELS = {sunny: '晴', cloudy: '多云', rainy: '雨雪', night: '晴夜'};

function validNumber(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function coordinateKey(lon, lat) {
  if (lon === null || lat === null || !Number.isFinite(lon) || !Number.isFinite(lat) ||
      Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
  return `${lon.toFixed(2)},${lat.toFixed(2)}`;
}

function weatherType(icon, text) {
  const code = validNumber(icon);
  if ((code >= 300 && code < 500) || /雨|雪|雷|冰雹|rain|snow|thunder|hail/i.test(text)) return 'rainy';
  if ((code >= 150 && code <= 153) || /晴夜|夜间|night/i.test(text)) return 'night';
  if (code === 100 || /^(晴|sunny|clear)$/i.test(text)) return 'sunny';
  return 'cloudy';
}

/** 天气与城市解析缓存按实际查询位置保存，显示名由每次请求提供。 */
export function createWeatherService({config, clock, timeoutSignal, upstream}) {
  const cacheWeather = createTtlCache(WEATHER_CACHE_MS, clock);
  const cacheCity = createTtlCache(WEATHER_CACHE_MS, clock);

  async function qweather(path, params, signal) {
    const url = new URL(`https://${config.qweatherHost}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('和风天气 Host 配置不正确');
    }
    url.pathname = path;
    url.search = new URLSearchParams({...params, key: config.qweatherKey});
    const body = await upstream(url, {signal});
    if (String(body?.code) !== '200') throw new Error('和风天气响应失败');
    return body;
  }

  return async ({lat, lon, city} = {}) => {
    const coordinates = coordinateKey(lon, lat);
    const name = city?.trim() || (coordinates ? '当前位置' : DEFAULT_CITY);
    const fallback = () => ({
      type: 'cloudy', label: '示例天气', temp: 22, humidity: 54, city: name,
      source: 'FALLBACK', updatedAt: new Date(clock()).toISOString()
    });
    if (!config.qweatherKey) return fallback();

    try {
      const signal = timeoutSignal(WEATHER_TIMEOUT_MS);
      const preset = CITY_COORDINATES.get(name.replace(/市$/, ''));
      const location = coordinates ?? (preset && coordinateKey(...preset)) ?? await cacheCity(name, async () => {
        const body = await qweather('/geo/v2/city/lookup', {location: name, number: '1'}, signal);
        const match = body.location?.[0];
        const key = coordinateKey(validNumber(match?.lon), validNumber(match?.lat));
        if (!key) throw new Error('和风天气未找到城市坐标');
        return key;
      });
      const weather = await cacheWeather(location, async () => {
        const body = await qweather('/v7/weather/now', {location}, signal);
        const temp = validNumber(body.now?.temp);
        const humidity = validNumber(body.now?.humidity);
        if (temp === null || humidity === null || humidity < 0 || humidity > 100) {
          throw new Error('和风天气实况读数无效');
        }
        const label = typeof body.now.text === 'string' ? body.now.text.trim() : '';
        const type = weatherType(body.now.icon, label);
        const observedAt = Date.parse(body.now.obsTime);
        const updateTime = Date.parse(body.updateTime);
        const timestamp = Number.isFinite(observedAt) ? observedAt : updateTime;
        return {
          type, label: label || WEATHER_LABELS[type], temp, humidity,
          source: 'QWEATHER', updatedAt: new Date(Number.isFinite(timestamp) ? timestamp : clock()).toISOString()
        };
      });
      return {...weather, city: name};
    } catch {
      return fallback();
    }
  };
}
