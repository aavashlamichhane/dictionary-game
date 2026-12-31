import React, { useState, useEffect } from 'react';
import { GameSettings, MATCH_TIME_PRESETS_MINUTES, type EndVoteMajority } from '@dict-game/shared';
import { Timer, Clock, ShieldAlert, Ruler, Flag, ChevronDown, ChevronUp, RefreshCw, Database } from 'lucide-react';
import { SlidingTabs } from './SlidingTabs.js';

interface MatchRulesFormProps {
  settings: GameSettings;
  editable: boolean;
  showOnlineVoteSettings?: boolean;
  onChange: (patch: Partial<GameSettings>) => void;
}

const MAJORITY_LABELS: Record<EndVoteMajority, string> = {
  simple: '>50%',
  super: '⅔',
  unanimous: 'All'
};

const VOTE_LIMIT_OPTIONS = [
  { id: '1', label: '1 / game' },
  { id: '2', label: '2 / game' },
  { id: '3', label: '3 / game' },
  { id: '0', label: '60s only' }
] as const;

const TURN_TIMER_OPTIONS = [
  { value: 10, label: '10s' },
  { value: 15, label: '15s' },
  { value: 20, label: '20s' },
  { value: 30, label: '30s' },
  { value: 45, label: '45s' },
  { value: 0, label: 'Off' }
] as const;

const GAME_MODE_OPTIONS: { value: GameSettings['gameMode']; label: string; hint: string }[] = [
  { value: 'strikes', label: 'Strikes', hint: 'Out after max mistakes' },
  { value: 'sudden_death', label: 'Sudden death', hint: 'One mistake knocks you out' },
  { value: 'casual', label: 'Points only', hint: '-10 pts per mistake, no knockouts' }
];

const STRIKE_OPTIONS = [1, 2, 3, 5] as const;
const MIN_LENGTH_OPTIONS = [2, 3, 4, 5] as const;

export function formatMatchDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return 'No match limit';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (secs === 0) return `${mins} min`;
  return `${mins}m ${secs}s`;
}

