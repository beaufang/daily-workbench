import type { App, FileSystemAdapter } from 'obsidian';
import { render } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';

declare const app: App;
declare const qaExpectedVault: string;

function Counter({ label, target, onSignal }: { label: string; target: Window; onSignal: () => void }) {
  const [count, setCount] = useState(0);
  useLayoutEffect(() => {
    const listener = () => onSignal();
    target.addEventListener('qa-preact-signal', listener);
    return () => target.removeEventListener('qa-preact-signal', listener);
  }, [target, onSignal]);
  return <button type="button" onClick={() => setCount(n => n + 1)}>{label} {count}</button>;
}

export async function run() {
  const adapter = app.vault.adapter as FileSystemAdapter;
  if (adapter.getBasePath().replaceAll('\\', '/') !== qaExpectedVault) throw Error('Refusing non-QA vault');
  const results: string[] = [];
  function check(condition: unknown, name: string): asserts condition {
    if (!condition) throw Error(name);
    results.push(name);
  }
  for (const mode of ['tab', 'window'] as const) {
    const leaf = app.workspace.getLeaf(mode);
    let detached = false;
    try {
      await leaf.setViewState({ type: 'daily-workbench', active: false });
      await leaf.loadIfDeferred();
      const view = leaf.view;
      check(view.getViewType() === 'daily-workbench', mode + ' workbench loaded');
      const root = view.containerEl.createDiv();
      root.hidden = true;
      const target = root.ownerDocument.defaultView;
      check(target && (target === window) === (mode === 'tab'), mode + ' owner window');
      let signals = 0;
      const receive = () => { signals++; };
      const signal = () => target.dispatchEvent(new target.Event('qa-preact-signal'));
      let disposed = false;
      view.register(() => {
        render(null, root);
        root.remove();
        disposed = true;
      });
      const cycles = 100;
      for (let i = 0; i < cycles; i++) {
        render(<Counter label="before" target={target} onSignal={receive} />, root);
        const button = root.querySelector('button');
        if (!button || button.textContent !== 'before 0' || !button.instanceOf(target.HTMLButtonElement)) throw Error(mode + ' mount');
        button.click();
        await Promise.resolve();
        render(<Counter label="after" target={target} onSignal={receive} />, root);
        if (root.firstChild !== button || root.textContent !== 'after 1') throw Error(mode + ' update');
        signal();
        if (signals !== i + 1) throw Error(mode + ' duplicate or missed signal');
        if (i + 1 < cycles) {
          render(null, root);
          signal();
          if (root.childNodes.length || signals !== i + 1) throw Error(mode + ' stale listener');
        }
      }
      check(signals === cycles, mode + ' ' + cycles + ' mount/update cycles');
      leaf.detach();
      detached = true;
      for (let i = 0; !disposed && i < 100; i++) await new Promise(resolve => window.setTimeout(resolve, 20));
      check(disposed && !root.childNodes.length && !root.isConnected, mode + ' view unload');
      if (!target.closed) signal();
      check(signals === cycles, mode + ' cleanup');
    } finally {
      if (!detached) leaf.detach();
    }
  }
  return { passed: results.length, results };
}
