CREATE TABLE IF NOT EXISTS telegram_users (
  chat_id TEXT PRIMARY KEY,
  telegram_user_id TEXT NOT NULL,
  username TEXT,
  first_name TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_preferences (
  chat_id TEXT PRIMARY KEY,
  sales_enabled INTEGER NOT NULL DEFAULT 1 CHECK (sales_enabled IN (0, 1)),
  offers_enabled INTEGER NOT NULL DEFAULT 1 CHECK (offers_enabled IN (0, 1)),
  listings_enabled INTEGER NOT NULL DEFAULT 0 CHECK (listings_enabled IN (0, 1)),
  FOREIGN KEY (chat_id) REFERENCES telegram_users(chat_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tracked_names (
  chat_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (chat_id, name),
  FOREIGN KEY (chat_id) REFERENCES telegram_users(chat_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tracked_names_name ON tracked_names(name);

CREATE TABLE IF NOT EXISTS processed_updates (
  update_id INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'done')),
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_events (
  event_key TEXT PRIMARY KEY,
  block_number TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_key TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  message_html TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  next_attempt_at TEXT NOT NULL,
  sent_at TEXT,
  UNIQUE (event_key, chat_id),
  FOREIGN KEY (chat_id) REFERENCES telegram_users(chat_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notification_queue_pending
  ON notification_queue(status, next_attempt_at, id);

CREATE TABLE IF NOT EXISTS bot_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
