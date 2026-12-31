import { machines } from '../data/machines';
const { page, ga } = document.documentElement.dataset;
const key = 'overslot-analytics-v1';
const entryKey = 'overslot-pending-entry-v1';
let active = false;
function stored() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function origin() {
  const via = new URLSearchParams(location.search).get('from');
  if (via === 'app' || via === 'social') return via;
  if (!document.referrer) return 'unknown';
  const ref = new URL(document.referrer);
  if (ref.origin === location.origin) return 'internal';
  if (/(^|\.)(google\.com|google\.co\.jp|yahoo\.co\.jp|bing\.com)$/.test(ref.hostname)) return 'search';
  if (/(^|\.)(t\.co|x\.com|youtube\.com|instagram\.com)$/.test(ref.hostname)) return 'social';
  return 'other';
}
// 同意待ちの間だけ、同じタブで入口の分類を引き継ぐ。URLや入力・操作履歴は保存しない。
type Entry = { source: string; entry_route: string };
function rememberEntry() {
  const source = origin();
  if (!page || source === 'internal') return;
  try {
    if (source === 'unknown') {
      sessionStorage.removeItem(entryKey);
      return;
    }
    sessionStorage.setItem(
      entryKey,
      JSON.stringify({ source, entry_route: page, expires: Date.now() + 30 * 60_000 }),
    );
  } catch {
    // ストレージが使えなくてもツールと同意操作は継続できる。
  }
}
function takeEntry(): Entry | undefined {
  try {
    const raw = sessionStorage.getItem(entryKey);
    sessionStorage.removeItem(entryKey);
    if (!raw) return;
    const entry = JSON.parse(raw);
    if (
      entry?.expires > Date.now() &&
      ['search', 'social', 'app', 'other'].includes(entry.source) &&
      (['home', 'terms', 'privacy', '404'].includes(entry.entry_route) ||
        machines.some((machine) => machine.slug === entry.entry_route))
    )
      return { source: entry.source, entry_route: entry.entry_route };
  } catch {
    // 破損した値や期限切れの値は使わない。
  }
}
function selectedMachine() {
  const slug = document.querySelector<HTMLElement>('#machine')?.dataset.machine;
  return machines.find((machine) => machine.slug === slug)?.slug ?? 'none';
}
function enable(newConsent = false) {
  if (!ga || active) return;
  active = true;
  let last = newConsent ? 'unknown' : 'direct';
  const dataLayer = (window.dataLayer = window.dataLayer || []);
  function gtag(..._args: unknown[]) {
    dataLayer.push(arguments);
  }
  const safe = {
    page_location: location.origin + location.pathname,
    page_referrer: '',
    send_page_view: false,
  };
  gtag('js', new Date());
  gtag('config', ga, safe);
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ga;
  document.head.append(script);
  const send = (action: string, fields: Record<string, string | undefined> = {}) =>
    gtag('event', action, { ...safe, route: page, ...fields });
  send('page_view');
  const source = origin();
  const entry = takeEntry();
  if (source !== 'internal') send('landing_view', { source, entry_route: page });
  else if (newConsent) send('landing_view', entry ?? { source: 'unknown', entry_route: 'unknown' });

  // 同意前の入力や復元は対象外。同意後の最初の有効な変更から判定する。
  let measured = false;
  let timer: number | undefined;
  function cancelPending() {
    window.clearTimeout(timer);
    timer = undefined;
  }
  function record() {
    if (timer === undefined) return;
    cancelPending();
    measured = true;
    last = 'manual';
    send('estimate_complete', { input_mode: last, machine: selectedMachine() });
  }
  document.addEventListener('estimate-input', () => {
    cancelPending();
    if (!measured && document.querySelector('.output[data-ready="true"]')) {
      timer = window.setTimeout(record, 600);
    }
  });
  document.addEventListener('estimate-reset', () => {
    cancelPending();
    measured = false;
    last = 'direct';
  });
  document.addEventListener(
    'click',
    (event) => {
      if ((event.target as Element).closest('.app-info:not([open]) > summary, [data-store], [data-demo]'))
        record();
    },
    true,
  );
  const appInfo = document.querySelector<HTMLDetailsElement>('.app-info');
  let opened = false;
  appInfo?.addEventListener('toggle', () => {
    if (!appInfo.open || opened) return;
    opened = true;
    send('app_info_open', { machine: selectedMachine(), preceding_action: last });
  });
  document.addEventListener('click', (e) => {
    const link = (e.target as Element).closest<HTMLElement>('[data-store],[data-demo]');
    if (link?.dataset.store) {
      send('store_click', {
        store: link.dataset.store,
        placement: link.dataset.placement,
        preceding_action: last,
        machine: selectedMachine(),
      });
    }
    if (link?.dataset.demo) {
      last = 'demo';
      send('demo_view', { screen: link.dataset.demo, machine: selectedMachine() });
    }
  });
}
declare global {
  interface Window {
    dataLayer?: IArguments[];
  }
}
const panel = document.querySelector<HTMLElement>('#consent');
if (ga && panel && location.origin === document.documentElement.dataset.origin) {
  // Keep the choice in the page flow so that it never covers the form or results.
  document.querySelector('.tool')?.after(panel);
  const value = stored();
  if (value === 'yes') enable();
  else if (value === 'no') takeEntry();
  else {
    rememberEntry();
    panel.hidden = false;
  }
  const settings = document.querySelector<HTMLButtonElement>('.privacy-settings')!;
  settings.hidden = false;
  settings.onclick = () => {
    panel.hidden = false;
    panel.querySelector('button')?.focus();
  };
  panel.querySelectorAll<HTMLButtonElement>('button').forEach(
    (b) =>
      (b.onclick = () => {
        const choice = b.dataset.choice!;
        try {
          localStorage.setItem(key, choice);
        } catch {
          /* Session only */
        }
        panel.hidden = true;
        if (choice === 'yes') enable(true);
        else {
          takeEntry();
          if (active) location.reload();
        }
      }),
  );
}
export {};
