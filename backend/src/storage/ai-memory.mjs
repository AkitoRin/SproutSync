import {randomUUID} from 'node:crypto';
import {DAY_MS} from '../china-calendar.mjs';
import {RequestError} from '../v1/request-error.mjs';

const scopeSql = 'user_id=? AND source=? AND chamber_id=? AND binding_revision=? AND plant_started_at=?';
const params = s => [s.userId, s.source, s.chamberId, s.bindingRevision, s.plantStartedAt];
const memoryFields = 'id, memory_key AS memoryKey, content, origin, status, created_at AS createdAt, updated_at AS updatedAt';
const stale = () => new RequestError(404, 'CONVERSATION_NOT_FOUND', '会话不存在或已失效');
const busy = () => new RequestError(409, 'TURN_IN_PROGRESS', '上一条回答正在生成，请稍后重试');
const iso = ms => new Date(ms).toISOString();
const truncate = (s, n) => Array.from(s).slice(0, n).join('');
const lifetime = 30 * DAY_MS;

function message({evidenceJson, actionsJson, degraded, ...row}) {
  return {...row, degraded: Boolean(degraded), evidence: JSON.parse(evidenceJson), actions: JSON.parse(actionsJson)};
}

export class AiMemoryStorage {
  constructor(repository, clock) {
    this.db = repository.database;
    this.transaction = work => repository.transaction(work);
    this.clock = clock;
    this.cleanup();
  }

  cleanup() {
    const now = this.clock();
    // A stream has a hard 60s deadline. Do not interrupt a writer in another process on startup.
    this.db.prepare(`UPDATE ai_messages SET status='interrupted', finish_reason='interrupted', completed_at=?
      WHERE status='streaming' AND created_at < ?`).run(iso(now), iso(now - 120_000));
    this.db.prepare('DELETE FROM ai_conversations WHERE expires_at<=?').run(iso(now));
    this.db.prepare('DELETE FROM plant_care_memories WHERE expires_at<=?').run(iso(now));
  }

  preferences(userId) {
    const row = userId && this.db.prepare('SELECT * FROM ai_preferences WHERE user_id=?').get(userId);
    return {
      historyEnabled: Boolean(userId && (row?.history_enabled ?? 1)),
      memoryEnabled: Boolean(userId && (row?.memory_enabled ?? 1)),
      autoSuggestMemory: Boolean(userId && (row?.auto_suggest_memory ?? 1))
    };
  }

  savePreferences(userId, changes) {
    return this.transaction(() => {
      const prefs = {...this.preferences(userId), ...changes};
      this.db.prepare(`INSERT INTO ai_preferences(user_id,history_enabled,memory_enabled,auto_suggest_memory,updated_at)
        VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET history_enabled=excluded.history_enabled,
        memory_enabled=excluded.memory_enabled, auto_suggest_memory=excluded.auto_suggest_memory, updated_at=excluded.updated_at`)
        .run(userId, +prefs.historyEnabled, +prefs.memoryEnabled, +prefs.autoSuggestMemory, iso(this.clock()));
      return prefs;
    });
  }

  conversations(scope, id = null) {
    return this.db.prepare(`SELECT id,title,summary,updated_at AS updatedAt,
        (SELECT count(*) FROM ai_messages m WHERE m.conversation_id=c.id) AS messageCount
      FROM ai_conversations c WHERE ${scopeSql} AND expires_at>? AND (? IS NULL OR id=?)
      ORDER BY updated_at DESC,rowid DESC LIMIT 20`).all(...params(scope), iso(this.clock()), id, id);
  }

  getConversation(scope, id) {
    const [conversation] = this.conversations(scope, id);
    if (!conversation) throw stale();
    return conversation;
  }

