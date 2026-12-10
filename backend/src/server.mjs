/**
 * 定位：服务端进程入口。
 * 职责:
 *    读取环境变量配置，组装 Fastify 应用并监听 HTTP 端口。
 *    注册 SIGINT/SIGTERM 优雅退出，确保 MQTT 连接与 SQLite 释放后再结束进程。
 * 边界：本文件只负责"启动与关闭"，业务逻辑不写在这里。
 */
import {createApp} from './app.mjs';
import {loadConfig} from './config.mjs';

const config = loadConfig();
const app = await createApp({config});

// 注册正常退出处理：等待 MQTT 关闭和 SQLite 释放，保证重启后使用同一数据库。
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => { await app.close(); });
}
try {
  await app.listen({host: config.host, port: config.port});
  console.log(`[SproutSync][SERVER] HTTP listening on ${config.host}:${config.port}`);
} catch (error) {
  console.error(`[SproutSync][SERVER] HTTP 启动失败：${error.code ?? 'unknown'}`);
  await app.close();
  process.exitCode = 1;
}
