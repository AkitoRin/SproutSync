/**
 * 本机操作者入口：对照串口列出/确认启动会话，不连接 MQTT、不发送执行命令。
 * 私有 .env 仅用于选择当前数据库路径；结果输出不包含账号和密码。
 */
import {existsSync} from 'node:fs';
import {loadConfig} from '../src/config.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';
import {runSessionCommand} from '../src/session-command.mjs';

let storage;
try {
  const config = loadConfig();
  if (config.dbPath === ':memory:' || !existsSync(config.dbPath)) {
    throw new Error('找不到现有持久数据库；先启动后端接收设备消息，不新建空数据库确认会话');
  }
  storage = new SqliteStorage(config.dbPath);
  const result = runSessionCommand(process.argv.slice(2), storage);
  console.log(JSON.stringify(result, null, 2));
  if (process.argv[2] === 'confirm' && !result.confirmed) process.exitCode = 2;
} catch (error) {
  console.error('会话操作未完成：' + error.message);
  process.exitCode = 2;
} finally { storage?.close(); }