export const MatchRulesForm: React.FC<MatchRulesFormProps> = ({
  settings,
  editable,
  showOnlineVoteSettings = false,
  onChange
}) => {
  const [voteRulesOpen, setVoteRulesOpen] = useState(false);
  const currentMinutes = settings.matchTimeLimit > 0 ? Math.round(settings.matchTimeLimit / 60) : 0;
  const isPresetMinute = (MATCH_TIME_PRESETS_MINUTES as readonly number[]).includes(currentMinutes);
  const [customMinutes, setCustomMinutes] = useState<string>(
    currentMinutes > 0 && !isPresetMinute ? String(currentMinutes) : ''
  );

  useEffect(() => {
    const mins = settings.matchTimeLimit > 0 ? Math.round(settings.matchTimeLimit / 60) : 0;
    if (mins > 0 && !(MATCH_TIME_PRESETS_MINUTES as readonly number[]).includes(mins)) {
      setCustomMinutes(String(mins));
    } else if (mins === 0) {
      setCustomMinutes('');
    }
  }, [settings.matchTimeLimit]);

  const handleCustomMinutesChange = (raw: string) => {
    const digits = raw.replace(/[^0-9]/g, '').slice(0, 3);
    setCustomMinutes(digits);
    const num = Number(digits);
    if (num >= 1 && num <= 120) {
      onChange({ matchTimeLimit: num * 60 });
    } else if (digits === '') {
      onChange({ matchTimeLimit: 0 });
    }
  };

  const majorityLabel = MAJORITY_LABELS[settings.endVoteMajority || 'simple'];
  const voteLimitLabel = !settings.allowPlayerEndVotes
    ? 'Host only'
    : (settings.playerEndVoteLimit ?? 1) === 0
    ? '60s cooldown'
    : `${settings.playerEndVoteLimit ?? 1} / game`;

  if (!editable) {
    return (
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div className="bg-board border border-line rounded-xl p-3">
          <dt className="text-xs text-ink-muted">Total match time</dt>
          <dd className="font-semibold text-ink mt-0.5 tabular-nums">
            {formatMatchDuration(settings.matchTimeLimit)}
          </dd>
        </div>
        <div className="bg-board border border-line rounded-xl p-3">
          <dt className="text-xs text-ink-muted">Turn timer</dt>
          <dd className="font-semibold text-ink mt-0.5 tabular-nums">
            {settings.turnTimeLimit > 0 ? `${settings.turnTimeLimit}s per turn` : 'Unlimited'}
          </dd>
        </div>
        <div className="bg-board border border-line rounded-xl p-3">
          <dt className="text-xs text-ink-muted">Elimination</dt>
          <dd className="font-semibold text-ink mt-0.5">
            {settings.gameMode === 'strikes'
              ? `${settings.maxStrikes} strikes`
              : settings.gameMode === 'sudden_death'
              ? 'Sudden death'
              : 'Points only'}
          </dd>
        </div>
        <div className="bg-board border border-line rounded-xl p-3">
          <dt className="text-xs text-ink-muted">Min word length</dt>
          <dd className="font-semibold text-ink mt-0.5 tabular-nums">
            {settings.minWordLength}+ letters
          </dd>
        </div>
        <div className="bg-board border border-line rounded-xl p-3">
          <dt className="text-xs text-ink-muted">Stuck letter reset</dt>
          <dd className="font-semibold text-ink mt-0.5">
            {settings.resetLetterAfterMissedLap !== false ? 'After full missed lap' : 'Off (sticky letter)'}
          </dd>
        </div>
        <div className="bg-board border border-line rounded-xl p-3">
          <dt className="text-xs text-ink-muted">Anonymous turn stats</dt>
          <dd className="font-semibold text-ink mt-0.5">
            {settings.collectTelemetry !== false ? 'Enabled' : 'Off'}
          </dd>
        </div>
        {showOnlineVoteSettings && (
          <>
            <div className="bg-board border border-line rounded-xl p-3">
              <dt className="text-xs text-ink-muted">End-match vote</dt>
              <dd className="font-semibold text-ink mt-0.5">
                {majorityLabel} needed{settings.hostCanForceEnd ? ' · Host override' : ''}
              </dd>
            </div>
            <div className="bg-board border border-line rounded-xl p-3">
              <dt className="text-xs text-ink-muted">Player vote limit</dt>
              <dd className="font-semibold text-ink mt-0.5">{voteLimitLabel}</dd>
            </div>
          </>
        )}
      </dl>
    );
  }

  return (
    <div className="space-y-5">
      {/* Total Match Time Limit */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="custom-match-minutes" className="text-sm font-medium text-ink flex items-center gap-1.5">
            <Timer className="w-4 h-4 text-teal-text" />
            <span>Total match time</span>
          </label>
          <span className="text-xs text-ink-muted tabular-nums">
            {settings.matchTimeLimit > 0
              ? `Ends at ${formatMatchDuration(settings.matchTimeLimit)} — top score wins`
              : 'Play until 1 player remains'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {MATCH_TIME_PRESETS_MINUTES.map((mins) => {
            const active = currentMinutes === mins;
            return (
              <button
                key={mins}
                type="button"
                onClick={() => {
                  setCustomMinutes('');
                  onChange({ matchTimeLimit: mins * 60 });
                }}
                aria-pressed={active}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                  active
                    ? 'bg-teal text-onaccent border-teal-dark'
                    : 'bg-board text-ink border-line hover:bg-tray'
                }`}
              >
                {mins === 0 ? 'Off' : `${mins}m`}
              </button>
            );
          })}

          <div className="flex items-center gap-1.5 bg-board border border-line rounded-lg px-2.5 py-1 focus-within:border-teal focus-within:ring-2 focus-within:ring-teal/20">
            <input
              id="custom-match-minutes"
              type="text"
              inputMode="numeric"
              value={customMinutes}
              onChange={(e) => handleCustomMinutesChange(e.target.value)}
              placeholder="Custom"
              aria-label="Custom match time in minutes"
              className="w-14 bg-transparent text-sm font-medium text-ink placeholder:text-ink-muted/70 focus:outline-none tabular-nums"
            />
            <span className="text-xs text-ink-muted">min</span>
          </div>
        </div>
      </div>

      {/* Turn Timer */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-ink flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-teal-text" />
            <span>Turn timer</span>
          </span>
          <span className="text-xs text-ink-muted">Faster replies earn Blitz speed points</span>
        </div>
        <SlidingTabs
          ariaLabel="Turn timer duration"
          value={String(settings.turnTimeLimit)}
          onChange={(val) => onChange({ turnTimeLimit: Number(val) })}
          fullWidth
          variant="accent"
          size="sm"
          options={TURN_TIMER_OPTIONS.map((o) => ({ id: String(o.value), label: o.label }))}
        />
      </div>

      {/* Elimination Mode */}
      <div className="space-y-2">
        <span className="text-sm font-medium text-ink flex items-center gap-1.5">
          <ShieldAlert className="w-4 h-4 text-teal-text" />
          <span>Elimination rule</span>
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {GAME_MODE_OPTIONS.map((opt) => {
            const active = settings.gameMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChange({ gameMode: opt.value })}
                aria-pressed={active}
                className={`p-2.5 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                  active
                    ? 'bg-teal-tint border-teal text-ink'
                    : 'bg-board border-line text-ink hover:bg-tray'
                }`}
              >
                <span className="block text-sm font-semibold">{opt.label}</span>
                <span className="block text-xs text-ink-muted mt-0.5 leading-snug">{opt.hint}</span>
              </button>
            );
          })}
        </div>

        {settings.gameMode === 'strikes' && (
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-sm text-ink-muted">Strikes allowed</span>
            <SlidingTabs
              ariaLabel="Strikes allowed"
              value={String(settings.maxStrikes)}
              onChange={(val) => onChange({ maxStrikes: Number(val) })}
              variant="accent"
              size="xs"
              options={STRIKE_OPTIONS.map((s) => ({ id: String(s), label: String(s) }))}
            />
          </div>
        )}
      </div>

      {/* Minimum Word Length */}
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-line">
        <span className="text-sm font-medium text-ink flex items-center gap-1.5">
          <Ruler className="w-4 h-4 text-teal-text" />
          <span>Min word length</span>
        </span>
        <SlidingTabs
          ariaLabel="Minimum word length"
          value={String(settings.minWordLength)}
          onChange={(val) => onChange({ minWordLength: Number(val) })}
          variant="accent"
          size="xs"
          options={MIN_LENGTH_OPTIONS.map((len) => ({ id: String(len), label: `${len}+` }))}
        />
      </div>

      {/* Stuck-Letter Missed-Lap Reset & Anonymous Telemetry Toggles */}
      <div className="pt-2 border-t border-line space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-sm font-medium text-ink flex items-center gap-1.5">
              <RefreshCw className="w-4 h-4 text-teal-text shrink-0" />
              <span>Reset stuck letter after missed lap</span>
            </span>
            <span className="text-xs text-ink-muted block mt-0.5">
              Draw a fresh starting letter if every active player misses the same letter in a row
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.resetLetterAfterMissedLap !== false}
            onClick={() =>
              onChange({ resetLetterAfterMissedLap: !(settings.resetLetterAfterMissedLap !== false) })
            }
            className={`relative w-11 h-6 rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
              settings.resetLetterAfterMissedLap !== false
                ? 'bg-teal border-teal-dark'
                : 'bg-tray border-line'
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-onaccent shadow transition-transform duration-200 ${
                settings.resetLetterAfterMissedLap !== false ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-sm font-medium text-ink flex items-center gap-1.5">
              <Database className="w-4 h-4 text-teal-text shrink-0" />
              <span>Save anonymous turn stats</span>
            </span>
            <span className="text-xs text-ink-muted block mt-0.5">
              Stores anonymized timings and outcomes (no names, room codes, or typos) for letter analytics
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.collectTelemetry !== false}
            onClick={() => onChange({ collectTelemetry: !(settings.collectTelemetry !== false) })}
            className={`relative w-11 h-6 rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
              settings.collectTelemetry !== false
                ? 'bg-teal border-teal-dark'
                : 'bg-tray border-line'
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-onaccent shadow transition-transform duration-200 ${
                settings.collectTelemetry !== false ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Online End-Match & Voting Rules */}
      {showOnlineVoteSettings && (
        <div className="pt-2 border-t border-line space-y-3">
          <button
            type="button"
            onClick={() => setVoteRulesOpen((v) => !v)}
            aria-expanded={voteRulesOpen}
            className="w-full flex items-center justify-between gap-2 text-left rounded-lg py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
          >
            <span className="text-sm font-medium text-ink flex items-center gap-1.5">
              <Flag className="w-4 h-4 text-teal-text" />
              <span>End-match voting</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
              <span>
                {majorityLabel} · {voteLimitLabel}
                {settings.hostCanForceEnd ? ' · Host override' : ''}
              </span>
              {voteRulesOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {voteRulesOpen && (
            <div className="space-y-4 bg-board/70 border border-line rounded-xl p-3.5 animate-fade-in">
              {/* Required majority */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">Votes needed to end</span>
                  <span className="text-[11px] text-ink-muted">2 players always need both</span>
                </div>
                <SlidingTabs
                  ariaLabel="Majority required to end match"
                  value={settings.endVoteMajority || 'simple'}
                  onChange={(val) => onChange({ endVoteMajority: val as EndVoteMajority })}
                  fullWidth
                  variant="accent"
                  size="xs"
                  options={[
                    { id: 'simple', label: 'Majority (>50%)' },
                    { id: 'super', label: 'Two-thirds (⅔)' },
                    { id: 'unanimous', label: 'Unanimous' }
                  ]}
                />
              </div>

              {/* Host force-end toggle */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs font-medium text-ink block">Host can end without voting</span>
                  <span className="text-[11px] text-ink-muted">
                    Room creator ends immediately; otherwise host uses a 60s vote cooldown
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(settings.hostCanForceEnd)}
                  onClick={() => onChange({ hostCanForceEnd: !settings.hostCanForceEnd })}
                  className={`relative w-11 h-6 rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                    settings.hostCanForceEnd
                      ? 'bg-teal border-teal-dark'
                      : 'bg-tray border-line'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-onaccent shadow transition-transform duration-200 ${
                      settings.hostCanForceEnd ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Allow non-host players to trigger votes */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs font-medium text-ink block">Players can call end votes</span>
                  <span className="text-[11px] text-ink-muted">
                    Turn off so only the host can propose ending the match
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.allowPlayerEndVotes !== false}
                  onClick={() => onChange({ allowPlayerEndVotes: !(settings.allowPlayerEndVotes !== false) })}
                  className={`relative w-11 h-6 rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                    settings.allowPlayerEndVotes !== false
                      ? 'bg-teal border-teal-dark'
                      : 'bg-tray border-line'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-onaccent shadow transition-transform duration-200 ${
                      settings.allowPlayerEndVotes !== false ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Player vote rate limit */}
              {settings.allowPlayerEndVotes !== false && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink">Player vote limit</span>
                    <span className="text-[11px] text-ink-muted">Prevents pause spam</span>
                  </div>
                  <SlidingTabs
                    ariaLabel="Player end-match vote rate limit"
                    value={String(settings.playerEndVoteLimit ?? 1)}
                    onChange={(val) => onChange({ playerEndVoteLimit: Number(val) })}
                    fullWidth
                    variant="accent"
                    size="xs"
                    options={VOTE_LIMIT_OPTIONS}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
