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

// Network chunks are neither UTF-8 boundaries nor SSE boundaries. Limit the unfinished
// frame and the entire response, including comments and provider-specific metadata.
async function* events(reader, signal) {
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let buffer = '';
  let bytes = 0;
  let fields = [];
  let size = 0;
  for (;;) {
    signal?.throwIfAborted();
    const {value, done} = await reader.read();
    signal?.throwIfAborted();
    bytes += value?.byteLength ?? 0;
    if (bytes > 2_097_152) throw new Error('上游流超过大小限制');
    buffer += decoder.decode(value, {stream:!done});
    // A CR at the end may be the first byte of CRLF.
    const rest = !done && buffer.endsWith('\r') ? '\r' : '';
    const lines = (rest ? buffer.slice(0,-1) : buffer).split(/\r\n|\r|\n/);
    buffer = lines.pop() + rest;
    for (const line of lines) {
      size += line.length;
      if (size > 65_536) throw new Error('上游事件过长');
      if (line === '') {
        if (fields.length) yield fields.join('\n');
        fields = [];
        size = 0;
      } else if (line.startsWith('data:')) {
        fields.push(line.slice(5).replace(/^ /, ''));
      }
    }
    if (buffer.length > 65_536) throw new Error('上游事件过长');
    if (done) return;
  }
}

export async function* readUpstreamStream(fetchImpl, url, options) {
  const {signal} = options;
  const response = await fetchImpl(url, {...options, redirect:'error'});
  if (!response.ok || !response.body?.getReader) {
    await response.body?.cancel?.();
    throw new Error('上游流不可用');
  }
  const reader = response.body.getReader();
  const cancel = () => { reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, {once:true});
  try {
    for await (const data of events(reader, signal)) {
      if (data.trim() === '[DONE]') {
        yield {finishReason:'stop'};
        return;
      }
      const frame = JSON.parse(data);
      if (frame.error) throw new Error('上游流中断');
      const choice = frame.choices?.[0];
      const content = choice?.delta?.content;
      if (typeof content === 'string' && content.length) yield {text:content};
      if (choice?.finish_reason != null) {
        if (!['stop','length'].includes(choice.finish_reason)) throw new Error('上游未完成回答');
        yield {finishReason:choice.finish_reason};
        return;
      }
    }
    throw new Error('上游流提前结束');
  } finally {
    signal?.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}
