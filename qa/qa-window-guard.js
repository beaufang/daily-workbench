(function () {
  const win = require('@electron/remote').getCurrentWindow();
  const names = ['focus', 'show', 'moveTop', 'setAlwaysOnTop'];
  for (const name of names) { try { delete win[name]; } catch (error) {} }
  const original = { setAlwaysOnTop: win.setAlwaysOnTop.bind(win) };
  const previous = globalThis.qaWindowState;
  const sessionId = globalThis.qaSessionContext?.id;
  const sameSession = !!sessionId && previous?.sessionId === sessionId;
  const wasOnTop = win.isAlwaysOnTop();
  let alwaysOnTopClearFailed = false;
  if (wasOnTop) {
    try { original.setAlwaysOnTop(false); } catch (error) { alwaysOnTopClearFailed = true; }
  }
  const state = {
    sessionId,
    minimized: sameSession ? previous.minimized : win.isMinimized(),
    onTop: sameSession ? previous.onTop : wasOnTop,
    clearedAlwaysOnTop: wasOnTop && !alwaysOnTopClearFailed,
    alwaysOnTopClearFailed,
    blocked: sameSession ? previous.blocked : [],
    restore() {
      try {
        if (this.minimized && !win.isMinimized()) win.minimize();
        if (!this.onTop && win.isAlwaysOnTop()) original.setAlwaysOnTop(false);
      } catch (error) {}
    },
  };
  globalThis.qaWindowState = state;
  for (const name of ['focus', 'show', 'moveTop']) {
    win[name] = () => { state.blocked.push(name); };
  }
  win.setAlwaysOnTop = value => {
    if (value === false) return original.setAlwaysOnTop(false);
    state.blocked.push('setAlwaysOnTop');
  };
})();
