import {parseArgs} from 'node:util';

/**
 * 执行本机会话核对命令，不发送 MQTT，不开放 HTTP 写接口。
 * @param {string[]} argv list/confirm 及明确的节点、会话和现场依据。
 * @param {object} storage SQLite 仓储。
 * @param {string} now 服务端操作时间；测试中可固定。
 * @returns {object} 可记录的核对结果，不包含本机连接凭据。
 */
export function runSessionCommand(argv, storage, now = new Date().toISOString()) {
  const [action, ...arguments_] = argv;
  if (!['list', 'confirm'].includes(action)) throw new Error('操作必须是 list 或 confirm');
  const {values} = parseArgs({args: arguments_, strict: true, options: {
    node: {type: 'string'}, source: {type: 'string', default: 'REAL'},
    boot: {type: 'string'}, 'expected-active': {type: 'string'},
    'expected-seq': {type: 'string'}, evidence: {type: 'string'}, actor: {type: 'string', default: 'local-operator'}
  }});
  if (!['A', 'B', 'C'].includes(values.node)) throw new Error('请明确指定 --node A/B/C');
  if (!['REAL', 'SIM'].includes(values.source)) throw new Error('source 必须为 REAL 或 SIM');
  if (action === 'list') return {
    nodeId: values.node, source: values.source,
    sessions: storage.listObservedSessions(values.node, {source: values.source}),
    note: '请与现场串口核对 bootId；候选会话不会自动替代活跃会话。'
  };
  if (!values.boot || !values['expected-active'] || !/^\d+$/.test(values['expected-seq'] ?? '')) {
    throw new Error('确认需指定 --boot、--expected-active 和刚核对的 --expected-seq；不自动选择最新会话');
  }
  return storage.confirmObservedSession(values.node, values.boot, {
    source: values.source,
    expectedActiveBootId: values['expected-active'] === 'none' ? null : values['expected-active'],
    expectedSeq: Number(values['expected-seq']),
    evidence: values.evidence, actor: values.actor, confirmedAt: now
  });
}
