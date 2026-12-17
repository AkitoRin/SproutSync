-- AI records belong to one binding epoch. Rebinding never transfers a conversation.
CREATE TABLE ai_conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chamber_id TEXT NOT NULL REFERENCES chambers(id),
  binding_revision INTEGER NOT NULL CHECK (binding_revision > 0),
  source TEXT NOT NULL CHECK (source IN ('REAL','SIM')),
  plant_started_at TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  summary TEXT NOT NULL DEFAULT '' CHECK (length(summary) <= 600),
  summary_through_seq INTEGER NOT NULL DEFAULT 0 CHECK (summary_through_seq >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (id, user_id)
) STRICT;
CREATE INDEX idx_ai_conversations_owner ON ai_conversations
  (user_id, source, chamber_id, binding_revision, plant_started_at, updated_at DESC);
CREATE INDEX idx_ai_conversations_expiry ON ai_conversations (expires_at);

CREATE TABLE ai_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK (seq > 0),
  client_turn_id TEXT NOT NULL CHECK (length(client_turn_id) BETWEEN 1 AND 128),
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL CHECK (length(content) <= 2000),
  status TEXT NOT NULL CHECK (status IN ('streaming','completed','interrupted','failed')),
  model TEXT,
  degraded INTEGER NOT NULL DEFAULT 0 CHECK (degraded IN (0,1)),
  finish_reason TEXT CHECK (finish_reason IN ('stop','length','cancelled','interrupted')),
  evidence_json TEXT NOT NULL DEFAULT '[]' CHECK (json_type(evidence_json) = 'array'),
  actions_json TEXT NOT NULL DEFAULT '[]' CHECK (json_type(actions_json) = 'array'),
  created_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (conversation_id, user_id) REFERENCES ai_conversations(id, user_id) ON DELETE CASCADE,
  UNIQUE (conversation_id, seq),
  UNIQUE (user_id, client_turn_id, role)
) STRICT;
CREATE UNIQUE INDEX idx_ai_one_writer ON ai_messages (conversation_id) WHERE status = 'streaming';

CREATE TABLE plant_care_memories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chamber_id TEXT NOT NULL REFERENCES chambers(id),
  binding_revision INTEGER NOT NULL CHECK (binding_revision > 0),
  source TEXT NOT NULL CHECK (source IN ('REAL','SIM')),
  plant_started_at TEXT NOT NULL,
  memory_key TEXT NOT NULL CHECK (length(memory_key) BETWEEN 1 AND 64),
  content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 120),
  origin TEXT NOT NULL CHECK (origin IN ('user','suggested','confirmed')),
  status TEXT NOT NULL CHECK (status IN ('pending','active','disabled')),
  source_message_id TEXT REFERENCES ai_messages(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT,
  UNIQUE (user_id, source, chamber_id, binding_revision, plant_started_at, memory_key)
) STRICT;
CREATE INDEX idx_care_memories_message ON plant_care_memories (source_message_id);
CREATE INDEX idx_care_memories_expiry ON plant_care_memories (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE ai_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  history_enabled INTEGER NOT NULL DEFAULT 1 CHECK (history_enabled IN (0,1)),
  memory_enabled INTEGER NOT NULL DEFAULT 1 CHECK (memory_enabled IN (0,1)),
  auto_suggest_memory INTEGER NOT NULL DEFAULT 1 CHECK (auto_suggest_memory IN (0,1)),
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_ai_command_owner_time ON device_commands (user_id, chamber_id, issued_at DESC);
CREATE INDEX idx_ai_confirmed_boot ON session_confirmations (source, node_id, selected_boot_id);
CREATE INDEX idx_ai_previous_boot ON session_confirmations (source, node_id, previous_boot_id);
