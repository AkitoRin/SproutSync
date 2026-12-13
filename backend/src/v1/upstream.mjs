/** 缓存成功结果，同键并发共享一次上游调用。失败由调用方降级，下次可重试。 */
export function createTtlCache(ttlMs, clock, capacity = 256) {
  const entries = new Map();
  const pending = new Map();

  return async (key, load) => {
    const cached = entries.get(key);
    if (cached && cached.expiresAt > clock()) return cached.value;
    entries.delete(key);
    if (pending.has(key)) return pending.get(key);

    const request = Promise.resolve().then(load).then(value => {
      if (entries.size >= capacity) entries.delete(entries.keys().next().value);
      entries.set(key, {value, expiresAt: clock() + ttlMs});
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
}

export async function readUpstreamJson(fetchImpl, url, options) {
  // 禁止跟随重定向，避免将凭据发往配置之外的地址。
  const response = await fetchImpl(url, {...options, redirect: 'error'});
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('上游 HTTP 请求失败');
  }
  return response.json();
}
