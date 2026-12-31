import {
  RoomState,
  ExportedGameData,
  MatchLogEvent,
  RULES_VERSION,
  serializeMatchLogToJsonl
} from '@dict-game/shared';

function triggerDownload(content: string, mimeType: string, filename: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportGameFile(room: RoomState): void {
  const lastEntry = room.chain.length > 0 ? room.chain[room.chain.length - 1] : undefined;
  const lastWord = lastEntry?.word;
  const lastLetter = lastWord ? lastWord.charAt(lastWord.length - 1).toLowerCase() : room.currentLetter;

  const exportData: ExportedGameData = {
    version: '1.0',
    exportedAt: Date.now(),
    roomCode: room.code,
    gameMode: room.settings.gameMode,
    lexiconVersion: room.lexiconVersion,
    rulesVersion: room.rulesVersion || RULES_VERSION,
    totalWords: Object.keys(room.burnedWords).length,
    lastWord,
    lastLetter,
    chain: room.chain,
    burnedWords: room.burnedWords,
    burnedVerbRoots: room.burnedVerbRoots,
    burnedFormRoots: room.burnedFormRoots || {},
    burnedFamilyKeys: room.burnedFamilyKeys || {}
  };

  const json = JSON.stringify(exportData, null, 2);
  const dateStr = new Date().toISOString().slice(0, 10);
  const codeStr = room.code ? room.code.replace(/[^a-zA-Z0-9_-]/g, '') : 'game';
  triggerDownload(json, 'application/json', `wordchain-${codeStr}-${dateStr}.json`);
}

export function exportMatchLogJsonl(events: MatchLogEvent[], idHint?: string): void {
  const jsonl = serializeMatchLogToJsonl(events);
  const dateStr = new Date().toISOString().slice(0, 10);
  const tag = (idHint || 'local').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  triggerDownload(jsonl, 'application/x-ndjson; charset=utf-8', `wordchain-log-${tag}-${dateStr}.jsonl`);
}

export async function downloadServerMatchJsonl(matchId: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/jsonl`);
    if (!res.ok) return false;
    const text = await res.text();
    const dateStr = new Date().toISOString().slice(0, 10);
    triggerDownload(
      text,
      'application/x-ndjson; charset=utf-8',
      `wordchain-log-${matchId.slice(0, 8)}-${dateStr}.jsonl`
    );
    return true;
  } catch {
    return false;
  }
}

export function parseGameFile(file: File): Promise<ExportedGameData> {
  return new Promise((resolve, reject) => {
    if (!file.name.endsWith('.json')) {
      return reject(new Error('Please select a valid WordChain .json file.'));
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const parsed = JSON.parse(text);

        if (!parsed.burnedWords || typeof parsed.burnedWords !== 'object') {
          return reject(new Error('Invalid file: Missing burned words data.'));
        }

        if (!parsed.burnedVerbRoots || typeof parsed.burnedVerbRoots !== 'object') {
          return reject(new Error('Invalid file: Missing burned verbs data.'));
        }

        const data: ExportedGameData = {
          version: '1.0',
          exportedAt: parsed.exportedAt || Date.now(),
          roomCode: parsed.roomCode,
          gameMode: parsed.gameMode,
          lexiconVersion: typeof parsed.lexiconVersion === 'string' ? parsed.lexiconVersion : undefined,
          rulesVersion: typeof parsed.rulesVersion === 'string' ? parsed.rulesVersion : undefined,
          totalWords: Object.keys(parsed.burnedWords).length,
          lastWord: parsed.lastWord,
          lastLetter: parsed.lastLetter,
          chain: Array.isArray(parsed.chain) ? parsed.chain : [],
          burnedWords: parsed.burnedWords,
          burnedVerbRoots: parsed.burnedVerbRoots,
          burnedFormRoots:
            parsed.burnedFormRoots && typeof parsed.burnedFormRoots === 'object'
              ? parsed.burnedFormRoots
              : {},
          burnedFamilyKeys:
            parsed.burnedFamilyKeys && typeof parsed.burnedFamilyKeys === 'object'
              ? parsed.burnedFamilyKeys
              : undefined
        };

        resolve(data);
      } catch {
        reject(new Error('Failed to parse JSON file. The file may be corrupt.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsText(file);
  });
}