  createConversation(scope, title = '新对话') {
    const id = randomUUID();
    const now = this.clock();
    this.cleanup();
    // Free a slot without evicting a streaming reply. Never grow beyond the per-user cap.
    const count = this.db.prepare('SELECT count(*) AS n FROM ai_conversations WHERE user_id=?').get(scope.userId).n;
    if (count >= 20) {
      const victim = this.db.prepare(`SELECT id FROM ai_conversations c WHERE user_id=?
        AND NOT EXISTS (SELECT 1 FROM ai_messages WHERE conversation_id=c.id AND status='streaming')
        ORDER BY updated_at,rowid LIMIT 1`).get(scope.userId);
      if (!victim) throw busy();
      this.removeConversation(victim.id);
    }
    this.db.prepare(`INSERT INTO ai_conversations
      (id,user_id,source,chamber_id,binding_revision,plant_started_at,title,created_at,updated_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, ...params(scope), truncate(title.trim(), 60), iso(now), iso(now), iso(now + lifetime));
    return this.getConversation(scope, id);
  }

  messages(scope, id) {
    const conversation = this.getConversation(scope, id);
    const rows = this.db.prepare(`SELECT id,seq,role,content,status,model,degraded,evidence_json AS evidenceJson,
      actions_json AS actionsJson,created_at AS createdAt FROM ai_messages WHERE conversation_id=? ORDER BY seq`).all(id);
    return {conversation, messages: rows.map(message)};
  }

  deleteConversation(scope, id) {
    this.transaction(() => {
      this.getConversation(scope, id);
      this.removeConversation(id);
    });
  }

  removeConversation(id) {
    this.db.prepare(`DELETE FROM plant_care_memories WHERE status='pending' AND source_message_id IN
      (SELECT id FROM ai_messages WHERE conversation_id=?)`).run(id);
    this.db.prepare('DELETE FROM ai_conversations WHERE id=?').run(id);
  }

  // Reserve both rows atomically, including the very first turn without a conversationId.
  beginTurn(scope, {conversationId, clientTurnId = randomUUID(), question}, asOf) {
    return this.transaction(() => {
      this.cleanup();
      const old = this.db.prepare(`SELECT a.conversation_id AS conversationId, u.content AS question, a.id AS messageId,
          a.status,a.model,a.degraded,a.content AS reply,a.created_at AS asOf,a.finish_reason AS finishReason,
          a.evidence_json AS evidenceJson,a.actions_json AS actionsJson
        FROM ai_messages a JOIN ai_messages u ON u.conversation_id=a.conversation_id AND u.seq=a.seq-1
        WHERE a.user_id=? AND a.client_turn_id=? AND a.role='assistant'`).get(scope.userId, clientTurnId);
      if (old) {
        this.getConversation(scope, old.conversationId);
        if (old.question !== question || (conversationId && conversationId !== old.conversationId)) {
          throw new RequestError(409, 'TURN_ID_CONFLICT', '同一请求标识不能用于其他问题或会话');
        }
        if (old.status === 'streaming') throw busy();
        if (old.status !== 'completed') {
          throw new RequestError(409, 'TURN_INTERRUPTED', '该轮回答已中断，请使用新请求标识重新提问');
        }
        const {question: ignored, status, ...result} = message(old);
        return {replay: {...result, memoryCandidates: this.pending(scope, old.messageId)}};
      }
      const title = truncate(question.replace(/\s+/g, ' '), 30);
      const conversation = conversationId ? this.getConversation(scope, conversationId) : this.createConversation(scope, title);
      const id = conversation.id;
      const {last, generating} = this.db.prepare(`SELECT coalesce(max(seq),0) AS last,
        max(status='streaming') AS generating FROM ai_messages WHERE conversation_id=?`).get(id);
      if (generating) throw busy();
      const history = this.db.prepare(`SELECT role,content FROM ai_messages m
        WHERE conversation_id=? AND seq>(SELECT summary_through_seq FROM ai_conversations WHERE id=?)
          AND EXISTS (SELECT 1 FROM ai_messages a WHERE a.conversation_id=m.conversation_id
            AND a.client_turn_id=m.client_turn_id AND a.role='assistant' AND a.status='completed')
        ORDER BY seq DESC LIMIT 10`).all(id, id).reverse();
      const messageId = randomUUID();
      const insert = this.db.prepare(`INSERT INTO ai_messages
        (id,conversation_id,user_id,seq,client_turn_id,role,content,status,created_at,completed_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`);
      insert.run(randomUUID(), id, scope.userId, last + 1, clientTurnId, 'user', question, 'completed', asOf, asOf);
      insert.run(messageId, id, scope.userId, last + 2, clientTurnId, 'assistant', '', 'streaming', asOf, null);
      this.db.prepare(`UPDATE ai_conversations SET title=?,updated_at=?,expires_at=? WHERE id=?`)
        .run(last || conversation.title !== '新对话' ? conversation.title : title, asOf, iso(this.clock()+lifetime), id);
      return {conversationId: id, messageId, history, summary: conversation.summary};
    });
  }

  finishTurn(scope, {conversationId: id, messageId}, answer) {
    if (!id) return;
    this.transaction(() => {
      const now = iso(this.clock());
      this.getConversation(scope, id);
      const updated = this.db.prepare(`UPDATE ai_messages SET status='completed',content=?,model=?,degraded=?,
        finish_reason=?,evidence_json=?,actions_json=?,completed_at=? WHERE id=? AND conversation_id=? AND status='streaming'`)
        .run(answer.reply, answer.model, +answer.degraded, answer.finishReason, JSON.stringify(answer.evidence),
          JSON.stringify(answer.actions), now, messageId, id);
      if (!updated.changes) throw stale();
      this.compact(id, now);
    });
  }

  interrupt(turn, partial, reason) {
    if (!turn?.conversationId) return;
    this.transaction(() => {
      const now = iso(this.clock());
      const result = this.db.prepare(`UPDATE ai_messages SET status='interrupted',content=?,finish_reason=?,completed_at=?
        WHERE id=? AND conversation_id=? AND status='streaming'`)
        .run(partial, reason, now, turn.messageId, turn.conversationId);
      if (result.changes) this.compact(turn.conversationId, now);
    });
  }

  compact(id, now) {
    // Bounded, extractive summary of older user questions. Never treat generated replies as observations.
    const {last, through, summary} = this.db.prepare(`SELECT max(seq) AS last,summary_through_seq AS through,summary
      FROM ai_messages JOIN ai_conversations c ON c.id=conversation_id WHERE c.id=?`).get(id);
    const cutoff = Math.max(through, last - 10);
    const questions = this.db.prepare(`SELECT u.content FROM ai_messages u JOIN ai_messages a
        ON a.conversation_id=u.conversation_id AND a.seq=u.seq+1
      WHERE u.conversation_id=? AND u.role='user' AND u.seq>? AND a.seq<=? AND a.status='completed' ORDER BY u.seq`)
      .all(id, through, cutoff);
    const next = [summary, ...questions.map(q => truncate(q.content.replace(/\s+/g, ' '), 80))].filter(Boolean).join(' / ');
    this.db.prepare('UPDATE ai_conversations SET updated_at=?,summary=?,summary_through_seq=? WHERE id=?')
      .run(now, Array.from(next).slice(-500).join(''), cutoff, id);
    if (last > 100) {
      this.db.prepare(`DELETE FROM plant_care_memories WHERE status='pending' AND source_message_id IN
        (SELECT id FROM ai_messages WHERE conversation_id=? AND seq<=?)`).run(id, last-100);
      this.db.prepare('DELETE FROM ai_messages WHERE conversation_id=? AND seq<=?').run(id, last-100);
    }
  }

  memories(scope) {
    return this.db.prepare(`SELECT ${memoryFields} FROM plant_care_memories WHERE ${scopeSql}
      AND (expires_at IS NULL OR expires_at>?) ORDER BY updated_at DESC,rowid DESC`).all(...params(scope), iso(this.clock()));
  }

  pending(scope, messageId) {
    return this.db.prepare(`SELECT id,memory_key AS memoryKey,content FROM plant_care_memories
      WHERE ${scopeSql} AND source_message_id=? AND status='pending' AND expires_at>?`)
      .all(...params(scope), messageId, iso(this.clock()));
  }

  saveMemory(scope, {memoryKey = randomUUID(), content}, messageId = null, pending = false) {
    const rows = this.memories(scope);
    const old = rows.find(m => m.memoryKey === memoryKey);
    if (pending && (old || rows.filter(m => m.status !== 'pending').length >= 12 ||
        rows.filter(m => m.status === 'pending').length >= 5 ||
        rows.some(m => m.content === content))) return null;
    if (old) return this.updateMemory(scope, old.id, {content, status:'active'});
    if (!pending) this.checkLimit(rows);
    const now = this.clock();
    this.db.prepare('DELETE FROM plant_care_memories WHERE expires_at<=?').run(iso(now));
    // A retired binding can never become current again. Do not retain its private memories indefinitely.
    this.db.prepare(`DELETE FROM plant_care_memories WHERE user_id=? AND binding_revision<?`)
      .run(scope.userId,scope.bindingRevision);
    return this.db.prepare(`INSERT INTO plant_care_memories
      (id,user_id,source,chamber_id,binding_revision,plant_started_at,memory_key,content,origin,status,
       source_message_id,created_at,updated_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING ${memoryFields}`)
      .get(randomUUID(), ...params(scope), memoryKey, content, pending ? 'suggested' : 'user', pending ? 'pending' : 'active',
        messageId, iso(now), iso(now), pending ? iso(now + 7 * DAY_MS) : null);
  }

  checkLimit(rows) {
    if (rows.filter(m => m.status !== 'pending').length >= 12) {
      throw new RequestError(409, 'MEMORY_LIMIT', '已保存 12 条记忆，请先删除不用的记忆');
    }
  }

  updateMemory(scope, id, changes) {
    const rows = this.memories(scope);
    const old = rows.find(m => m.id === id);
    if (!old) throw new RequestError(404, 'MEMORY_NOT_FOUND', '记忆不存在');
    if (old.status === 'pending' && changes && changes.status) this.checkLimit(rows);
    if (old.status === 'active' && (!changes || changes.status === 'disabled' || changes.content)) {
      // Keep the visible transcript, but do not re-inject a forgotten preference from old messages or a summary.
      this.db.prepare(`UPDATE ai_conversations SET summary='', summary_through_seq=coalesce(
        (SELECT max(seq) FROM ai_messages WHERE conversation_id=ai_conversations.id),0) WHERE ${scopeSql}`).run(...params(scope));
    }
    if (!changes) {
      this.db.prepare('DELETE FROM plant_care_memories WHERE id=?').run(id);
      return;
    }
    const status = changes.status ?? old.status;
    return this.db.prepare(`UPDATE plant_care_memories SET status=?,content=?,origin=?,updated_at=?,
      expires_at=CASE WHEN ?='pending' THEN expires_at END WHERE id=? RETURNING ${memoryFields}`)
      .get(status, changes.content ?? old.content, status === 'active' && old.origin === 'suggested' ? 'confirmed' : old.origin,
        iso(this.clock()), status, id);
  }
}
