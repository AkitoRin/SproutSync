/**
 * 被动验收 B 真实入库，不发布任何消息、不修改 Broker、不触发执行器。
 * 仅在收到本次运行后新到达的非 retained REAL/B telemetry 时通过；
 * 关闭服务后重新打开 SQLite，再从第二次 HTTP 服务查询同一条记录。
 */
import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createApp} from '../src/app.mjs';
import {loadConfig, PROJECT_ROOT} from '../src/config.mjs';

/** 在独立 Node 进程中重开数据库并通过实际 HTTP 查询，排除原进程内存缓存。 */
async function queryAfterProcessRestart(config, identity) {
  const source = `
    import {createApp} from ${JSON.stringify(new URL('../src/app.mjs', import.meta.url).href)};
    import {loadConfig} from ${JSON.stringify(new URL('../src/config.mjs', import.meta.url).href)};
    const app = await createApp({
      config: loadConfig({SPROUTSYNC_DB_PATH: ${JSON.stringify(config.dbPath)}}), startMqtt: false
    });
    try {
      const baseUrl = await app.listen({host: '127.0.0.1', port: 0});
      const response = await fetch(baseUrl + '/devices/B/telemetry');
      const rows = await response.json();
      const row = rows.find(row => row.bootId === ${JSON.stringify(identity.bootId)} && row.seq === ${identity.seq});
      console.log(JSON.stringify({processPid: process.pid, httpStatus: response.status, row}));
    } finally { await app.close(); }
  `;
  return new Promise((resolve, reject) => {
    const childEnvironment = {...process.env};
    for (const key of Object.keys(childEnvironment)) {
      if (key.startsWith('SPROUTSYNC_MQTT_')) delete childEnvironment[key];
    }
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], {
      windowsHide: true, env: childEnvironment, stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.resume();
    const timeout = setTimeout(() => child.kill(), 15000);
    child.once('error', reject);
    child.once('close', code => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error('独立 Node 进程重开验证失败'));
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error('独立进程未返回有效查询结果')); }
    });
  });
}

const config = loadConfig();
if (!config.mqttUsername || !config.mqttPassword) {
  console.error('请先在 backend/.env 填写本机 SERVER 账号密码。');
  process.exitCode = 2;
} else {
  const startedAt = new Date().toISOString();
  const reportDir = resolve(PROJECT_ROOT, '__AGENT/scratch/real-ingress-' + startedAt.replace(/[:.]/g, '-'));
  mkdirSync(reportDir, {recursive: true});
  let app;
  let matched;
  let subscriptionsReady = false;
  try {
    app = await createApp({config});
    await app.listen({host: config.host, port: config.port});
    const baseUrl = `http://127.0.0.1:${config.port}`;
    console.log(`等待 B 实时遥测：${baseUrl}/devices/B/telemetry（最多 180 秒）`);
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
      const health = await (await fetch(baseUrl + '/health')).json();
      subscriptionsReady = health.subscriptionsReady;
      const response = await fetch(baseUrl + '/devices/B/telemetry');
      if (!response.ok) throw new Error('HTTP telemetry query failed');
      const rows = await response.json();
      matched = rows.find(row => row.source === 'REAL' && row.nodeId === 'B' &&
        row.receivedAt >= startedAt && row.retain === false && typeof row.feedbackLux === 'number' &&
        row.quality?.feedbackLux === 'ok');
      if (health.subscriptionsReady && matched) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (!matched || !subscriptionsReady) throw new Error('180 秒内未完成订阅和新的 REAL/B telemetry 入库；请检查板子和 MQTT 配置');
    const beforeRestart = matched;
    await app.close();
    app = null;
    const reopened = await queryAfterProcessRestart(config, beforeRestart);
    const afterRestart = reopened.row;
    if (reopened.httpStatus !== 200 || !afterRestart || afterRestart.feedbackLux !== beforeRestart.feedbackLux) {
      throw new Error('新 Node 进程未查询到一致的持久化记录');
    }
    writeFileSync(resolve(reportDir, 'result.json'), JSON.stringify({
      status: 'REAL_B_INGRESS_PASS',
      startedAt, completedAt: new Date().toISOString(), dbPath: config.dbPath,
      topic: 'sproutsync/v1/telemetry/B', transport: 'mqttjs -> contract -> sqlite -> HTTP',
      beforeRestart, afterRestart,
      independentProcessReopen: {verified: true, processPid: reopened.processPid, httpStatus: reopened.httpStatus},
      firmwareSha256: null,
      limits: ['固件 SHA-256 待从 Ubuntu 补齐', '未验证 A/C 三板联动', 'bootId 仍为旧固件 Tick 标识',
        'REAL 为固件声明；本次链路应结合用户串口和硬件现场取证', '无水泵或灯光控制']
    }, null, 2));
    console.log('REAL B 入库与服务重建后 HTTP 查询通过；报告：' + reportDir);
  } catch (error) {
    console.error('真实验收未通过：' + error.message);
    writeFileSync(resolve(reportDir, 'result.json'), JSON.stringify({
      status: 'NOT_VERIFIED', startedAt, reason: error.message
    }, null, 2));
    process.exitCode = 1;
  } finally { await app?.close(); }
}
