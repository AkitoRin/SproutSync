import {createTtlCache} from './upstream.mjs';

const DEFAULT_CITY = '重庆';
const CITY_COORDINATES = new Map([
  ['重庆', [106.5516, 29.563]],
  ['杭州', [120.1551, 30.2741]],
  ['北京', [116.4074, 39.9042]],
  ['上海', [121.4737, 31.2304]],
  ['深圳', [114.0579, 22.5431]]
]);
// 重庆全部 38 个区县精确坐标，无需依赖 GeoAPI 即可直查区县级和风实况站
const CHONGQING_DISTRICTS = new Map([
  ['万州', [108.4087, 30.8078]], ['涪陵', [107.3901, 29.7029]], ['渝中', [106.569, 29.5528]],
  ['大渡口', [106.4823, 29.4845]], ['江北', [106.5743, 29.6066]], ['沙坪坝', [106.4575, 29.5411]],
  ['九龙坡', [106.5111, 29.502]], ['南岸', [106.6445, 29.5008]], ['北碚', [106.4379, 29.8254]],
  ['綦江', [106.6514, 29.0281]], ['大足', [105.7217, 29.707]], ['渝北', [106.6312, 29.7181]],
  ['巴南', [106.5403, 29.4024]], ['黔江', [108.7709, 29.5332]], ['长寿', [107.081, 29.858]],
  ['江津', [106.2591, 29.2901]], ['合川', [106.2761, 29.9721]], ['永川', [105.927, 29.3563]],
  ['南川', [107.0993, 29.1579]], ['璧山', [106.2273, 29.592]], ['铜梁', [106.0564, 29.8448]],
  ['潼南', [105.8405, 30.191]], ['荣昌', [105.5946, 29.405]], ['开州', [108.3931, 31.1607]],
  ['梁平', [107.7999, 30.6754]], ['武隆', [107.7601, 29.3255]], ['城口', [108.6642, 31.9476]],
  ['丰都', [107.7309, 29.8635]], ['垫江', [107.3544, 30.33]], ['忠县', [108.039, 30.2996]],
  ['云阳', [108.6973, 30.9306]], ['奉节', [109.4648, 31.0183]], ['巫山', [109.8791, 31.0748]],
  ['巫溪', [109.6313, 31.3976]], ['石柱', [108.1139, 30.0005]], ['秀山', [109.0071, 28.4479]],
  ['酉阳', [108.7677, 28.8412]], ['彭水', [108.1659, 29.2952]]
]);
const WEATHER_CACHE_MS = 15 * 60_000;
// 实测未缓存 GeoAPI + 实况两步串行约 4.2–6 秒，放宽至 7.5 秒（命中 15 分钟缓存后毫秒返回）。
const WEATHER_TIMEOUT_MS = 7_500;
const WEATHER_LABELS = {sunny: '晴', cloudy: '多云', rainy: '雨雪', night: '晴夜'};

function normalizeWeatherLabel(rawText, type) {
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  if (!text) return WEATHER_LABELS[type];
  if (/[\u4e00-\u9fff]/.test(text)) return text;
  const lower = text.toLowerCase();
  if (/thunder|storm/.test(lower)) return '雷阵雨';
  if (/heavy\s*rain/.test(lower)) return '大雨';
  if (/moderate\s*rain/.test(lower)) return '中雨';
  if (/light\s*rain|drizzle/.test(lower)) return '小雨';
  if (/rain|shower/.test(lower)) return '雨';
  if (/snow|sleet/.test(lower)) return '雪';
  if (/fog|mist|haze/.test(lower)) return '雾';
  if (/overcast/.test(lower)) return '阴';
  if (/cloud/.test(lower)) return '多云';
  if (/sunny|clear/.test(lower)) return '晴';
  return WEATHER_LABELS[type];
}

function formatResolvedPlace(match) {
  if (!match || typeof match !== 'object') return null;
  const area = typeof match.name === 'string' ? match.name.trim() : '';
  const city2 = typeof match.adm2 === 'string' ? match.adm2.trim().replace(/市$/, '') : '';
  const prov1 = typeof match.adm1 === 'string' ? match.adm1.trim().replace(/市$/, '') : '';
  if (city2 && area && city2 !== area) return `${city2}·${area}`;
  if (prov1 && area && prov1 !== area) return `${prov1}·${area}`;
  return area || city2 || prov1 || null;
}

