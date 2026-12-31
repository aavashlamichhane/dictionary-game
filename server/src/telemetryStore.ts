import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DatabaseSync } from 'node:sqlite';
import { serializeMatchLogToJsonl, type MatchLogEvent } from '@dict-game/shared';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface TelemetryLetterSummary {
  letter: string;
  turns: number;
  accepted: number;
  misses: number;
  timeouts: number;
  missRate: number;
  avgResponseMs: number | null;
  avgTtkMs: number | null;
}

export interface TelemetryAggregateSummary {
  enabled: boolean;
  totalMatches: number;
  totalTurns: number;
  acceptedTurns: number;
  missTurns: number;
  timeoutTurns: number;
  avgResponseMs: number | null;
  avgTtkMs: number | null;
  byLetter: TelemetryLetterSummary[];
}

export class TelemetryStore {
  private db: DatabaseSync | null = null;
  private dbPath: string | null = null;
  private enabled = false;

  constructor(explicitPath?: string) {
    const envDisabled =
      process.env.TELEMETRY_ENABLED === 'false' ||
      process.env.TELEMETRY_ENABLED === '0' ||
      process.env.DB_PATH === 'off' ||
      process.env.DB_PATH === 'disabled';

    if (envDisabled && !explicitPath) {
      this.enabled = false;
      return;
    }

    const resolvedPath =
      explicitPath ||
      process.env.DB_PATH ||
      path.resolve(__dirname, '../../data/wordchain.sqlite');

    try {
      if (resolvedPath !== ':memory:') {
        fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
      }
      const db = new DatabaseSync(resolvedPath, {
        timeout: 5000,
        enableForeignKeyConstraints: true
      });
      if (resolvedPath !== ':memory:') {
        db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
      }
      this.initSchema(db);
      this.db = db;
      this.dbPath = resolvedPath;
      this.enabled = true;
      console.log(`SQLite telemetry store ready at ${resolvedPath}`);
    } catch (err) {
      console.error('SQLite telemetry store failed to initialize; running without persistence:', err);
      this.db = null;
      this.dbPath = null;
      this.enabled = false;
    }
  }

  private initSchema(db: DatabaseSync): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS matches (
        match_id TEXT PRIMARY KEY,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        mode TEXT NOT NULL,
        lexicon_version TEXT NOT NULL,
        rules_version TEXT NOT NULL,
        seed INTEGER NOT NULL,
        game_mode TEXT NOT NULL,
        turn_time_limit INTEGER NOT NULL,
        match_time_limit INTEGER NOT NULL,
        max_strikes INTEGER NOT NULL,
        min_word_length INTEGER NOT NULL,
        reset_letter_after_missed_lap INTEGER NOT NULL,
        player_count INTEGER NOT NULL,
        imported_word_count INTEGER NOT NULL,
        initial_letter TEXT NOT NULL,
        total_turns INTEGER NOT NULL DEFAULT 0,
        total_accepted_words INTEGER NOT NULL DEFAULT 0,
        winner_seat_index INTEGER,
        end_reason TEXT,
        settings_json TEXT NOT NULL,
        standings_json TEXT
      );

