/**
 * Persistência local segura via localStorage para histórico, sessão em andamento
 * e preferências, com sanitização de dados e exportação TXT/CSV compatível com iOS.
 */

import { DEFAULT_DURATION_MS, INTENSITY_LABELS, computeStats, recomputeSequences } from './timer.js';
import { formatEvolutionReport, formatLocalDate, formatLocalTime } from './report.js';

const KEY_HISTORY = 'du_history_v1';
const KEY_ACTIVE = 'du_active_session_v1';
const KEY_PREFS = 'du_prefs_v1';

const DEFAULT_PREFS = {
  soundEnabled: true,
  theme: 'light', // 'light' | 'dark'
  reportMode: 'full', // 'full' | 'short'
};

function isValidIntensity(val) {
  return val === 'fraca' || val === 'moderada' || val === 'forte';
}

export function sanitizeContraction(raw, sessionStartTs = null) {
  if (!raw || typeof raw !== 'object') return null;
  const startTs = Number(raw.startTs);
  if (!Number.isFinite(startTs) || startTs < 0) return null;
  const endTsRaw = Number(raw.endTs);
  const endTs = Number.isFinite(endTsRaw) && endTsRaw >= startTs ? endTsRaw : startTs;
  const durationSecRaw = Number(raw.durationSec);
  const durationSec =
    Number.isFinite(durationSecRaw) && durationSecRaw > 0
      ? Math.round(durationSecRaw)
      : Math.max(1, Math.floor((endTs - startTs) / 1000));

  const hasRawOffset = raw.offsetSec !== null && raw.offsetSec !== undefined && Number.isFinite(Number(raw.offsetSec));
  const offsetSec =
    typeof sessionStartTs === 'number' && Number.isFinite(sessionStartTs)
      ? Math.max(0, Math.floor((startTs - sessionStartTs) / 1000))
      : hasRawOffset && Number(raw.offsetSec) >= 0
      ? Math.round(Number(raw.offsetSec))
      : 0;

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `c_${startTs.toString(36)}`,
    index: Number.isFinite(Number(raw.index)) ? Number(raw.index) : 1,
    startTs,
    endTs,
    durationSec,
    intervalSec:
      raw.intervalSec !== null && raw.intervalSec !== undefined && Number.isFinite(Number(raw.intervalSec)) && Number(raw.intervalSec) > 0
        ? Math.round(Number(raw.intervalSec))
        : null,
    restSec:
      raw.restSec !== null && raw.restSec !== undefined && Number.isFinite(Number(raw.restSec)) && Number(raw.restSec) >= 0
        ? Math.round(Number(raw.restSec))
        : null,
    offsetSec,
    endOffsetSec: offsetSec + durationSec,
    intensity: isValidIntensity(raw.intensity) ? raw.intensity : null,
  };
}

/**
 * Normaliza e valida um objeto de sessão carregado do localStorage para evitar
 * exceções em caso de dados antigos, parciais ou corrompidos.
 */
export function sanitizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const status = raw.status === 'running' || raw.status === 'finished' || raw.status === 'idle' ? raw.status : null;
  if (!status) return null;

  const durationMsRaw = Number(raw.durationMs);
  const durationMs =
    Number.isFinite(durationMsRaw) && durationMsRaw >= 5000 && durationMsRaw <= 3600000
      ? durationMsRaw
      : DEFAULT_DURATION_MS;

  const sessionStartTs =
    raw.sessionStartTs !== null && raw.sessionStartTs !== undefined && Number.isFinite(Number(raw.sessionStartTs))
      ? Number(raw.sessionStartTs)
      : null;

  if ((status === 'running' || status === 'finished') && sessionStartTs === null) {
    return null;
  }

  const sessionEndTs =
    raw.sessionEndTs !== null && raw.sessionEndTs !== undefined && Number.isFinite(Number(raw.sessionEndTs))
      ? Number(raw.sessionEndTs)
      : status === 'finished' && sessionStartTs !== null
      ? sessionStartTs + durationMs
      : null;

  const contractionsList = Array.isArray(raw.contractions)
    ? raw.contractions.map((c) => sanitizeContraction(c, sessionStartTs)).filter(Boolean)
    : [];

  let activeContraction = null;
  if (status === 'running' && raw.activeContraction && typeof raw.activeContraction === 'object') {
    const aStart = Number(raw.activeContraction.startTs);
    if (Number.isFinite(aStart) && aStart >= 0) {
      activeContraction = {
        id:
          typeof raw.activeContraction.id === 'string' && raw.activeContraction.id
            ? raw.activeContraction.id
            : `c_${aStart.toString(36)}`,
        startTs: aStart,
        intensity: isValidIntensity(raw.activeContraction.intensity) ? raw.activeContraction.intensity : null,
      };
    }
  }

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `du_${(sessionStartTs ?? Date.now()).toString(36)}`,
    status,
    sessionStartTs,
    sessionEndTs,
    durationMs,
    endedEarly: Boolean(raw.endedEarly),
    patientLabel: typeof raw.patientLabel === 'string' ? raw.patientLabel : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    activeContraction,
    contractions: recomputeSequences(contractionsList, sessionStartTs),
    savedAt: Number.isFinite(Number(raw.savedAt)) ? Number(raw.savedAt) : null,
  };
}

