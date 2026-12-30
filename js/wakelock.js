/**
 * Gerenciador de Screen Wake Lock API com reativação automática em visibilitychange
 * e fallback de vídeo MP4 mudo/inline para Safari no iOS/iPadOS (inclusive Tela de Início).
 */

export function createWakeLockManager({ videoEl, onStatusChange } = {}) {
  let sentinel = null;
  let wantActive = false;
  let mode = 'inactive'; // 'inactive' | 'native' | 'fallback' | 'unsupported'
  let acquiring = false;
  let fallbackPlaying = false;

  const hasNative =
    typeof navigator !== 'undefined' &&
    'wakeLock' in navigator &&
    typeof navigator.wakeLock?.request === 'function';

  const isIOSDevice =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  const isIOSStandalone =
    typeof window !== 'undefined' &&
    isIOSDevice &&
    (window.navigator?.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)').matches);

  function setMode(next) {
    if (mode !== next) {
      mode = next;
      if (typeof onStatusChange === 'function') {
        onStatusChange(mode);
      }
    }
  }

  function handleVideoPause() {
    fallbackPlaying = false;
    if (
      wantActive &&
      document.visibilityState === 'visible' &&
      (!sentinel || sentinel.released) &&
      mode === 'fallback'
    ) {
      // Vídeo pausado externamente pelo SO (ex.: Economia de Energia / retorno sem gesto)
      setMode('unsupported');
    }
  }

  if (videoEl) {
    videoEl.addEventListener('pause', handleVideoPause);
  }

  /**
   * Inicia reprodução inline do vídeo mudo de forma síncrona (preserva o gesto do usuário no Safari)
   * e só confirma modo 'fallback' após a Promise de play() resolver com sucesso.
   */
  function startFallbackVideo() {
    if (!videoEl) return Promise.resolve(false);
    try {
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.setAttribute('webkit-playsinline', '');
      videoEl.loop = true;
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        return playPromise
          .then(() => {
            if (!wantActive) {
              stopFallbackVideo();
              return false;
            }
            fallbackPlaying = true;
            return true;
          })
          .catch(() => {
            fallbackPlaying = false;
            return false;
          });
      }
      fallbackPlaying = !videoEl.paused;
      return Promise.resolve(fallbackPlaying);
    } catch {
      fallbackPlaying = false;
      return Promise.resolve(false);
    }
  }

  function stopFallbackVideo() {
    fallbackPlaying = false;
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
          if (fallbackPlaying) {
            setMode('fallback');
          } else {
            startFallbackVideo().then((ok) => {
              if (!wantActive || (sentinel && !sentinel.released)) return;
              setMode(ok ? 'fallback' : 'unsupported');
            });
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
      // Em dispositivos sem suporte nativo ou em modo Tela de Início (iOS/iPadOS),
      // dispara play() de forma síncrona ainda dentro do gesto do usuário.
      let fallbackPromise = null;
      if (!hasNative || isIOSStandalone || isIOSDevice) {
        fallbackPromise = startFallbackVideo();
      }

      if (hasNative) {
        const nativeOk = await requestNative();
        if (!wantActive) return mode;
        if (nativeOk) {
          if (!isIOSStandalone) {
            stopFallbackVideo();
          }
          setMode('native');
          return mode;
        }
      }

      const fallbackOk = fallbackPromise ? await fallbackPromise : await startFallbackVideo();
      if (!wantActive) return mode;

      setMode(fallbackOk ? 'fallback' : 'unsupported');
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
              startFallbackVideo();
            }
          } else {
            startFallbackVideo().then((fbOk) => {
              if (!wantActive || (sentinel && !sentinel.released)) return;
              setMode(fbOk ? 'fallback' : 'unsupported');
            });
          }
        });
      } else if (mode === 'fallback' || isIOSStandalone || mode === 'unsupported') {
        startFallbackVideo().then((fbOk) => {
          if (!wantActive || (sentinel && !sentinel.released)) return;
          setMode(fbOk ? 'fallback' : 'unsupported');
        });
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
    if (videoEl) {
      videoEl.removeEventListener('pause', handleVideoPause);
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