function resolvePresetCoordinate(name) {
  const cleaned = name.replace(/[\s·•\/\\-]+/g, '');
  const direct = CITY_COORDINATES.get(cleaned.replace(/市$/, ''));
  if (direct) return direct;
  const districtKey = cleaned.replace(/^重庆市?/, '').replace(/(?:自治)?[区县市]$/, '');
  if (CHONGQING_DISTRICTS.has(districtKey)) return CHONGQING_DISTRICTS.get(districtKey);
  // 兼容「忠县」保留县字的写法
  const rawDistrict = cleaned.replace(/^重庆市?/, '');
  return CHONGQING_DISTRICTS.get(rawDistrict) ?? null;
}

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

/** 天气与城市解析缓存按实际查询位置保存；支持经纬度并行反查真实区县名。 */
export function createWeatherService({config, clock, timeoutSignal, upstream}) {
  const cacheWeather = createTtlCache(WEATHER_CACHE_MS, clock);
  const cacheCity = createTtlCache(WEATHER_CACHE_MS, clock);
  const cacheReverseCity = createTtlCache(WEATHER_CACHE_MS, clock);

  async function qweather(path, params, signal) {
    const url = new URL(`https://${config.qweatherHost}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('和风天气 Host 配置不正确');
    }
    url.pathname = path;
    url.search = new URLSearchParams({lang: 'zh', ...params, key: config.qweatherKey});
    const body = await upstream(url, {signal});
    if (String(body?.code) !== '200') throw new Error('和风天气响应失败');
    return body;
  }

  return async ({lat, lon, city, resolveCity} = {}) => {
    const coordinates = coordinateKey(lon, lat);
    const name = city?.trim() || (coordinates ? '当前位置' : DEFAULT_CITY);
    const fallback = () => ({
      type: 'cloudy', label: '示例天气', temp: 22, humidity: 54, city: name,
      source: 'FALLBACK', updatedAt: new Date(clock()).toISOString()
    });
    if (!config.qweatherKey) return fallback();

    try {
      const signal = timeoutSignal(WEATHER_TIMEOUT_MS);
      const preset = resolvePresetCoordinate(name);
      const location = coordinates ?? (preset && coordinateKey(...preset)) ?? await cacheCity(name, async () => {
        const parts = name.split(/[·•/\s-]+/).map(s => s.trim()).filter(Boolean);
        const geoParams = parts.length >= 2
          ? {location: parts[parts.length - 1], adm: parts[0], number: '1'}
          : {location: name, number: '1'};
        const body = await qweather('/geo/v2/city/lookup', geoParams, signal);
        const match = body.location?.[0];
        const key = coordinateKey(validNumber(match?.lon), validNumber(match?.lat));
        if (!key) throw new Error('和风天气未找到城市坐标');
        return key;
      });
      const weatherPromise = cacheWeather(location, async () => {
        const body = await qweather('/v7/weather/now', {location}, signal);
        const temp = validNumber(body.now?.temp);
        const humidity = validNumber(body.now?.humidity);
        if (temp === null || humidity === null || humidity < 0 || humidity > 100) {
          throw new Error('和风天气实况读数无效');
        }
        const rawLabel = typeof body.now.text === 'string' ? body.now.text.trim() : '';
        const type = weatherType(body.now.icon, rawLabel);
        const label = normalizeWeatherLabel(rawLabel, type);
        const observedAt = Date.parse(body.now.obsTime);
        const updateTime = Date.parse(body.updateTime);
        const timestamp = Number.isFinite(observedAt) ? observedAt : updateTime;
        return {
          type, label, temp, humidity,
          source: 'QWEATHER', updatedAt: new Date(Number.isFinite(timestamp) ? timestamp : clock()).toISOString()
        };
      });
      const reverseCityPromise = (coordinates && resolveCity === '1')
        ? cacheReverseCity(coordinates, async () => {
            const body = await qweather('/geo/v2/city/lookup', {location: coordinates, number: '1'}, signal);
            return formatResolvedPlace(body.location?.[0]);
          }).catch(() => null)
        : Promise.resolve(null);
      const [weather, resolvedName] = await Promise.all([weatherPromise, reverseCityPromise]);
      return {...weather, city: resolvedName || name};
    } catch {
      return fallback();
    }
  };
}
