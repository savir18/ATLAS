-- Schema version 4: results of finished games.
-- Never edit this file after release. Add 0005_... instead.
CREATE TABLE game_results (
  id        TEXT PRIMARY KEY,
  game      TEXT NOT NULL,
  area      TEXT NOT NULL,
  level     TEXT NOT NULL,
  -- The date of the daily game, or null for a free game.
  daily     TEXT,
  score     INTEGER NOT NULL CHECK (score >= 0),
  max       INTEGER NOT NULL CHECK (max > 0),
  scores    TEXT NOT NULL DEFAULT '[]',
  seconds   INTEGER NOT NULL DEFAULT 0,
  played_at TEXT NOT NULL
);
CREATE INDEX game_results_game ON game_results(game, area);
CREATE UNIQUE INDEX game_results_daily ON game_results(daily) WHERE daily IS NOT NULL;
