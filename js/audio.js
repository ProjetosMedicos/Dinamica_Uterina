/**
 * Aviso sonoro discreto via Web Audio API para o término dos 10 minutos.
 * Não depende de arquivos MP3/WAV externos e trata os estados 'suspended',
 * 'interrupted' e 'closed' do Safari no iOS.
 */

export function createAudioManager({ initialEnabled = true } = {}) {
  let ctx = null;
  let enabled = Boolean(initialEnabled);
  let unlocked = false;

  function ensureContext() {
    if (ctx && ctx.state === 'closed') {
      ctx = null;
      unlocked = false;
    }
    if (ctx) return ctx;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
    } catch {
      ctx = null;
    }
    return ctx;
  }

  /**
   * Desbloqueia e reativa o AudioContext no toque do usuário (inclusive após 'interrupted' no iOS).
   */
  function unlock() {
    const audioCtx = ensureContext();
    if (!audioCtx) return false;

    try {
      if (audioCtx.state !== 'running') {
        audioCtx.resume().catch(() => {});
      }
      if (!unlocked || audioCtx.state !== 'running') {
        const buffer = audioCtx.createBuffer(1, 1, 22050);
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(audioCtx.destination);
        source.start(0);
        unlocked = true;
      }
      return true;
    } catch {
      return false;
    }
  }

  function scheduleTone(audioCtx, freq, startTime, duration, peakGain = 0.16) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function scheduleChimeSequence(audioCtx) {
    const t0 = audioCtx.currentTime + 0.02;
    // Primeiro par suave (D5 -> A5)
    scheduleTone(audioCtx, 587.33, t0, 0.45, 0.14);
    scheduleTone(audioCtx, 880.0, t0 + 0.18, 0.65, 0.16);
    // Repetição discreta
    scheduleTone(audioCtx, 587.33, t0 + 0.95, 0.42, 0.11);
    scheduleTone(audioCtx, 880.0, t0 + 1.13, 0.7, 0.13);
  }

  /**
   * Toca um aviso suave de dois tons (D5 -> A5) apropriado para sala de parto.
   */
  function playCompletionChime({ force = false } = {}) {
    if (!enabled && !force) return false;

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([120, 80, 120]);
      } catch {
        // iOS Safari não suporta vibrate; ignora silenciosamente
      }
    }

    const audioCtx = ensureContext();
    if (!audioCtx) return false;

    try {
      if (audioCtx.state === 'running') {
        scheduleChimeSequence(audioCtx);
        return true;
      }

      const resumePromise = audioCtx.resume();
      if (resumePromise && typeof resumePromise.then === 'function') {
        resumePromise
          .then(() => {
            if (audioCtx.state === 'running') {
              scheduleChimeSequence(audioCtx);
            }
          })
          .catch(() => {});
        return true;
      }

      scheduleChimeSequence(audioCtx);
      return true;
    } catch {
      return false;
    }
  }

  return {
    unlock,
    playCompletionChime,
    isEnabled: () => enabled,
    setEnabled(next) {
      enabled = Boolean(next);
    },
  };
}
