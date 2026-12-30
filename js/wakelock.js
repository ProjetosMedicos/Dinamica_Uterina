/**
 * Gerenciador de Screen Wake Lock API com reativação automática em visibilitychange
 * e fallback de vídeo MP4 mudo/inline para Safari no iOS (inclusive modo Tela de Início).
 */

export function createWakeLockManager({ videoEl, onStatusChange } = {}) {
  let sentinel = null;
  let wantActive = false;
  let mode = 'inactive'; // 'inactive' | 'native' | 'fallback' | 'unsupported'
  let acquiring = false;

  const hasNative = typeof navigator !== 'undefined' && 'wakeLock' in navigator && typeof navigator.wakeLock?.request === 'function';
  const isIOSStandalone =
    typeof window !== 'undefined' &&
    (window.navigator?.standalone === true ||
      (/iPad|iPhone|iPod/.test(navigator.userAgent) && window.matchMedia?.('(display-mode: standalone)').matches));

  function setMode(next) {
    if (mode !== next) {
      mode = next;
      if (typeof onStatusChange === 'function') {
        onStatusChange(mode);
      }
    }
  }

  function startFallbackVideoSync() {
    if (!videoEl) return false;
    try {
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.loop = true;
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Pode falhar se chamado fora de gesto do usuário ou economia de energia extrema
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  function stopFallbackVideo() {
    if (!videoEl) return;
    try {
      videoEl.pause();
      if (videoEl.readyState > 0) {
        videoEl.currentTime = 0;
      }
    } catch {
      // ignora
    }
  }

  async function requestNative() {
    if (!hasNative) return false;
    if (sentinel && !sentinel.released) return true;
    try {
      const nextSentinel = await navigator.wakeLock.request('screen');
      if (!wantActive) {
        await nextSentinel.release().catch(() => {});
        return false;
      }
      sentinel = nextSentinel;
      sentinel.addEventListener('release', () => {
        if (sentinel === nextSentinel) {
          sentinel = null;
        }
        if (wantActive && document.visibilityState === 'visible') {
          if (isIOSStandalone) {
            setMode('fallback');
          } else {
            // Tenta manter fallback se SO liberou nativo
            setMode(startFallbackVideoSync() ? 'fallback' : 'inactive');
          }
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Deve ser chamado diretamente dentro de um manipulador de toque/clique do usuário
   * para satisfazer as políticas de autoplay do Safari no iOS.
   */
  async function acquire() {
    wantActive = true;
    if (acquiring) return mode;
    acquiring = true;

    try {
      // Em iOS sem suporte nativo ou em modo Tela de Início (standalone),
      // dispara o vídeo inline de forma síncrona ainda dentro do gesto do usuário.
      if (!hasNative || isIOSStandalone) {
        startFallbackVideoSync();
      }

      if (hasNative) {
        const ok = await requestNative();
        if (ok) {
          // No iOS standalone, manter também o vídeo mudo ativo evita bugs conhecidos
          // onde a Wake Lock nativa libera silenciosamente em alguns modelos/iOS.
          if (!isIOSStandalone) {
            stopFallbackVideo();
            setMode('native');
          } else {
            setMode('native');
          }
          return mode;
        }
      }

      if (videoEl && startFallbackVideoSync()) {
        setMode('fallback');
      } else {
        setMode('unsupported');
      }
      return mode;
    } finally {
      acquiring = false;
    }
  }

  async function release() {
    wantActive = false;
    if (sentinel) {
      const old = sentinel;
      sentinel = null;
      await old.release().catch(() => {});
    }
    stopFallbackVideo();
    setMode('inactive');
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'visible' && wantActive) {
      if (hasNative && (!sentinel || sentinel.released)) {
        requestNative().then((ok) => {
          if (!wantActive) return;
          if (ok) {
            setMode('native');
            if (isIOSStandalone) {
              startFallbackVideoSync();
            }
          } else if (startFallbackVideoSync()) {
            setMode('fallback');
          } else {
            setMode('unsupported');
          }
        });
      } else if (mode === 'fallback' || isIOSStandalone) {
        startFallbackVideoSync();
      }
    }
  }

  function handlePageShow() {
    handleVisibilityChange();
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pageshow', handlePageShow);
  }

  function destroy() {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pageshow', handlePageShow);
    }
    release();
  }

  return {
    acquire,
    release,
    destroy,
    getMode: () => mode,
    isWantingActive: () => wantActive,
  };
}
