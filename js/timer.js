/**
 * Motor de cronometragem baseado em timestamps absolutos (Date.now()).
 * Garante precisão dos 10 minutos e da duração de cada contração mesmo se
 * o navegador/app for minimizado ou o iPhone bloquear a tela.
 */

export const DEFAULT_DURATION_MS = 10 * 60 * 1000; // 600.000 ms (10 min)

export const INTENSITY_LABELS = {
  fraca: 'Fraca',
  moderada: 'Moderada',
  forte: 'Forte',
};

export const INTENSITY_PLUS = {
  fraca: '+',
  moderada: '++',
  forte: '+++',
};

export function createId(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function createInitialState(durationMs = DEFAULT_DURATION_MS) {
  return {
    id: createId('du'),
    status: 'idle', // 'idle' | 'running' | 'finished'
    sessionStartTs: null,
    sessionEndTs: null,
    durationMs,
    endedEarly: false,
    patientLabel: '',
    notes: '',
    activeContraction: null,
    contractions: [],
    savedAt: null,
  };
}

/**
 * Recalcula índice sequencial (1-based) e intervalo em segundos
 * entre o início de uma contração e o início da anterior.
 */
export function recomputeSequences(contractions) {
  const sorted = [...contractions].sort((a, b) => a.startTs - b.startTs);
  return sorted.map((item, idx) => {
    const intervalSec =
      idx === 0
        ? null
        : Math.max(1, Math.round((item.startTs - sorted[idx - 1].startTs) / 1000));
    return {
      ...item,
      index: idx + 1,
      intervalSec,
    };
  });
}

export function startSession(state, now = Date.now()) {
  const durationMs =
    Number.isFinite(state?.durationMs) && state.durationMs > 0
      ? state.durationMs
      : DEFAULT_DURATION_MS;

  return {
    id: createId('du'),
    status: 'running',
    sessionStartTs: now,
    sessionEndTs: null,
    durationMs,
    endedEarly: false,
    patientLabel: (state?.patientLabel || '').trim(),
    notes: '',
    activeContraction: null,
    contractions: [],
    savedAt: null,
  };
}

export function startContraction(state, now = Date.now()) {
  if (state.status !== 'running' || state.activeContraction) {
    return state;
  }
  const maxEnd = state.sessionStartTs + state.durationMs;
  if (now >= maxEnd) {
    return finishSession(state, maxEnd, false);
  }
  const lastStartTs =
    state.contractions.length > 0
      ? Math.max(...state.contractions.map((c) => c.startTs))
      : state.sessionStartTs;
  const clampedStartTs = Math.max(state.sessionStartTs, lastStartTs, now);

  return {
    ...state,
    activeContraction: {
      id: createId('c'),
      startTs: clampedStartTs,
      intensity: null,
    },
  };
}

export function setActiveIntensity(state, intensity) {
  if (!state.activeContraction) {
    return state;
  }
  const valid = intensity === 'fraca' || intensity === 'moderada' || intensity === 'forte' ? intensity : null;
  return {
    ...state,
    activeContraction: {
      ...state.activeContraction,
      intensity: valid,
    },
  };
}

function buildClosedContraction(active, endTs, sessionStartTs) {
  const safeEnd = Math.max(active.startTs, endTs);
  const durationSec = Math.max(1, Math.round((safeEnd - active.startTs) / 1000));
  const offsetSec = Math.max(0, Math.round((active.startTs - sessionStartTs) / 1000));
  return {
    id: active.id,
    index: 0,
    startTs: active.startTs,
    endTs: safeEnd,
    durationSec,
    intervalSec: null,
    offsetSec,
    intensity: active.intensity || null,
  };
}

export function stopContraction(state, now = Date.now()) {
  if (state.status !== 'running' || !state.activeContraction) {
    return state;
  }
  const maxEnd = state.sessionStartTs + state.durationMs;
  const endTs = Math.min(now, maxEnd);
  const closed = buildClosedContraction(state.activeContraction, endTs, state.sessionStartTs);
  const contractions = recomputeSequences([...state.contractions, closed]);

  return {
    ...state,
    activeContraction: null,
    contractions,
  };
}

export function discardActiveContraction(state) {
  if (!state.activeContraction) {
    return state;
  }
  return {
    ...state,
    activeContraction: null,
  };
}

export function setContractionIntensity(state, contractionId, intensity) {
  const valid = intensity === 'fraca' || intensity === 'moderada' || intensity === 'forte' ? intensity : null;
  const contractions = state.contractions.map((c) =>
    c.id === contractionId ? { ...c, intensity: valid } : c
  );
  return {
    ...state,
    contractions,
  };
}

export function deleteContraction(state, contractionId) {
  const filtered = state.contractions.filter((c) => c.id !== contractionId);
  return {
    ...state,
    contractions: recomputeSequences(filtered),
  };
}

export function finishSession(state, now = Date.now(), endedEarly = false) {
  if (state.status !== 'running' || state.sessionStartTs === null) {
    return state;
  }
  const maxEnd = state.sessionStartTs + state.durationMs;
  const endTs = Math.max(state.sessionStartTs, Math.min(now, maxEnd));

  let contractions = state.contractions;
  if (state.activeContraction) {
    const closed = buildClosedContraction(state.activeContraction, endTs, state.sessionStartTs);
    contractions = recomputeSequences([...contractions, closed]);
  }

  return {
    ...state,
    status: 'finished',
    sessionEndTs: endTs,
    endedEarly: Boolean(endedEarly),
    activeContraction: null,
    contractions,
  };
}

export function checkExpiry(state, now = Date.now()) {
  if (state.status !== 'running' || state.sessionStartTs === null) {
    return { expired: false, state };
  }
  const maxEnd = state.sessionStartTs + state.durationMs;
  if (now >= maxEnd) {
    return {
      expired: true,
      state: finishSession(state, maxEnd, false),
    };
  }
  return { expired: false, state };
}

export function getElapsedMs(state, now = Date.now()) {
  if (state.status === 'idle' || state.sessionStartTs === null) {
    return 0;
  }
  const ref = state.status === 'finished' && state.sessionEndTs !== null ? state.sessionEndTs : now;
  return Math.max(0, Math.min(state.durationMs, ref - state.sessionStartTs));
}

export function getRemainingMs(state, now = Date.now()) {
  if (state.status === 'idle' || state.sessionStartTs === null) {
    return state.durationMs;
  }
  return Math.max(0, state.durationMs - getElapsedMs(state, now));
}

export function getActiveContractionSec(state, now = Date.now()) {
  if (!state.activeContraction) {
    return 0;
  }
  return Math.max(0, Math.floor((now - state.activeContraction.startTs) / 1000));
}

export function summarizeIntensities(contractions) {
  if (!contractions.length) {
    return '—';
  }
  const counts = { fraca: 0, moderada: 0, forte: 0, none: 0 };
  for (const c of contractions) {
    if (c.intensity && counts[c.intensity] !== undefined) {
      counts[c.intensity] += 1;
    } else {
      counts.none += 1;
    }
  }
  const present = ['fraca', 'moderada', 'forte'].filter((k) => counts[k] > 0);
  if (present.length === 0) {
    return 'Não informada';
  }
  if (present.length === 1) {
    const label = INTENSITY_LABELS[present[0]];
    return counts.none > 0 ? `${label} (${counts.none} s/ classif.)` : label;
  }
  return present
    .map((k) => `${counts[k]} ${INTENSITY_LABELS[k].toLowerCase()}${counts[k] > 1 ? 's' : ''}`)
    .concat(counts.none > 0 ? [`${counts.none} s/ classif.`] : [])
    .join(', ');
}

export function computeStats(state) {
  const contractions = state?.contractions || [];
  const count = contractions.length;
  const observedSec =
    state && state.sessionStartTs !== null && state.sessionEndTs !== null
      ? Math.max(1, Math.round((state.sessionEndTs - state.sessionStartTs) / 1000))
      : state
      ? Math.round(state.durationMs / 1000)
      : 600;

  if (count === 0) {
    return {
      count: 0,
      avgDurationSec: null,
      minDurationSec: null,
      maxDurationSec: null,
      avgIntervalSec: null,
      lastIntervalSec: null,
      intensitySummary: '—',
      observedSec,
    };
  }

  const durations = contractions.map((c) => c.durationSec);
  const minDurationSec = Math.min(...durations);
  const maxDurationSec = Math.max(...durations);
  const avgDurationSec = Math.round(durations.reduce((a, b) => a + b, 0) / count);

  const intervals = contractions
    .map((c) => c.intervalSec)
    .filter((v) => typeof v === 'number' && v > 0);

  const avgIntervalSec = intervals.length
    ? Math.round(intervals.reduce((a, b) => a + b, 0) / intervals.length)
    : null;
  const lastIntervalSec = intervals.length ? intervals[intervals.length - 1] : null;

  return {
    count,
    avgDurationSec,
    minDurationSec,
    maxDurationSec,
    avgIntervalSec,
    lastIntervalSec,
    intensitySummary: summarizeIntensities(contractions),
    observedSec,
  };
}

export function formatMMSS(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatOffsetMMSS(sec) {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationSec(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) {
    return '—';
  }
  return `${Math.round(sec)}s`;
}

export function formatIntervalSec(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) {
    return '—';
  }
  const safe = Math.round(sec);
  if (safe < 60) {
    return `${safe}s`;
  }
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}
