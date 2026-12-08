let idleViewportHeight = 0;

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'file'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

/**
 * Keeps `--app-h`, `--app-top`, `--kb-offset`, and `data-kb-open` synced to
 * `window.visualViewport` while the software keyboard is open with a focused input.
 * Compares against the idle baseline height so iOS `interactive-widget=resizes-content`
 * or delayed keyboard animations never leave `data-kb-open="false"` behind the keyboard.
 */
export function syncViewportHeight(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const vv = window.visualViewport;
  const layoutH = window.innerHeight || document.documentElement.clientHeight || 0;
  const visibleH = vv && vv.height > 0 ? Math.round(vv.height) : layoutH;
  const offsetTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
  const editableFocused = isEditableElement(document.activeElement);

  // Record full idle screen height whenever no input is focused
  if (!editableFocused && layoutH > 0) {
    idleViewportHeight = Math.max(layoutH, visibleH);
  }
  const referenceH = Math.max(layoutH, idleViewportHeight);
  const kbOpen = Boolean(
    editableFocused &&
      visibleH > 0 &&
      referenceH > 0 &&
      referenceH - visibleH > 120,
  );

  if (kbOpen && visibleH > 0) {
    const kbOffset = Math.max(0, Math.round(layoutH - offsetTop - visibleH));
    document.documentElement.style.setProperty('--app-h', `${visibleH}px`);
    document.documentElement.style.setProperty('--app-top', `${offsetTop}px`);
    document.documentElement.style.setProperty('--kb-offset', `${kbOffset}px`);
  } else {
    document.documentElement.style.removeProperty('--app-h');
    document.documentElement.style.removeProperty('--app-top');
    document.documentElement.style.removeProperty('--kb-offset');
  }
  document.documentElement.dataset.kbOpen = kbOpen ? 'true' : 'false';

  const activeInDialog =
    document.activeElement instanceof Element &&
    Boolean(document.activeElement.closest('[role="dialog"]'));

  if (
    !activeInDialog &&
    (window.scrollY !== 0 || window.scrollX !== 0 || kbOpen)
  ) {
    window.scrollTo(0, 0);
  }
}

export function bindViewportHeightSync(): () => void {
  syncViewportHeight();
  const rafId = window.requestAnimationFrame(syncViewportHeight);
  let focusRafId = 0;
  const focusTimers: number[] = [];

  const clearFocusTimers = () => {
    while (focusTimers.length > 0) {
      const id = focusTimers.pop();
      if (id !== undefined) window.clearTimeout(id);
    }
  };

  const onUpdate = () => {
    syncViewportHeight();
  };

  const onOrientation = () => {
    idleViewportHeight = 0;
    syncViewportHeight();
  };

  const onFocusTransition = () => {
    syncViewportHeight();
    window.cancelAnimationFrame(focusRafId);
    clearFocusTimers();
    focusRafId = window.requestAnimationFrame(syncViewportHeight);
    focusTimers.push(
      window.setTimeout(syncViewportHeight, 100),
      window.setTimeout(syncViewportHeight, 300),
      window.setTimeout(syncViewportHeight, 550),
      window.setTimeout(syncViewportHeight, 850),
    );
  };

  window.addEventListener('resize', onUpdate, { passive: true });
  window.addEventListener('scroll', onUpdate, { passive: true });
  window.addEventListener('orientationchange', onOrientation, { passive: true });
  window.addEventListener('pageshow', onUpdate, { passive: true });
  document.addEventListener('visibilitychange', onUpdate, { passive: true });
  document.addEventListener('focusin', onFocusTransition, { passive: true });
  document.addEventListener('focusout', onFocusTransition, { passive: true });
  window.visualViewport?.addEventListener('resize', onUpdate, { passive: true });
  window.visualViewport?.addEventListener('scroll', onUpdate, { passive: true });

  return () => {
    window.cancelAnimationFrame(rafId);
    window.cancelAnimationFrame(focusRafId);
    clearFocusTimers();
    window.removeEventListener('resize', onUpdate);
    window.removeEventListener('scroll', onUpdate);
    window.removeEventListener('orientationchange', onOrientation);
    window.removeEventListener('pageshow', onUpdate);
    document.removeEventListener('visibilitychange', onUpdate);
    document.removeEventListener('focusin', onFocusTransition);
    document.removeEventListener('focusout', onFocusTransition);
    window.visualViewport?.removeEventListener('resize', onUpdate);
    window.visualViewport?.removeEventListener('scroll', onUpdate);
  };
}
