CREATE TABLE IF NOT EXISTS aseplay_game_launch_events (
  event_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL CHECK (game_id IN ('aseflip', 'wormhole', 'minebet', 'chickenroad')),
  session_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_aseplay_game_launch_events_time
  ON aseplay_game_launch_events (occurred_at);

CREATE INDEX IF NOT EXISTS idx_aseplay_game_launch_events_game_time
  ON aseplay_game_launch_events (game_id, occurred_at);