function readJson(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeKey(key) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // ignora
  }
}

export function loadHistory() {
  const data = readJson(KEY_HISTORY, []);
  if (!Array.isArray(data)) return [];
  return data.map(sanitizeSession).filter(Boolean);
}

/**
 * Insere ou atualiza um registro pelo `id`. Em caso de falha de escrita no
 * localStorage, preserva e retorna o histórico anterior intacto.
 */
export function saveHistoryEntry(entry) {
  const history = loadHistory();
  const normalized = {
    ...entry,
    savedAt: entry.savedAt || Date.now(),
  };
  const existingIdx = history.findIndex((item) => item.id === normalized.id);
  let next;
  if (existingIdx >= 0) {
    next = [...history];
    next[existingIdx] = normalized;
  } else {
    next = [normalized, ...history];
  }
  const ok = writeJson(KEY_HISTORY, next);
  return { ok, history: ok ? next : history, entry: ok ? normalized : entry };
}

export function deleteHistoryEntry(id) {
  const prev = loadHistory();
  const next = prev.filter((item) => item.id !== id);
  const ok = writeJson(KEY_HISTORY, next);
  return { ok, history: ok ? next : prev };
}

export function clearHistory() {
  removeKey(KEY_HISTORY);
  return [];
}

export function saveActiveSession(state) {
  if (!state || state.status === 'idle') {
    removeKey(KEY_ACTIVE);
    return true;
  }
  return writeJson(KEY_ACTIVE, state);
}

export function loadActiveSession() {
  const raw = readJson(KEY_ACTIVE, null);
  return sanitizeSession(raw);
}

export function clearActiveSession() {
  removeKey(KEY_ACTIVE);
}

export function loadPrefs() {
  const stored = readJson(KEY_PREFS, {});
  const safe = stored && typeof stored === 'object' ? stored : {};
  return {
    soundEnabled: typeof safe.soundEnabled === 'boolean' ? safe.soundEnabled : DEFAULT_PREFS.soundEnabled,
    theme: safe.theme === 'dark' ? 'dark' : 'light',
    reportMode: safe.reportMode === 'short' ? 'short' : 'full',
  };
}

export function savePrefs(partial) {
  const next = { ...loadPrefs(), ...partial };
  writeJson(KEY_PREFS, next);
  return next;
}

function escapeCsvCell(value) {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/[;"\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildHistoryTxt(history) {
  if (!history || history.length === 0) {
    return 'Histórico de Dinâmica Uterina vazio.\n';
  }
  const divider = '\n' + '─'.repeat(44) + '\n\n';
  const header = `HISTÓRICO DE DINÂMICA UTERINA\nRegistros: ${history.length}\nExportado em: ${formatLocalDate(Date.now())} ${formatLocalTime(Date.now())}\n${'='.repeat(44)}\n\n`;
  return header + history.map((entry) => formatEvolutionReport(entry, 'full')).join(divider) + '\n';
}

export function buildHistoryCsv(history) {
  const BOM = '\uFEFF';
  const headers = [
    'Data',
    'Hora Início',
    'Hora Fim',
    'Identificação',
    'Duração Avaliada (s)',
    'Contrações',
    'Duração Média (s)',
    'Intervalo Médio Início-Início (s)',
    'Repouso Médio (s)',
    'Intensidade',
    'Detalhes',
    'Observações',
  ];

  const rows = [headers.join(';')];
  for (const entry of history || []) {
    const startTs = entry.sessionStartTs ?? Date.now();
    const endTs = entry.sessionEndTs ?? startTs + (entry.durationMs || 600000);
    const stats = computeStats(entry);
    const details = (entry.contractions || [])
      .map((c) => {
        const iLabel = c.intensity ? INTENSITY_LABELS[c.intensity] : 'N/I';
        return `#${c.index}:${c.durationSec}s(${iLabel})`;
      })
      .join(' | ');

    rows.push(
      [
        formatLocalDate(startTs),
        formatLocalTime(startTs),
        formatLocalTime(endTs),
        entry.patientLabel || '',
        stats.observedSec,
        stats.count,
        stats.avgDurationSec ?? '',
        stats.avgIntervalSec ?? '',
        stats.avgRestSec ?? '',
        stats.intensitySummary === '—' ? 'Ausente' : stats.intensitySummary,
        details,
        entry.notes || '',
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  }
  return BOM + rows.join('\r\n') + '\r\n';
}

export async function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const isIOSStandalone =
    typeof window !== 'undefined' &&
    (window.navigator?.standalone === true ||
      ((/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
        window.matchMedia?.('(display-mode: standalone)').matches));

  // No modo Tela de Início do iOS, compartilhar o arquivo evita travar a webview em blob: URL
  if (isIOSStandalone && typeof File === 'function' && typeof navigator.share === 'function') {
    try {
      const file = new File([content], filename, { type: mimeType });
      if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return { status: 'shared' };
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { status: 'cancelled' };
      }
      // Cai para download padrão abaixo
    }
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Mantém a URL tempo suficiente para confirmação de download no Safari iOS
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { status: 'downloaded' };
}