      CREATE TABLE IF NOT EXISTS turns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        turn_number INTEGER NOT NULL,
        timestamp INTEGER NOT NULL,
        seat_index INTEGER NOT NULL,
        is_bot INTEGER NOT NULL,
        required_letter TEXT NOT NULL,
        outcome TEXT NOT NULL,
        violation_type TEXT,
        word TEXT,
        word_length INTEGER,
        ending_letter TEXT,
        points_earned INTEGER,
        elapsed_ms INTEGER NOT NULL,
        ttk_ms INTEGER,
        typing_duration_ms INTEGER,
        score_before INTEGER NOT NULL,
        score_gap INTEGER NOT NULL,
        streak_before INTEGER NOT NULL,
        strikes_before INTEGER NOT NULL,
        is_final_round INTEGER NOT NULL,
        burned_words_before INTEGER NOT NULL,
        burned_families_before INTEGER NOT NULL,
        remaining_legal_starts INTEGER,
        remaining_speakable_starts INTEGER,
        submitted_dict_word TEXT,
        original_turn INTEGER,
        forgetting_lag_turns INTEGER,
        tagsense_count INTEGER,
        wordnet_topic INTEGER,
        family_ids_json TEXT,
        score_breakdown_json TEXT,
        FOREIGN KEY (match_id) REFERENCES matches(match_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS match_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        FOREIGN KEY (match_id) REFERENCES matches(match_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_turns_match ON turns(match_id);
      CREATE INDEX IF NOT EXISTS idx_turns_letter ON turns(required_letter, outcome);
      CREATE INDEX IF NOT EXISTS idx_events_match_seq ON match_events(match_id, seq);
    `);
  }

  public isEnabled(): boolean {
    return this.enabled && this.db !== null;
  }

  public getDbPath(): string | null {
    return this.dbPath;
  }

  public saveMatch(events: MatchLogEvent[]): boolean {
    if (!this.db || events.length === 0) return false;
    const startEv = events.find((e) => e.type === 'match_start');
    if (!startEv || startEv.type !== 'match_start') return false;
    const endEv = [...events].reverse().find((e) => e.type === 'match_end');

    const insertMatch = this.db.prepare(`
      INSERT OR REPLACE INTO matches (
        match_id, started_at, ended_at, mode, lexicon_version, rules_version, seed,
        game_mode, turn_time_limit, match_time_limit, max_strikes, min_word_length,
        reset_letter_after_missed_lap, player_count, imported_word_count, initial_letter,
        total_turns, total_accepted_words, winner_seat_index, end_reason, settings_json, standings_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const deleteTurns = this.db.prepare('DELETE FROM turns WHERE match_id = ?');
    const deleteEvents = this.db.prepare('DELETE FROM match_events WHERE match_id = ?');

    const insertTurn = this.db.prepare(`
      INSERT INTO turns (
        match_id, turn_number, timestamp, seat_index, is_bot, required_letter,
        outcome, violation_type, word, word_length, ending_letter, points_earned,
        elapsed_ms, ttk_ms, typing_duration_ms, score_before, score_gap,
        streak_before, strikes_before, is_final_round, burned_words_before,
        burned_families_before, remaining_legal_starts, remaining_speakable_starts,
        submitted_dict_word, original_turn, forgetting_lag_turns, tagsense_count,
        wordnet_topic, family_ids_json, score_breakdown_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertEvent = this.db.prepare(`
      INSERT INTO match_events (match_id, seq, event_type, payload_json)
      VALUES (?, ?, ?, ?)
    `);

    const turnEvents = events.filter((e) => e.type === 'turn');
    const acceptedCount = turnEvents.filter((e) => e.outcome === 'accepted').length;

    try {
      this.db.exec('BEGIN');
      deleteTurns.run(startEv.matchId);
      deleteEvents.run(startEv.matchId);

      insertMatch.run(
        startEv.matchId,
        startEv.startedAt,
        endEv && endEv.type === 'match_end' ? endEv.endedAt : null,
        startEv.mode,
        startEv.lexiconVersion,
        startEv.rulesVersion,
        startEv.seed,
        startEv.settings.gameMode,
        startEv.settings.turnTimeLimit,
        startEv.settings.matchTimeLimit,
        startEv.settings.maxStrikes,
        startEv.settings.minWordLength,
        startEv.settings.resetLetterAfterMissedLap !== false ? 1 : 0,
        startEv.playerCount,
        startEv.importedWordCount,
        startEv.initialLetter,
        endEv && endEv.type === 'match_end' ? endEv.totalTurns : turnEvents.length,
        endEv && endEv.type === 'match_end' ? endEv.totalAcceptedWords : acceptedCount,
        endEv && endEv.type === 'match_end' ? endEv.winnerSeatIndex : null,
        endEv && endEv.type === 'match_end' ? endEv.reason : null,
        JSON.stringify(startEv.settings),
        endEv && endEv.type === 'match_end' ? JSON.stringify(endEv.standings) : null
      );

      for (const ev of turnEvents) {
        if (ev.type !== 'turn') continue;
        insertTurn.run(
          ev.matchId,
          ev.turnNumber,
          ev.timestamp,
          ev.seatIndex,
          ev.isBot ? 1 : 0,
          ev.requiredLetter,
          ev.outcome,
          ev.violationType ?? null,
          ev.word ?? null,
          ev.wordLength ?? null,
          ev.endingLetter ?? null,
          ev.pointsEarned ?? null,
          ev.elapsedMs,
          ev.timeToFirstKeystrokeMs ?? null,
          ev.typingDurationMs ?? null,
          ev.scoreBefore,
          ev.scoreGapToLeader,
          ev.streakBefore,
          ev.strikesBefore,
          ev.isFinalRound ? 1 : 0,
          ev.burnedWordsBefore,
          ev.burnedFamiliesBefore,
          ev.remainingLegalStarts ?? null,
          ev.remainingSpeakableStarts ?? null,
          ev.submittedDictionaryWord ?? null,
          ev.originalTurn ?? null,
          ev.forgettingLagTurns ?? null,
          ev.tagsenseCount ?? null,
          ev.wordnetTopic ?? null,
          ev.familyIds ? JSON.stringify(ev.familyIds) : null,
          ev.scoreBreakdown ? JSON.stringify(ev.scoreBreakdown) : null
        );
      }

      for (let i = 0; i < events.length; i++) {
        insertEvent.run(startEv.matchId, i, events[i].type, JSON.stringify(events[i]));
      }

      this.db.exec('COMMIT');
      return true;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback errors
      }
      console.error('Failed to persist match telemetry:', err);
      return false;
    }
  }

  public getMatchEvents(matchId: string): MatchLogEvent[] | null {
    if (!this.db) return null;
    const rows = this.db
      .prepare('SELECT payload_json FROM match_events WHERE match_id = ? ORDER BY seq ASC')
      .all(matchId) as Array<{ payload_json: string }>;
    if (!rows || rows.length === 0) return null;
    return rows.map((r) => JSON.parse(r.payload_json) as MatchLogEvent);
  }

  public getMatchJsonl(matchId: string): string | null {
    const events = this.getMatchEvents(matchId);
    if (!events) return null;
    return serializeMatchLogToJsonl(events);
  }

  public getStoredMatchCount(): number {
    if (!this.db) return 0;
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM matches').get() as { cnt: number } | undefined;
    return Number(row?.cnt || 0);
  }

  public getAggregateSummary(): TelemetryAggregateSummary {
    if (!this.db) {
      return {
        enabled: false,
        totalMatches: 0,
        totalTurns: 0,
        acceptedTurns: 0,
        missTurns: 0,
        timeoutTurns: 0,
        avgResponseMs: null,
        avgTtkMs: null,
        byLetter: []
      };
    }

    const matchRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM matches').get() as { cnt: number } | undefined;
    const turnRow = this.db
      .prepare(`
        SELECT
          COUNT(*) AS total_turns,
          SUM(CASE WHEN outcome = 'accepted' THEN 1 ELSE 0 END) AS accepted_turns,
          SUM(CASE WHEN outcome != 'accepted' THEN 1 ELSE 0 END) AS miss_turns,
          SUM(CASE WHEN outcome = 'timeout' THEN 1 ELSE 0 END) AS timeout_turns,
          AVG(CASE WHEN outcome = 'accepted' THEN elapsed_ms END) AS avg_rt,
          AVG(CASE WHEN outcome = 'accepted' AND ttk_ms IS NOT NULL THEN ttk_ms END) AS avg_ttk
        FROM turns
      `)
      .get() as Record<string, number | null> | undefined;

    const letterRows = this.db
      .prepare(`
        SELECT
          required_letter AS letter,
          COUNT(*) AS turns,
          SUM(CASE WHEN outcome = 'accepted' THEN 1 ELSE 0 END) AS accepted,
          SUM(CASE WHEN outcome != 'accepted' THEN 1 ELSE 0 END) AS misses,
          SUM(CASE WHEN outcome = 'timeout' THEN 1 ELSE 0 END) AS timeouts,
          AVG(CASE WHEN outcome = 'accepted' THEN elapsed_ms END) AS avg_rt,
          AVG(CASE WHEN outcome = 'accepted' AND ttk_ms IS NOT NULL THEN ttk_ms END) AS avg_ttk
        FROM turns
        GROUP BY required_letter
        ORDER BY misses DESC, turns DESC
      `)
      .all() as Array<Record<string, any>>;

    return {
      enabled: true,
      totalMatches: Number(matchRow?.cnt || 0),
      totalTurns: Number(turnRow?.total_turns || 0),
      acceptedTurns: Number(turnRow?.accepted_turns || 0),
      missTurns: Number(turnRow?.miss_turns || 0),
      timeoutTurns: Number(turnRow?.timeout_turns || 0),
      avgResponseMs: turnRow?.avg_rt != null ? Math.round(Number(turnRow.avg_rt)) : null,
      avgTtkMs: turnRow?.avg_ttk != null ? Math.round(Number(turnRow.avg_ttk)) : null,
      byLetter: letterRows.map((r) => {
        const turns = Number(r.turns || 0);
        const misses = Number(r.misses || 0);
        return {
          letter: String(r.letter),
          turns,
          accepted: Number(r.accepted || 0),
          misses,
          timeouts: Number(r.timeouts || 0),
          missRate: turns > 0 ? Number((misses / turns).toFixed(4)) : 0,
          avgResponseMs: r.avg_rt != null ? Math.round(Number(r.avg_rt)) : null,
          avgTtkMs: r.avg_ttk != null ? Math.round(Number(r.avg_ttk)) : null
        };
      })
    };
  }

  public close(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore close errors
      }
      this.db = null;
      this.enabled = false;
    }
  }
}
