/*
 * 매일 한자 — 태블릿·휴대폰에 앱으로 설치하기 (크롬)
 *
 * 크롬이 '설치할 수 있다'고 알려 주면(beforeinstallprompt) 위쪽에 '📲 앱 설치' 단추를 보여 주고,
 * 누르면 크롬의 설치 창을 띄워요. 설치한 앱으로 열면 단추는 숨겨요.
 * 설정 화면에서도 window.Install로 같은 일을 해요.
 */
(() => {
  'use strict';
  let deferred = null;
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const listeners = [];
  const changed = () => {
    const b = document.getElementById('install');
    if (b) b.hidden = !deferred || standalone();
    listeners.forEach((f) => { try { f(); } catch (e) { /* 무시 */ } });
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // 크롬의 작은 안내 대신 우리 단추로 설치해요
    deferred = e;
    changed();
  });
  window.addEventListener('appinstalled', () => { deferred = null; changed(); });

  async function prompt() {
    if (!deferred) return false;
    const e = deferred;
    deferred = null;
    e.prompt();
    const r = await e.userChoice.catch(() => null);
    changed();
    return !!(r && r.outcome === 'accepted');
  }

  window.Install = {
    can: () => !!deferred && !standalone(),
    installed: standalone,
    prompt,
    onChange: (f) => listeners.push(f),
  };

  document.addEventListener('DOMContentLoaded', () => {
    const b = document.getElementById('install');
    if (b) b.addEventListener('click', prompt);
    changed();
  });

  // 서비스 워커: 설치할 수 있게 하고, 인터넷이 끊겨도 앱이 열리게 해요 (http·https에서만)
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch((e) => console.warn('서비스 워커를 등록하지 못했어요', e)); });
  }
})();
