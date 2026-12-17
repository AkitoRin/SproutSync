import {once} from 'node:events';

export function chatFrame(payload) {
  // Escape UTF-16 units separately, including both halves of an astral character.
  const ascii = JSON.stringify(payload).replace(/[^\x20-\x7e]/g, c =>
    '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0'));
  return `event: chat\ndata: ${ascii}\n\n`;
}

export function createChatStream(app, pingMs = 10_000) {
  const active = new Set();
  app.addHook('preClose', async () => {
    for (const controller of active) controller.abort();
  });

  return async function send(reply, run) {
    const controller = new AbortController();
    const {signal} = controller;
    const raw = reply.raw;
    let seq = 0;
    const disconnect = () => controller.abort();
    raw.once('close', disconnect);
    raw.once('error', disconnect);
    active.add(controller);
    const headers = {...reply.getHeaders(),
      'content-type':'text/event-stream; charset=utf-8',
      'cache-control':'no-store, no-transform',
      'x-accel-buffering':'no'
    };
    delete headers['content-length'];
    reply.hijack();
    let heartbeat;
    const write = async chunk => {
      signal.throwIfAborted();
      if (!raw.write(chunk)) {
        await once(raw, 'drain', {signal:AbortSignal.any([signal, AbortSignal.timeout(10_000)])});
      }
    };
    const emit = data => write(chatFrame({seq:++seq, ...data}));
    try {
      raw.writeHead(200, headers);
      raw.flushHeaders?.();
      if (raw.destroyed) disconnect();
      heartbeat = setInterval(() => {
        if (!raw.writableNeedDrain && !signal.aborted && !raw.writableEnded) {
          try { raw.write(': ping\n\n'); } catch { disconnect(); }
        }
      }, pingMs);
      heartbeat.unref();
      await run(emit, signal);
    } catch {
      if (!signal.aborted && !raw.destroyed && !raw.writableNeedDrain) {
        await emit({phase:'error', code:'STREAM_INTERRUPTED',
          message:'回答已中断，请重新提问。', retryable:true}).catch(disconnect);
      }
    } finally {
      clearInterval(heartbeat);
      active.delete(controller);
      if (!raw.destroyed && !raw.writableEnded) raw.end();
      raw.off('close', disconnect);
      raw.off('error', disconnect);
    }
    return reply;
  };
}
