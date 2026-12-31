/*
 * 매일 한자 — 평일 아침 5분 한자 학습
 *
 * 학습 흐름 (에빙하우스 망각 곡선에 맞춘 반복)
 *   월~금: ① 1일 후 복습(지난 학습일의 한자 + 틀렸던 한자)
 *          ② 오늘의 한자 + 활용 어휘 뜻 연결하기
 *          ③ 짧은 글짓기
 *          ④ 확인 퀴즈(음훈 쓰기, 활용 어휘가 아닌 것 고르기) → 풀이
 *   금요일: 위 과정 + ⑤ 이번 주 한자 전체 복습(일주일 복습)
 *   급수 완료: '급수 시험' 코너에서 전체 복습 → 시험(어휘 제시, 뜻과 음 쓰기)
 *
 * 저장: 브라우저 localStorage에 이름(아이디)별로 저장하고, js/cloud.js가 Firebase와 맞춰
 *       다른 기기에서도 이어서 공부할 수 있게 합니다.
 */
(() => {
  'use strict';

  const USERS_KEY = 'everyday-hanja:users';
  const CURRENT_KEY = 'everyday-hanja:current';
  const PW_KEY = 'everyday-hanja:pw';
  const TEACHER_KEY = 'everyday-hanja:teacher';
  const stateKey = (name) => `everyday-hanja:v2:${name}`;
  const DAY = ['일', '월', '화', '수', '목', '금', '토'];
  const MAX_EXTRA_REVIEW = 2; // 매일 복습에 더하는 '틀린 한자' 최대 개수

  const $app = document.getElementById('app');

  /* ================= 날짜 ================= */
  // ?date=2026-10-02 처럼 날짜를 바꿔 미리 볼 수 있습니다(테스트용).
  function today() {
    const q = new URLSearchParams(location.search).get('date');
    if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) return parseDate(q);
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }
  function fmt(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function parseDate(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(d, n) {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  }
  function mondayOf(d) {
    const dow = d.getDay();
    return addDays(d, dow === 0 ? -6 : 1 - dow);
  }
  const isWeekday = (d) => d.getDay() >= 1 && d.getDay() <= 5;
  const koDate = (d) => `${d.getMonth() + 1}월 ${d.getDate()}일 ${DAY[d.getDay()]}요일`;
  const shortDate = (ds) => { const d = parseDate(ds); return `${d.getMonth() + 1}/${d.getDate()}(${DAY[d.getDay()]})`; };

  /* ================= 저장 (학생별) ================= */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  const cloud = window.Cloud || { on: false, pullAll: async () => false, pullOne: async () => false, onConflict() {}, onSaved() {}, changed() {}, flush() {} };
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 무시 */ } cloud.changed(k); }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } cloud.changed(k); }

  function blankState() {
    return {
      // 진행 단계: level(레벨테스트) → study(틀린 한자 학습) → exam(급수 시험) → relearn(틀린 한자 다시 보기) → exam …
      phase: 'level',
      gradeIdx: 0,     // 지금 공부하는 급수
      queue: [],       // 이번 급수에서 배울 한자(레벨테스트에서 틀린 한자)
      relearn: [],     // 급수 시험에서 틀려 다시 볼 한자
      test: null,      // 진행 중인 레벨테스트·급수 시험
      known: {},       // idx -> 레벨테스트에서 이미 알았던 날짜
      passed: {},      // 급수 id -> 통과한 날짜
      levels: {},      // 급수 id -> { date, known, total }
      learned: {},     // idx -> 배운 날짜
      order: [],       // 배운 순서
      log: {},         // 날짜 -> { newIdx, reviews, week, done, quiz, extra }
      missed: [],      // 틀린 한자(다음 복습에 다시 나옴)
      weekly: {},      // 월요일 날짜 -> 주간 복습 완료
      exams: {},       // 급수 id -> { best, last, attempts, date }
      activity: [],    // 학습 활동 누적 기록
      writings: [],    // 짧은 글짓기 { date, idx, text }
      pending: [],     // 선생님 확인을 기다리는 애매한 답 { kind, grade, idx, m, s, date }
      oldSeen: {},     // idx -> '지난 급수 복습'으로 마지막에 본 날짜
      oldReviewDate: null, // 입장 복습을 마지막으로 한 날짜 (하루 한 번)
      yReviewDate: null,   // 입장 복습에서 어제 배운 한자 복습까지 한 날짜
      time: {},        // 날짜 -> 그날 실제로 공부한 시간(초)
      retest: [],      // 급수 시험에서 틀려 재시험에 꼭 넣을 한자
      cheerDate: null, // 5분 격려를 보여 준 날짜
    };
  }
  // '다시 배울 한자'는 지금 급수를 공부하는 동안(study)에만 쓰여요.
  // 예전에는 학습 중 새로고침 등으로 급수 시험 단계로 넘어간 뒤에도 남아 있다가,
  // 급수를 통과한 다음 급수에서 지난 급수의 한자가 '오늘의 한자'로 다시 나왔어요. 그런 기록을 고쳐요.
  function cleanRedo(st) {
    if (!Array.isArray(st.redo) || !st.redo.length) return false;
    const g = GRADES[st.gradeIdx];
    const keep = st.phase === 'study' && g
      ? st.redo.filter((r, k, a) => r && r.idx >= g.start && r.idx < g.end && a.findIndex((x) => x && x.idx === r.idx) === k)
      : [];
    if (keep.length === st.redo.length) return false;
    st.redo = keep;
    return true;
  }
  function users() {
    try { return JSON.parse(lsGet(USERS_KEY)) || []; } catch (e) { return []; }
  }
  // 깨지거나 모양이 다른 기록(빈 값, 배열 자리에 다른 값 등)은 처음 값으로 바꿔서 화면이 멈추지 않게 해요.
  function fixTypes(st) {
    const blank = blankState();
    Object.keys(blank).forEach((k) => {
      const d = blank[k];
      if (Array.isArray(d)) { if (!Array.isArray(st[k])) st[k] = d; }
      else if (d && typeof d === 'object' && (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k]))) st[k] = d;
    });
    if (st.redo !== undefined && !Array.isArray(st.redo)) st.redo = [];
    if (st.test && (typeof st.test !== 'object' || !Array.isArray(st.test.items))) st.test = null;
    if (!Number.isInteger(st.gradeIdx) || st.gradeIdx < 0 || st.gradeIdx > GRADES.length) Object.assign(st, { gradeIdx: 0, phase: 'level' });
    if (!['level', 'study', 'exam', 'relearn', 'done'].includes(st.phase)) st.phase = 'level';
  }
  function loadState(name) {
    try {
      const raw = lsGet(stateKey(name));
      if (raw) {
        const st = Object.assign(blankState(), JSON.parse(raw));
        if (!JSON.parse(raw).phase) Object.assign(st, { phase: 'level', gradeIdx: 0, queue: [] }); // 예전 기록은 레벨테스트부터
        fixTypes(st);
        cleanRedo(st);
        // 준비된 급수를 모두 통과했던 학생은 새 급수가 들어오면 그 급수의 레벨테스트부터 이어서 해요.
        if (st.phase === 'done' && st.gradeIdx < GRADES.length) st.phase = 'level';
        return st;
      }
    } catch (e) { /* 새로 시작 */ }
    return blankState();
  }

  // 비밀번호: 친구 기록에 들어가지 못하게 막는 정도의 간단한 보호입니다.
  function pwHash(name, pw) {
    const str = `everyday-hanja|${name}|${pw}`;
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  function passwords() {
    try { return JSON.parse(lsGet(PW_KEY)) || {}; } catch (e) { return {}; }
  }
  function setPassword(name, pw) {
    const all = passwords();
    all[name] = pwHash(name, pw);
    lsSet(PW_KEY, JSON.stringify(all));
  }
  const hasPassword = (name) => !!passwords()[name];
  const checkPassword = (name, pw) => passwords()[name] === pwHash(name, pw);
  const teacherSet = () => !!lsGet(TEACHER_KEY);
  const checkTeacher = (pw) => lsGet(TEACHER_KEY) === pwHash('__teacher__', pw);
  const setTeacher = (pw) => lsSet(TEACHER_KEY, pwHash('__teacher__', pw));

  let user = null;
  let S = blankState();
  let justEntered = true; // 앱을 막 열었거나 입장한 참 (지난 급수 복습을 띄울지 볼 때)
  // 이 화면이 읽어 온(또는 마지막으로 저장한) 학생 기록 그대로의 글자. 같은 기기의 다른 탭·창이
  // 기록을 바꿨는지 알아볼 때 써요. (어제 열어 둔 탭이 오늘 다른 탭에서 한 학습을 덮어쓰지 않게)
  let lastRaw = null;
  function restoreUser() {
    user = lsGet(CURRENT_KEY);
    if (user && (!users().includes(user) || !hasPassword(user))) user = null;
    S = user ? loadState(user) : blankState();
    lastRaw = user ? lsGet(stateKey(user)) : null;
  }
  // 다른 탭·창(또는 서버에서 받아 온 기록)으로 저장된 기록이 이 화면이 가진 것보다 새것이면 다시 읽어요.
  function isStale() { return !!user && lsGet(stateKey(user)) !== lastRaw; }
  function save() {
    if (!user) return;
    const k = stateKey(user);
    // 옛 기록으로 새 기록을 덮어쓰지 않아요: 다른 곳에서 바뀌었으면 새 기록을 불러와요.
    if (isStale()) { restoreUser(); return; }
    lsSet(k, JSON.stringify(S));
    lastRaw = lsGet(k);
  }
  function addUser(name) {
    const list = users();
    if (!list.includes(name)) {
      list.push(name);
      lsSet(USERS_KEY, JSON.stringify(list));
    }
  }
  function removeUser(name) {
    lsSet(USERS_KEY, JSON.stringify(users().filter((n) => n !== name)));
    const all = passwords();
    delete all[name];
    lsSet(PW_KEY, JSON.stringify(all));
    lsDel(stateKey(name));
  }
  function login(name) {
    justEntered = true;
    user = name;
    lsSet(CURRENT_KEY, name);
    S = loadState(name);
    lastRaw = lsGet(stateKey(name));
    session = null;
    listGrade = null;
    teacherOk = false;
  }
  function logout() {
    user = null;
    lsDel(CURRENT_KEY);
    S = blankState();
    lastRaw = null;
    session = null;
  }
  // 랭킹: '이미 아는 한자'가 많은 순서 (같으면 공부한 한자가 많은 순서). 시험용 이름과 선생님은 빼요.
  const RANK_SKIP = (n) => /테스트|시험용학생/.test(n) || n === '강형권';
  function ranking() {
    const list = users().filter((n) => !RANK_SKIP(n)).map((n) => {
      const st = n === user ? S : loadState(n);
      return { n, known: knownCount(st), learned: (st.order || []).length };
    }).sort((a, b) => b.known - a.known || b.learned - a.learned || a.n.localeCompare(b.n, 'ko'));
    list.forEach((x, k) => {
      const prev = list[k - 1];
      x.rank = prev && prev.known === x.known && prev.learned === x.learned ? prev.rank : k + 1;
    });
    return list;
  }
  function logActivity(a) {
    S.activity.push(Object.assign({ date: fmt(today()) }, a));
  }

  /* ================= 한자 도우미 ================= */
  const C = (i) => HANJA[i];
  const BY_CHAR = {};
  HANJA.forEach((c) => { BY_CHAR[c.h] = c; });
  const gradeOf = (c) => GRADES[c.gradeIdx];
  function hunum(c) {
    if (c.meanings.length === c.sounds.length) {
      return c.meanings.map((m, i) => `${m} ${c.sounds[i]}`).join(' / ');
    }
    return `${c.meanings.join(', ')} ${c.sounds.join(', ')}`;
  }
  const shuffle = (a) => {
    const x = a.slice();
    for (let i = x.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [x[i], x[j]] = [x[j], x[i]];
    }
    return x;
  };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const esc = (t) => String(t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // 어휘 속 한 글자의 음훈. 어휘에서 실제로 읽는 소리(두음 법칙 포함)에 맞춰 고릅니다.
  function charHunum(ch, syl) {
    let pairs;
    const c = BY_CHAR[ch];
    if (c) {
      if (c.meanings.length === c.sounds.length) pairs = c.meanings.map((m, i) => [m, c.sounds[i]]);
      else pairs = c.sounds.map((s) => [c.meanings.join('·'), s]);
    } else if (EXTRA_HUNUM[ch]) {
      pairs = EXTRA_HUNUM[ch].split('|').map((p) => {
        const k = p.lastIndexOf(' ');
        return [p.slice(0, k), p.slice(k + 1)];
      });
    } else {
      return { m: '', s: syl || '' };
    }
    for (const [m, s] of pairs) {
      if (syl === s) return { m, s };
      if (syl && syl === dueum(s)) return { m, s: syl };
    }
    return { m: pairs[0][0], s: pairs[0][1] };
  }
  function wordParts(w) {
    const read = w.read.replace(/\s/g, '');
    return [...w.word].map((ch, k) => Object.assign({ ch }, charHunum(ch, read[k])));
  }
  // 어휘 한자 + 각 글자 아래 작은 음훈
  function wordCharsHtml(w, target, showHunum = true) {
    return `<div class="wchars">${wordParts(w).map((p) => `
      <span class="wc${p.ch === target ? ' on' : ''}"><b class="hanja">${p.ch}</b>${showHunum ? `<small>${p.m} <strong>${p.s}</strong></small>` : ''}</span>`).join('')}</div>`;
  }


  // 다음에 배울 한자: 이번 급수 레벨테스트에서 틀린 한자 가운데 아직 배우지 않은 것
  // 다음에 배울 한자: 전날까지 틀려서 다시 배울 한자가 먼저, 그다음 아직 배우지 않은 한자
  function nextNewIdx() {
    if (S.phase !== 'study') return null;
    const ds = fmt(today());
    cleanRedo(S);
    const redo = (S.redo || []).find((r) => r.date < ds);
    if (redo) return redo.idx;
    const i = S.queue.find((x) => !S.learned[x]);
    return i === undefined ? null : i;
  }
  const isRedo = (i) => (S.redo || []).some((r) => r.idx === i);
  const curGrade = () => GRADES[Math.min(S.gradeIdx, GRADES.length - 1)];
  // 이미 아는 한자 수: 레벨테스트에서 맞힌 한자 + 통과한 급수의 한자 모두
  function knownSet(st) {
    const set = new Set(Object.keys(st.known || {}).map(Number));
    GRADES.forEach((g) => {
      if ((st.passed || {})[g.id]) { for (let i = g.start; i < g.end; i++) set.add(i); return; }
      // 급수 시험을 본 급수: 마지막 시험에서 틀렸거나 아직 다시 익히는 한자만 빼고 모두 아는 한자예요
      const ex = (st.exams || {})[g.id];
      if (!ex) return;
      const out = new Set([...(ex.wrong || []), ...(st.relearn || [])]);
      for (let i = g.start; i < g.end; i++) if (!out.has(i)) set.add(i);
    });
    return set;
  }
  const knownCount = (st) => knownSet(st).size;
  // 출석: '오늘의 한자'를 마쳤거나, 그날 다시 익히기·급수 시험·복습 같은 공부를 한 날 (선생님 인정 기록은 빼요)
  function studiedOn(st, ds) {
    const e = (st.log || {})[ds];
    if (e && e.done) return true;
    return (st.activity || []).some((a) => a.date === ds && a.type !== 'accept');
  }
  // 남은 한자 = 아직 안 배운 한자 + 틀려서 다시 배울 한자 (완전 학습이 되어야 급수 시험)
  const queueLeft = () => S.queue.filter((x) => !S.learned[x]).length + (S.redo || []).length;
  // 틀린 한자를 모두 배우면 급수 시험 단계로 넘어갑니다.
  function syncPhase() {
    // 예전에 선생님 인정으로 100점이 되었는데 넘어가지 못한 기록도 고쳐요
    if (checkExamPass(S)) save();
    // 다시 볼 한자를 모두 익혔는데 '다시 보기' 단계에 머물러 있으면 재시험 차례로 넘겨요
    if (S.phase === 'relearn' && !(S.relearn || []).length) { S.phase = 'exam'; save(); }
    // 학습 중에 새로고침하거나 나갔다 와서 session이 없어도, 하다 만 학습(1단계에서 이미 '배움'으로 기록)이
    // 있으면 끝날 때까지 기다려요. 확인하기·어휘 탐정을 틀리면 그 한자를 다시 배워야 하니까요.
    if (S.phase === 'study' && !queueLeft() && !(session && session.type !== 'review') && !storedSession('lesson') && !storedSession('extra')) {
      S.phase = 'exam';
      save();
    }
  }
  function lastLearnedBefore(ds) {
    for (let k = S.order.length - 1; k >= 0; k--) {
      const i = S.order[k];
      if (S.learned[i] < ds) return i;
    }
    return null;
  }
  function weekDates(d) {
    const mon = mondayOf(d);
    return [0, 1, 2, 3, 4].map((n) => fmt(addDays(mon, n)));
  }
  // 일주일 복습: 지난 토요일부터 이번 금요일까지 배운 한자 (주말에 배운 한자는 다음 주 금요일에 복습)
  function learnedInWeek(d) {
    const days = weekDates(d);
    const from = fmt(addDays(parseDate(days[0]), -2));
    return S.order.filter((i) => S.learned[i] >= from && S.learned[i] <= days[4]);
  }


  function streak(st = S) {
    let d = today();
    let n = 0;
    if (!studiedOn(st, fmt(d))) d = addDays(d, -1);
    for (let guard = 0; guard < 4000; guard++) {
      if (studiedOn(st, fmt(d))) n++;
      else if (isWeekday(d)) break; // 주말은 쉬어도 끊기지 않고, 공부하면 더해요
      d = addDays(d, -1);
    }
    return n;
  }
  function addMissed(i) {
    if (!S.missed.includes(i)) S.missed.push(i);
  }
  function removeMissed(i) {
    S.missed = S.missed.filter((x) => x !== i);
  }

  /* ================= 채점 ================= */
  // 두음 법칙: 력→역, 녀→여, 락→낙 …
  const Y_VOWELS = [2, 3, 6, 7, 12, 17, 20]; // ㅑ ㅒ ㅕ ㅖ ㅛ ㅠ ㅣ
  function dueum(s) {
    const code = s.charCodeAt(0) - 0xac00;
    if (s.length !== 1 || code < 0 || code > 11171) return s;
    const cho = Math.floor(code / 588);
    const jung = Math.floor((code % 588) / 28);
    const jong = code % 28;
    let nc = cho;
    if (cho === 5) nc = Y_VOWELS.includes(jung) ? 11 : 2; // ㄹ → ㅇ / ㄴ
    else if (cho === 2 && Y_VOWELS.includes(jung)) nc = 11; // ㄴ → ㅇ
    return String.fromCharCode(0xac00 + nc * 588 + jung * 28 + jong);
  }
  function withJong(syl, jong) {
    const code = syl.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return null;
    return String.fromCharCode(0xac00 + code - (code % 28) + jong);
  }
  const jongOf = (syl) => (syl.charCodeAt(0) - 0xac00) % 28;
  // 조사: 앞말의 마지막 글자에 받침이 있는지 보고 고릅니다. ('빛 색'이, '가르칠 교'가)
  const JOSA = { 이: ['이', '가'], 을: ['을', '를'], 은: ['은', '는'], 이에요: ['이에요', '예요'], 이라고: ['이라고', '라고'], 이라는: ['이라는', '라는'], 으로: ['으로', '로'] };
  function josa(word, kind) {
    const [a, b] = JOSA[kind];
    const ch = String(word).replace(/<[^>]*>/g, '').replace(/[^가-힣0-9]/g, '').slice(-1);
    if (/[0-9]/.test(ch)) return '136780'.includes(ch) ? a : b; // 일·삼·육·칠·팔·영 → 받침
    if (!ch) return b;
    const jong = jongOf(ch);
    if (kind === '으로') return jong && jong !== 8 ? a : b; // ㄹ 받침은 '로'
    return jong ? a : b;
  }
  const norm = (s) => (s || '').replace(/[\s.,!?·'"()~\-]/g, '');

  function soundOk(c, ans) {
    const a = norm(ans);
    if (!a) return false;
    return c.sounds.some((s) => a === s || a === dueum(s));
  }
  // '배울'은 '배우다', '곧을'은 '곧다', '큰'은 '크다'처럼 기본형도 정답으로 인정
  function meaningStems(m) {
    const last = m.slice(-1);
    const head = m.slice(0, -1);
    const stems = [m];
    if (last === '을') stems.push(head);
    const j = jongOf(last);
    if (j === 8 || j === 4) { // ㄹ, ㄴ 받침
      stems.push(head + withJong(last, 0));
      if (j === 4) stems.push(head + withJong(last, 8)); // 긴 → 길다
    }
    return stems;
  }
  function meaningOk(c, ans) {
    const raw = (ans || '').trim();
    const first = norm(raw.split(/\s+/)[0]);
    if (!first) return false;
    // '물 끓는 김', '고기 잡을'처럼 띄어 쓴 훈은 띄어쓰기와 상관없이 통째로 맞춰 봐요.
    // '더할 가', '물 끓는 김 기'처럼 음까지 함께 써도 앞의 훈으로 맞춰 봐요.
    const whole = norm(raw);
    const cands = new Set([first, whole]);
    c.sounds.forEach((s) => [s, dueum(s)].forEach((x) => { if (whole.length > x.length && whole.endsWith(x)) cands.add(whole.slice(0, -x.length)); }));
    return c.meanings.some((m) => {
      const nm = norm(m);
      return [...cands].some((a) => a === nm || meaningStems(nm).some((st) => a === st + '다'));
    });
  }

  /* ================= 어휘 도우미 ================= */
  const ALL_WORDS = HANJA.flatMap((c) => c.words.map((w, k) => ({ ...w, owner: c.idx, k })));
  const plainRead = (w) => w.read.replace(/\s/g, '');
  // 어휘 속 오늘 한자의 자리(몇 번째 글자)와 그 소리
  function targetPos(c, w) {
    const k = [...w.word].indexOf(c.h);
    return { k, syl: plainRead(w)[k] };
  }
  // 한글 어휘에서 오늘 한자 자리만 색으로 표시
  function hangulMarked(c, w) {
    const { k } = targetPos(c, w);
    return [...plainRead(w)].map((ch, j) => (j === k ? `<mark>${ch}</mark>` : ch)).join('');
  }
  // 한글 어휘 + 각 글자 아래 음훈(한자 없이)
  function hangulPartsHtml(w, target) {
    return `<div class="wchars">${wordParts(w).map((p) => `
      <span class="wc${p.ch === target ? ' on' : ''}"><b>${p.s}</b><small>${p.m} <strong>${p.s}</strong></small></span>`).join('')}</div>`;
  }
  // 같은 소리를 가진 한자들(복습 보기용)
  const SOUND_INDEX = {};
  function addSound(ch, m, s) {
    [s, dueum(s)].forEach((x) => {
      (SOUND_INDEX[x] = SOUND_INDEX[x] || []);
      if (!SOUND_INDEX[x].some((e) => e.ch === ch)) SOUND_INDEX[x].push({ ch, t: `${m} ${s}` });
    });
  }
  HANJA.forEach((c) => c.sounds.forEach((s, i) => addSound(c.h, c.meanings[Math.min(i, c.meanings.length - 1)], s)));
  Object.entries(EXTRA_HUNUM).forEach(([ch, v]) => v.split('|').forEach((p) => {
    const k = p.lastIndexOf(' ');
    addSound(ch, p.slice(0, k), p.slice(k + 1));
  }));
  function blankSentence(c, k) {
    const s = SENTENCES[c.h][k];
    const r = c.words[k].read;
    const at = s.indexOf(r);
    return { before: s.slice(0, at), after: s.slice(at + r.length) };
  }

  /* ================= 문제 만들기 ================= */
  // 복습: 한글 어휘의 표시된 글자에 쓰인 한자의 음훈 고르기(소리가 같은 한자들 중에서)
  function soundQuestion(i, stage) {
    const c = C(i);
    const w = pick(c.words);
    const { syl } = targetPos(c, w);
    const own = charHunum(c.h, syl);
    const answer = `${own.m} ${own.s}`;
    const opts = [answer];
    shuffle(SOUND_INDEX[syl] || []).forEach((e) => {
      if (opts.length < 4 && e.ch !== c.h && !opts.includes(e.t)) opts.push(e.t);
    });
    shuffle(HANJA).forEach((x) => {
      const t = `${x.meanings[0]} ${x.sounds[0]}`;
      if (opts.length < 4 && x.idx !== i && !opts.includes(t)) opts.push(t);
    });
    return { kind: 'pick', type: 'sound', idx: i, stage, word: w, options: shuffle(opts), answer };
  }
  // 복습: 음훈을 보고 어휘의 뜻 고르기
  function meaningQuestion(i, stage) {
    const c = C(i);
    const w = pick(c.words);
    const pool = shuffle(ALL_WORDS.filter((x) => x.mean !== w.mean));
    const same = pool.filter((x) => C(x.owner).gradeIdx === c.gradeIdx);
    const opts = [w.mean];
    same.concat(pool).forEach((x) => { if (opts.length < 4 && !opts.includes(x.mean)) opts.push(x.mean); });
    return { kind: 'pick', type: 'meaning', idx: i, stage, word: w, options: shuffle(opts), answer: w.mean };
  }
  // 어휘 탐정(추론): 활용 어휘에 없던 낯선 어휘를 짧은 글 속에서 만나, 문맥과 아는 한자로 뜻 짐작하기
  function inferQuestion(i) {
    const c = C(i);
    const [word, read, parts, text, [ans, ...wrongs]] = INFER_WORDS[c.h];
    return { kind: 'infer', idx: i, stage: 'infer', word, read, options: shuffle([ans, ...wrongs]), answer: ans, chosen: null, open: [] };
  }

  /* ================= 학습 세션 ================= */
  let session = null;
  let timerId = null;

  const STAGES = {
    review: { n: 0, t: '어제 배운 한자 복습', e: '🔁', c: 'review' },
    missed: { n: 0, t: '틀렸던 한자 다시 보기', e: '🔁', c: 'review' },
    learn: { n: 1, t: '오늘의 한자', e: '🌟', c: 's1' },
    match: { n: 2, t: '활용 어휘 ①', sub: '뜻 연결하기', e: '🔗', c: 's2' },
    cloze: { n: 3, t: '활용 어휘 ②', sub: '빈칸 채우기', e: '🧩', c: 's3' },
    check: { n: 4, t: '확인하기', e: '✅', c: 's4' },
    infer: { n: 5, t: '어휘 탐정(추론)', e: '🔍', c: 's6' },
    write: { n: 6, t: '적용하기', sub: '짧은 글짓기', e: '✏️', c: 's5' },
    week: { n: 0, t: '일주일 복습', e: '⭐', c: 'week' },
    free: { n: 0, t: '자유 복습', e: '🎲', c: 'review' },
    old: { n: 0, t: '지난 급수 복습', e: '🔁', c: 'review' },
  };
  function stageHtml(key) {
    const s = STAGES[key];
    return `<div class="stage stage-${s.c}"><span class="stage-e">${s.e}</span>
      ${s.n ? `<span class="stage-n">${s.n}</span>` : ''}<b>${s.t}</b>${s.sub ? `<span class="stage-sub">${s.sub}</span>` : ''}</div>`;
  }

  function planToday() {
    const t = today();
    const ds = fmt(t);
    const entry = S.log[ds];
    // 오늘 학습 계획이 이미 있으면 그대로 (계획 없이 결과만 있는 예전 기록은 새로 계획해요)
    if (entry && entry.reviews) return entry;
    const newIdx = nextNewIdx();
    const reviews = [];
    const prev = lastLearnedBefore(ds);
    // 오늘 다시 배우는 한자는 복습 문제에서 빼요(1~6단계로 다시 배우니까요).
    if (prev !== null && prev !== newIdx) reviews.push(prev);
    for (const m of S.missed) {
      if (reviews.length >= 1 + MAX_EXTRA_REVIEW) break;
      if (!reviews.includes(m) && m !== newIdx && S.learned[m] && S.learned[m] < ds) reviews.push(m);
    }
    let week = [];
    if (t.getDay() === 5) {
      week = learnedInWeek(t).filter((i) => S.learned[i] < ds);
      if (newIdx !== null) week.push(newIdx);
      if (week.length < 2) week = [];
    }
    return { newIdx, reviews, week, done: false };
  }

  // 입장하면 하루 한 번 나오는 '지난 급수 복습': 아래 급수에서 앱으로 공부한 한자 3자 (숫자 한자는 너무 쉬워서 빼요)
  const TOO_EASY = '一二三四五六七八九十';
  const OLD_REVIEW_N = 3;
  function oldReviewList(n) {
    const pool = S.order.filter((i) => C(i).gradeIdx < S.gradeIdx && !TOO_EASY.includes(C(i).h));
    const seen = S.oldSeen || {};
    // 틀렸던 한자 먼저, 그다음 가장 오래전에 복습한 한자 (같으면 무작위)
    const rank = (i) => (S.missed.includes(i) ? '0' : '1') + (seen[i] || '');
    return shuffle(pool).sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0)).slice(0, n);
  }
  // 입장할 때 함께 하는 '어제 배운 한자 복습'(+ 틀렸던 한자): 평일, 공부 중이고 오늘 학습을 아직 안 했을 때
  function yesterdayReviews() {
    const t = today();
    if (S.phase !== 'study') return [];
    const e = S.log[fmt(t)];
    if (e && (e.done || (e.reviews && S.learned[e.newIdx] === fmt(t)))) return []; // 오늘 학습을 이미 시작했으면 빼요
    return planToday().reviews;
  }
  // 그날 처음 입장하면 지난 급수 복습 + 어제 배운 한자 복습을 바로 해요 (하루 한 번)
  const oldReviewDue = () => S.oldReviewDate !== fmt(today()) && (oldReviewList(1).length > 0 || yesterdayReviews().length > 0);
  function buildOldReview() {
    const ds = fmt(today());
    const reviews = yesterdayReviews();
    const old = oldReviewList(OLD_REVIEW_N + reviews.length).filter((i) => !reviews.includes(i)).slice(0, OLD_REVIEW_N);
    const steps = old.map((i) => ({ kind: 'check', idx: i, stage: 'old', old: true, word: pick(C(i).words), m: '', s: '', graded: false }));
    reviews.forEach((i, k) => steps.push(reviewCheck(i, k === 0 ? 'review' : 'missed')));
    if (reviews.length) S.yReviewDate = ds; // 오늘 학습에서는 어제 복습을 다시 하지 않아요
    steps.push({ kind: 'done' });
    return { type: 'oldreview', steps, i: 0, correct: 0, total: 0, started: Date.now() };
  }
  // 2단계 함정 뜻: 오늘 어휘 4개 어느 것과도 짝이 아닌 뜻 1개 (되도록 같은 소리의 다른 한자가 쓰인 어휘의 뜻)
  function matchDecoy(i) {
    const c = C(i);
    const means = new Set(c.words.map((w) => w.mean));
    const sounds = new Set(c.sounds.flatMap((x) => [x, dueum(x)]));
    const okW = (w) => !w.word.includes(c.h) && !means.has(w.mean) && w.mean.length <= 22;
    const same = ALL_WORDS.filter((w) => okW(w) && [...plainRead(w)].some((ch) => sounds.has(ch)));
    const pool = same.length ? same : ALL_WORDS.filter((w) => okW(w) && C(w.owner).gradeIdx === c.gradeIdx);
    const w = pick(pool.length ? pool : ALL_WORDS.filter(okW));
    return { mean: w.mean, read: w.read, word: w.word };
  }
  const matchStep = (i) => ({ kind: 'match', idx: i, stage: 'match', order: shuffle(C(i).words.map((_, k) => k).concat([-1])), decoy: matchDecoy(i), done: [], selL: null, selR: null });
  // 어제 배운 한자·틀렸던 한자 복습: 4단계 확인하기처럼 어휘 속 글자의 뜻과 음 쓰기
  const reviewCheck = (i, stage) => ({ kind: 'check', idx: i, stage, word: pick(C(i).words), m: '', s: '', graded: false });
  function newCharSteps(i) {
    const c = C(i);
    const order = shuffle(c.words.map((_, k) => k));
    return [
      { kind: 'learn', idx: i, stage: 'learn' },
      matchStep(i),
      { kind: 'cloze', idx: i, stage: 'cloze', order, filled: [], cur: order[0] },
      { kind: 'check', idx: i, stage: 'check', word: pick(c.words), m: '', s: '', graded: false },
      inferQuestion(i),
      { kind: 'write', idx: i, stage: 'write', text: '' },
    ];
  }
  // '한 자 더 배우기': 복습 없이 새 한자 1~6단계만
  // 하던 학습 이어서 하기: 새로고침하거나 잠깐 나갔다 와도 하던 단계부터 (이 기기에만 저장해요)
  const KEEP_TYPES = ['lesson', 'extra', 'relearn', 'weekly', 'oldreview'];
  const sessKey = () => `everyday-hanja:sess:${user}`;
  function keepSession() {
    if (!user || !session || !KEEP_TYPES.includes(session.type)) return;
    try { localStorage.setItem(sessKey(), JSON.stringify(Object.assign({}, session, { savedOn: fmt(today()) }))); } catch (e) { /* 무시 */ }
  }
  function dropSession() { try { localStorage.removeItem(sessKey()); } catch (e) { /* 무시 */ } }
  const STEP_KINDS = ['learn', 'match', 'cloze', 'check', 'write', 'infer', 'pick', 'weekIntro', 'weekSummary', 'done'];
  function storedSession(type) {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(sessKey())); } catch (e) { s = null; }
    if (!s || s.type !== type || s.savedOn !== fmt(today()) || !Array.isArray(s.steps) || !s.steps[s.i] || s.steps[s.i].kind === 'done') return null;
    // 깨진 단계가 섞여 있으면 새로 만들어요
    if (!Number.isInteger(s.i) || s.steps.some((st) => !st || typeof st !== 'object' || !STEP_KINDS.includes(st.kind) || (st.idx !== undefined && !C(st.idx)))) return null;
    // 읽어 주던 중이거나 막대가 채워지던 중이었으면 그 단계를 다시 할 수 있게 풀어 줘요
    s.steps.forEach((st) => {
      if (st.reading !== undefined) st.reading = null;
      if (st.recording) st.recording = false;
      if (st.kind === 'learn' && st.heard >= hunumPairs(C(st.idx)).length * 2) st.easyOn = true; // 다 들은 뒤였으면 가르침부터
    });
    return s;
  }

  function buildExtra() {
    const i = nextNewIdx();
    const plan = { newIdx: i, reviews: [], week: [] };
    return { type: 'extra', plan, date: fmt(today()), steps: newCharSteps(i).concat([{ kind: 'done' }]), i: 0, correct: 0, total: 0, started: Date.now() };
  }
  // 급수 시험에서 틀린 한자 짧게 다시 보기: 오늘의 한자 + 뜻 연결 + 확인하기
  function buildRelearn() {
    const steps = [];
    S.relearn.forEach((i) => {
      const c = C(i);
      steps.push({ kind: 'learn', idx: i, stage: 'learn' });
      steps.push(matchStep(i));
      const order = shuffle(c.words.map((_, k) => k));
      steps.push({ kind: 'cloze', idx: i, stage: 'cloze', order, filled: [], cur: order[0] });
      steps.push({ kind: 'check', idx: i, stage: 'check', word: pick(c.words), m: '', s: '', graded: false });
      steps.push(inferQuestion(i));
    });
    steps.push({ kind: 'done' });
    return { type: 'relearn', failedIdx: [], plan: { newIdx: null, reviews: [], week: [] }, date: fmt(today()), steps, i: 0, correct: 0, total: 0, started: Date.now() };
  }

  function buildLesson() {
    const plan = planToday();
    const steps = [];
    // 입장할 때 어제 배운 한자 복습을 이미 했으면 바로 오늘의 한자부터
    if (S.yReviewDate !== fmt(today())) plan.reviews.forEach((i, k) => steps.push(reviewCheck(i, k === 0 ? 'review' : 'missed')));
    if (plan.newIdx !== null && plan.newIdx !== undefined) steps.push(...newCharSteps(plan.newIdx));
    if (plan.week.length) {
      steps.push({ kind: 'weekIntro', list: plan.week, stage: 'week' });
      plan.week.filter((i) => i !== plan.newIdx).forEach((i) => steps.push(soundQuestion(i, 'week')));
      shuffle(plan.week).slice(0, 2).forEach((i) => steps.push(meaningQuestion(i, 'week')));
      steps.push({ kind: 'weekSummary', list: plan.week, stage: 'week' });
    }
    steps.push({ kind: 'done' });
    return { type: 'lesson', plan, date: fmt(today()), steps, i: 0, correct: 0, total: 0, started: Date.now() };
  }

  function buildWeekly() {
    const t = today();
    const list = learnedInWeek(t);
    const steps = [{ kind: 'weekIntro', list, stage: 'week' }];
    list.forEach((i) => steps.push(soundQuestion(i, 'week')));
    shuffle(list).slice(0, 2).forEach((i) => steps.push(meaningQuestion(i, 'week')));
    steps.push({ kind: 'weekSummary', list, stage: 'week' });
    steps.push({ kind: 'done' });
    return { type: 'weekly', week: fmt(mondayOf(t)), steps, i: 0, correct: 0, total: 0, started: Date.now() };
  }

  function buildFreeReview() {
    const missed = S.missed.filter((i) => S.learned[i]);
    const rest = shuffle(S.order.filter((i) => !missed.includes(i)));
    const list = shuffle(missed).concat(rest).slice(0, 5);
    const steps = [];
    list.forEach((i, k) => steps.push(k % 2 ? meaningQuestion(i, 'free') : soundQuestion(i, 'free')));
    steps.push({ kind: 'done' });
    return { type: 'review', steps, i: 0, correct: 0, total: 0, started: Date.now() };
  }

  function commitLearn(i) {
    if (session.type === 'relearn') return;
    const ds = session.date;
    if (!S.learned[i]) {
      S.learned[i] = ds;
      S.order.push(i);
    } else if (S.learned[i] !== ds) {
      // 다시 배우는 한자: 오늘 배운 한자로 기록해 내일 1일 후 복습에 나오게 해요.
      S.learned[i] = ds;
      S.order = S.order.filter((x) => x !== i).concat([i]);
    }
    if (session.type === 'extra') {
      const e = S.log[ds] || { done: true };
      e.extra = (e.extra || []).filter((x) => x !== i).concat([i]);
      S.log[ds] = e;
    } else {
      S.log[ds] = Object.assign({}, session.plan, S.log[ds] || {}, { done: false });
    }
    save();
  }

  function finishSession() {
    dropSession();
    const quiz = { correct: session.correct, total: session.total };
    if (['lesson', 'extra'].includes(session.type) && session.plan.newIdx !== null && session.plan.newIdx !== undefined) {
      const i = session.plan.newIdx;
      // 1단계에서 남긴 '배움' 기록이 다른 기기의 기록과 부딪혀 사라졌으면 다시 남겨요.
      if (S.learned[i] !== session.date) commitLearn(i);
      S.redo = (S.redo || []).filter((r) => r.idx !== i);
      if (session.failed && S.phase === 'study') S.redo.push({ idx: i, date: session.date });
    }
    if (session.type === 'lesson') {
      const e = S.log[session.date] || Object.assign({}, session.plan);
      e.done = true;
      e.quiz = quiz;
      S.log[session.date] = e;
      if (session.plan.week.length) S.weekly[fmt(mondayOf(parseDate(session.date)))] = true;
      logActivity({ type: 'lesson', idx: session.plan.newIdx, week: session.plan.week.length > 0, ...quiz });
    } else if (session.type === 'extra') {
      logActivity({ type: 'lesson', idx: session.plan.newIdx, extra: true, ...quiz });
    } else if (session.type === 'relearn') {
      logActivity({ type: 'relearn', list: [...new Set(session.steps.filter((x) => x.kind === 'learn').map((x) => x.idx))], ...quiz });
      // 완전 학습: 확인하기·어휘 탐정을 틀린 한자는 1~5단계를 한 번 더, 모두 맞혀야 재시험
      S.relearn = S.relearn.filter((x) => (session.failedIdx || []).includes(x));
      if (!S.relearn.length) S.phase = 'exam';
    } else if (session.type === 'oldreview') {
      logActivity({ type: 'oldreview', ...quiz });
    } else if (session.type === 'weekly') {
      S.weekly[session.week] = true;
      logActivity({ type: 'weekly', ...quiz });
    } else {
      logActivity({ type: 'review', ...quiz });
    }
    save();
  }
  function score(ok, i) {
    session.total++;
    if (ok) { session.correct++; removeMissed(i); } else addMissed(i);
    // 새로 배우는 한자의 확인하기·어휘 탐정을 틀리면 그 한자는 다음 학습일에 다시 배워요.
    const st = session.steps[session.i];
    if (!ok && session.plan && i === session.plan.newIdx && (st.kind === 'check' || st.kind === 'infer')) {
      session.failed = true;
      // 학습을 끝까지 하지 않고 나가도 다시 배우도록 틀린 바로 그때 적어 둬요.
      if (['lesson', 'extra'].includes(session.type) && S.phase === 'study') S.redo = (S.redo || []).filter((r) => r.idx !== i).concat([{ idx: i, date: session.date }]);
    }
    if (!ok && session.type === 'relearn' && (st.kind === 'check' || st.kind === 'infer')) session.failedIdx = [...new Set((session.failedIdx || []).concat([i]))];
    // 틀린 한자 다시 보기: 한 자의 1~5단계를 모두 맞히면(마지막 단계가 어휘 탐정) 그 자리에서 다 익힌 것으로 적어요.
    // 여러 자를 하루에 다 끝내지 못하고 나가도, 다음 날에는 아직 못 익힌 한자만 다시 나와요.
    if (ok && session.type === 'relearn' && st.kind === 'infer' && !(session.failedIdx || []).includes(i) && S.relearn.includes(i)) {
      S.relearn = S.relearn.filter((x) => x !== i);
      if (!S.relearn.length && S.phase === 'relearn') S.phase = 'exam';
    }
    save();
  }

  /* ================= 화면: 공통 ================= */
  function setTab(name) {
    document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === name));
  }
  function stopTimer() {
    if (timerId) clearInterval(timerId);
    timerId = null;
  }
  // 한자 카드(목록에서 누르면 보이는 정리 화면)
  function charCardHtml(c) {
    const words = c.words.map((w) => `
      <div class="word">
        ${wordCharsHtml(w, c.h)}
        <div class="word-r">${w.read}</div>
        <div class="word-m">${w.mean}</div>${noteHtml(w)}
      </div>`).join('');
    return `${charHeadHtml(c)}
      <h3 class="sec-title">활용 어휘</h3>
      <div class="words">${words}</div>`;
  }
  // 시험지처럼 문제 위에 크게 찍는 채점 표시 (맞으면 동그라미, 틀리면 빗금)
  // 채점 표시: 선생님이 빨간 색연필로 시험지에 긋듯이 (맞으면 동그라미, 틀리면 빗금) — img/mark-ok.png, img/mark-no.png
  const stampHtml = (ok) => `<span class="mark ${ok ? 'ok' : 'no'}" role="img" aria-label="${ok ? '맞았어요' : '틀렸어요'}"><img src="img/mark-${ok ? 'ok' : 'no'}.png" alt="" draggable="false"></span>`;
  // 한자어에서 소리가 바뀌어 굳어진 말 등의 설명
  // 직접 적은 설명(WORD_NOTES) + 저절로 만드는 설명(不→부, 두음 법칙, 소리가 여럿인 한자)
  function charSounds(ch) {
    const c = BY_CHAR[ch];
    if (c) return c.meanings.length === c.sounds.length ? c.meanings.map((m, i) => [m, c.sounds[i]]) : c.sounds.map((x) => [c.meanings.join('·'), x]);
    if (EXTRA_HUNUM[ch]) return EXTRA_HUNUM[ch].split('|').map((p) => { const k = p.lastIndexOf(' '); return [p.slice(0, k), p.slice(k + 1)]; });
    return [];
  }
  function wordNote(w) {
    const notes = [];
    if (w.note) notes.push({ key: `w:${w.word}`, text: w.note, src: w.noteSrc });
    const read = w.read.replace(/\s/g, '');
    [...w.word].forEach((ch, k) => {
      const syl = read[k];
      const pairs = charSounds(ch);
      const sounds = pairs.map((x) => x[1]);
      if (!syl || !sounds.length || w.note) return;
      if (ch === '不' && syl === '부') {
        notes.push({ key: 'alt:不', text: `'不(아닐 불)'은 본래 '불'로 읽지만, 첫소리가 'ㄷ'이나 'ㅈ'인 말 앞에서는 <b>'부'</b>로 읽어요. (부족, 부정, 부동)`, src: "표준국어대사전 '부-(不)'" });
      } else if (!sounds.includes(syl)) {
        const s0 = sounds.find((x) => dueum(x) === syl);
        if (s0 && k === 0) notes.push({ key: `du:${ch}`, text: `'${ch}'의 본래 소리는 '${s0}'${josa(s0, '이에요')}. 하지만 낱말의 <b>첫머리</b>에서는 <b>'${syl}'</b>${josa(syl, '으로')} 읽어요. (두음 법칙) 다른 글자 뒤에서는 '${s0}'${josa(s0, '으로')} 읽어요.`, src: '한글 맞춤법 제10~12항' });
      } else if (sounds.length > 1 && syl !== sounds[0]) {
        const [m0, s0] = pairs[0];
        const [m1] = pairs.find((x) => x[1] === syl);
        notes.push({ key: `alt:${ch}`, text: `'${ch}'에는 '${m0} ${s0}', '${m1} ${syl}'처럼 소리가 여럿 있어요. '${w.read}'에서는 <b>'${syl}'</b>${josa(syl, '으로')} 읽어요.`, src: `한자사전 '${ch}'` });
      }
    });
    return notes;
  }
  const srcHtml = (src) => (src ? `<small class="note-src">📖 출처: ${src}</small>` : '');
  const noteHtml = (w) => wordNote(w).map((n) => `<div class="word-note">💡 ${n.text}${srcHtml(n.src)}</div>`).join('');
  // 2단계에서 뜻을 바르게 이었을 때 설명 카드를 띄워요
  function openNotePop(w, notes, target) {
    const back = document.createElement('div');
    back.className = 'modal-back center';
    back.innerHTML = `<div class="modal note-pop" role="dialog" aria-modal="true">
      <div class="np-head">💡 알아 두면 좋아요</div>
      <div class="np-word">${w.read}</div>
      ${wordCharsHtml(w, target)}
      <div class="np-mean">${w.mean}</div>
      ${notes.map((n) => `<p class="np-text">${n.text}${srcHtml(n.src)}</p>`).join('')}
      <button class="btn block" id="np-ok">알겠어요</button>
    </div>`;
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') close(); };
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.querySelector('#np-ok').addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    back.querySelector('#np-ok').focus({ preventScroll: true });
  }
  const hunumPairs = (c) => (c.meanings.length === c.sounds.length
    ? c.meanings.map((m, k) => [m, c.sounds[k]]) : [[c.meanings.join(', '), c.sounds.join(', ')]]);
  // learn: 1단계 '오늘의 한자'에서는 뜻·소리 칸이 누르면 읽어 주는 버튼이 되고, 아래 반복 줄은 없어요
  // 훈이 옛말이라 어려운 글자는 요즘 말로 풀어 줘요 (data.js의 EASY_MEANINGS)
  // 예문: [문장, 강조할 낱말] — 표준국어대사전의 용례 (data.js의 EASY_EXAMPLES)
  const easyExample = (c) => {
    const e = typeof EASY_EXAMPLES !== 'undefined' && EASY_EXAMPLES[c.h];
    if (!e) return '';
    const [text, word, src] = e;
    return (word ? esc(text).split(esc(word)).join(`<u>${esc(word)}</u>`) : esc(text)) + (src ? ` <small class="ex-src">(${esc(src)})</small>` : '');
  };
  // 훈장님: 김홍도 〈서당〉(18세기, 퍼블릭 도메인)의 훈장님 얼굴 — img/hunjang.jpg
  const HUNJANG_SVG = '<img src="img/hunjang.jpg" alt="" draggable="false">';
  const easyMeanText = (c) => (typeof EASY_MEANINGS !== 'undefined' && EASY_MEANINGS[c.h]) || '';
  const easySrc = (c) => (typeof EASY_SRC !== 'undefined' && EASY_SRC[c.h]) || '';
  // typing: 1단계에서는 비워 두고 bindLearn이 한 글자씩 써요
  const easyMeanHtml = (c, typing = false) => (easyMeanText(c)
    ? `<div class="easy-mean${typing ? ' typing' : ''}"><span class="em-face">${HUNJANG_SVG}</span><div class="em-body"><span class="em-tag">훈장님 가르침</span>
        <p class="em-txt">${typing ? '' : esc(easyMeanText(c)).replace(/「([^」]*)」/g, '<b>$1</b>')}</p>
        ${easyExample(c) ? `<p class="em-ex"${typing ? ' hidden' : ''}><span>📖 예문</span> <span class="em-ex-t">${typing ? '' : easyExample(c)}</span></p>` : ''}
        ${!typing && easySrc(c) ? `<small class="note-src">출처: ${easySrc(c)}</small>` : ''}</div></div>` : '');
  function charHeadHtml(c, learn = null) {
    const pairs = hunumPairs(c);
    let n = 0;
    const box = (cls, label, text) => {
      const k = n++;
      if (!learn) return `<div class="hb${cls}"><span class="hb-l">${label}</span><b>${text}</b></div>`;
      const st = k < learn.heard ? ' heard' : k === learn.heard ? ' next' : '';
      return `<button type="button" class="hb say${cls}${st}" data-say="${k}" aria-label="${label} ${text} 듣기">
        <span class="hb-l">${label}</span>${st === ' next' ? '<span class="hb-tap">눌러요</span>' : ''}<b>${text}</b>${k < learn.heard ? '<span class="hb-ok">✔</span>' : ''}</button>`;
    };
    return `
      <div class="char-card">
        <span class="pill">${c.gradeName}</span>
        <div class="big-hanja">${c.h}</div>
        <div class="hunum-boxes">${pairs.map(([m, s]) => box('', '뜻(훈)', m) + box(' snd', '소리(음)', s)).join('')}</div>
        ${learn && !learn.easyOn ? '' : easyMeanHtml(c, !!(learn && easyMeanText(c) && !learn.easyDone))}
        ${learn ? '' : `<div class="hunum-read">"${hunum(c)}"</div>`}
      </div>`;
  }
  function bindOpen(root = $app) {
    root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openCharModal(+b.dataset.open)));
  }
  function openCharModal(i) {
    const c = C(i);
    const back = document.createElement('div');
    back.className = 'modal-back';
    const when = S.learned[i] ? `<p class="small muted center">${S.learned[i].replace(/-/g, '.')} 학습</p>` : '';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${c.h} ${hunum(c)}">
      <button class="close-x" aria-label="닫기">✕</button>${charCardHtml(c)}${when}</div>`;
    const close = () => back.remove();
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.querySelector('.close-x').addEventListener('click', close);
    document.body.appendChild(back);
  }
  // 여러 한자 카드를 옆으로 넘겨 보기 (← → 버튼, 밀어서 넘기기, 키보드 화살표)
  function openCarousel(list, start = 0, title = '오늘 배운 한자') {
    let k = start;
    const back = document.createElement('div');
    back.className = 'modal-back';
    const draw = () => {
      back.innerHTML = `<div class="modal carousel" role="dialog" aria-modal="true">
        <div class="car-head">
          <span class="car-title">${title} <b>${k + 1}</b> / ${list.length}</span>
          <button class="close-x" aria-label="닫기">✕</button>
        </div>
        <div class="car-body">${charCardHtml(C(list[k]))}</div>
        ${list.length > 1 ? `<div class="car-nav">
          <button class="car-btn" data-d="-1" ${k === 0 ? 'disabled' : ''} aria-label="이전 한자">‹</button>
          <div class="car-dots">${list.map((i, j) => `<button class="dot${j === k ? ' on' : ''}" data-j="${j}" aria-label="${C(i).h}">${C(i).h}</button>`).join('')}</div>
          <button class="car-btn" data-d="1" ${k === list.length - 1 ? 'disabled' : ''} aria-label="다음 한자">›</button>
        </div>` : ''}
      </div>`;
      back.querySelector('.close-x').addEventListener('click', close);
      back.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => go(k + +b.dataset.d)));
      back.querySelectorAll('[data-j]').forEach((b) => b.addEventListener('click', () => go(+b.dataset.j)));
    };
    const go = (n) => { if (n >= 0 && n < list.length && n !== k) { k = n; draw(); } };
    const onKey = (e) => { if (e.key === 'ArrowLeft') go(k - 1); if (e.key === 'ArrowRight') go(k + 1); if (e.key === 'Escape') close(); };
    function close() { back.remove(); document.removeEventListener('keydown', onKey); }
    let x0 = null;
    back.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    back.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 50) go(k + (dx < 0 ? 1 : -1));
      x0 = null;
    });
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.addEventListener('keydown', onKey);
    draw();
    document.body.appendChild(back);
  }
  function breakdown(w) {
    return `${w.read} = ${wordParts(w).map((p) => `<span class="hj">${p.ch}</span>(${p.m} ${p.s})`).join(' + ')} → <b>${w.mean}</b>`;
  }

  /* ================= 화면: 입장 ================= */
  let loginMode = 'in';
  // 아이디 기억하기: 이 기기에만 저장해요 (인터넷에는 올리지 않아요)
  const REMEMBER_KEY = 'everyday-hanja:remember-id';
  const rememberedId = () => { try { return localStorage.getItem(REMEMBER_KEY) || ''; } catch (e) { return ''; } };
  const setRememberedId = (n) => { try { if (n) localStorage.setItem(REMEMBER_KEY, n); else localStorage.removeItem(REMEMBER_KEY); } catch (e) { /* 무시 */ } };
  function renderLogin() {
    document.body.classList.add('logged-out');
    const isNew = loginMode === 'new';
    const saved = isNew ? '' : rememberedId();
    $app.innerHTML = `
      <div class="card hero login">
        <div class="login-mark">漢</div>
        <h1>매일 한자</h1>
        <p class="slogan">매일 5분<br><b>한자를 알면 어휘가 보인다</b></p>
        <div class="seg"><button class="${isNew ? '' : 'on'}" data-mode="in">입장하기</button><button class="${isNew ? 'on' : ''}" data-mode="new">처음 왔어요</button></div>
        <form id="login" autocomplete="off">
          <label for="name">이름(아이디)</label>
          <input id="name" class="text-input" maxlength="20" placeholder="예) 54 이순신" value="${esc(saved)}" required>
          <label class="remember"><input type="checkbox" id="remember" ${saved ? 'checked' : ''}> 아이디 기억하기</label>
          <label for="pw">비밀번호${isNew ? ' 만들기 (4글자 이상)' : ''}</label>
          <input id="pw" type="password" class="text-input" maxlength="30" required autocomplete="off">
          ${isNew ? `<label for="pw2">비밀번호 한 번 더</label>
          <input id="pw2" type="password" class="text-input" maxlength="30" required autocomplete="off">` : ''}
          <div id="fb"></div>
          <button class="btn block">${isNew ? '만들고 시작하기 🚀' : '입장하기 🚀'}</button>
        </form>
      </div>
      <p class="small muted center">학습 기록은 이름별로 인터넷에 저장돼요. 다른 기기에서도 이름과 비밀번호로 이어서 공부할 수 있어요.<br>
        비밀번호를 잊었다면 선생님께 말씀드리세요. · <a href="#/teacher">선생님 메뉴</a></p>
      <p class="maker">만든이 ㅊㅂㄹ</p>`;
    const fb = (t) => { document.getElementById('fb').innerHTML = `<div class="feedback no">${t}</div>`; };
    const nameEl = document.getElementById('name');
    const pwEl = document.getElementById('pw');
    $app.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { loginMode = b.dataset.mode; renderLogin(); }));
    if (saved) pwEl.focus();
    let busy = false;
    document.getElementById('login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const n = nameEl.value.trim().replace(/\s+/g, ' ');
      const pw = pwEl.value;
      const pw2 = isNew ? document.getElementById('pw2').value : '';
      if (!n || busy) return;
      // 다른 기기에서 만든 이름·비밀번호·기록을 먼저 받아 와요.
      busy = true;
      document.getElementById('fb').innerHTML = '<div class="small muted">확인하는 중…</div>';
      await cloud.pullOne(n);
      busy = false;
      document.getElementById('fb').innerHTML = '';
      if (isNew) {
        if (users().includes(n)) return fb('이미 있는 이름이에요. 다른 이름을 쓰거나 \'입장하기\'를 눌러 주세요.');
        if (pw.length < 4) return fb('비밀번호는 4글자 이상으로 만들어요.');
        if (pw !== pw2) return fb('두 비밀번호가 달라요. 다시 확인해 주세요.');
        addUser(n);
        setPassword(n, pw);
      } else {
        if (!users().includes(n)) return fb('처음 보는 이름이에요. 처음이라면 \'처음 왔어요\'를 눌러 주세요.');
        if (!hasPassword(n)) {
          // 비밀번호 기능 이전에 만든 이름: 이번에 쓴 비밀번호로 정해요.
          if (pw.length < 4) return fb('비밀번호를 새로 정해요. 4글자 이상으로 써 주세요.');
          setPassword(n, pw);
        } else if (!checkPassword(n, pw)) {
          return fb('비밀번호가 맞지 않아요.');
        }
      }
      setRememberedId(document.getElementById('remember').checked ? n : '');
      loginMode = 'in';
      login(n);
      location.hash = '#/';
      route();
    });
  }

  /* ================= 화면: 홈 ================= */
  function phaseCard(t) {
    const g = curGrade();
    const total = g.end - g.start;
    const test = S.test || null;
    const contLabel = (x) => (x.finished ? '결과 확인하기' : `이어서 하기 (${x.i} / ${x.items.length})`);
    if (S.phase === 'done') {
      return `<div class="card hero">
        <div class="big-hanja">🏆</div>
        <h2>준비된 모든 급수를 통과했어요!</h2>
        <p class="muted">${GRADES.map((x) => x.name).join(' · ')} 완전 학습 완료! 새 급수가 준비되면 이어서 공부해요.</p>
        <a class="btn soft block" href="#/review">🎲 자유 복습</a></div>`;
    }
    if (S.phase === 'level') {
      const cont = test && test.kind === 'level';
      return `<div class="card hero phase-level">
        <div class="phase-ico">🧪</div>
        <h2>${g.name} 레벨테스트</h2>
        <p>한자와 활용 어휘 2개를 보고 <b>뜻과 음</b>을 써요.<br>맞은 한자는 건너뛰고, <b>틀린 한자만</b> 공부하게 됩니다.</p>
        <p class="small muted">${total}문항 · 모르는 한자는 '몰라요'를 눌러 빨리 넘어가요.</p>
        <a class="btn block big" href="#/level">${cont ? contLabel(test) : '레벨테스트 시작!'}</a></div>`;
    }
    if (S.phase === 'exam') {
      const cont = test && test.kind === 'exam';
      const rec = S.exams[g.id];
      return `<div class="card hero phase-exam">
        <div class="phase-ico">🏆</div>
        <h2>${g.name} 급수 ${retestList().length ? '재시험' : '시험'} 볼 차례!</h2>
        ${retestList().length
          ? `<p>틀렸던 <b>${retestList().length}자</b>를 포함해 <b>${Math.min(retestList().length * 3, total)}문제</b>를 섞어서 봐요. <b>100점</b>이면 다음 급수로 올라가요.</p>`
          : `<p>${g.name} ${total}자를 모두 봐요. <b>100점</b>이면 다음 급수로 올라가요.</p>`}
        ${rec ? `<p class="small muted">지난 시험 ${rec.last}점 · ${rec.attempts}번째 도전</p>` : ''}
        <a class="btn block big" href="#/test">${cont && !(test.i === 0 && !test.retest && retestList().length) ? contLabel(test) : retestList().length ? '재시험 시작!' : '급수 시험 시작!'}</a>
        <a class="btn soft block" href="#/exam" style="margin-top:10px">📖 ${g.name} 전체 복습 먼저 하기</a></div>`;
    }
    if (S.phase === 'relearn') {
      return `<div class="card hero phase-relearn">
        <div class="phase-ico">🔁</div>
        <h2>틀린 한자 다시 보기</h2>
        <p>급수 시험에서 틀린 <b>${S.relearn.length}자</b>를 다시 익히고, ${g.name} 급수 시험을 다시 봐요.</p>
        <div class="wk-list">${S.relearn.map((i) => `<span class="wk-char">${C(i).h}<small>${hunum(C(i))}</small></span>`).join('')}</div>
        <a class="btn block big" href="#/relearn">다시 보기 시작!</a></div>`;
    }
    // study
    const ds = fmt(t);
    const entry = S.log[ds];
    const left = queueLeft();
    const redoN = (S.redo || []).length;
    const head = `<div class="dayname">공부할 한자 <span class="ck">${left}자 남음</span></div>${redoN
      ? `<div class="dayname redo-line">다시 배울 한자 : <span class="hanja">${S.redo.map((r) => C(r.idx).h).join(' ')}</span></div>` : ''}`;
    // 주말: 쉬어도 되고, 하고 싶으면 오늘의 한자를 배울 수 있어요
    const weekend = !isWeekday(t);
    const wk = weekend ? learnedInWeek(t) : [];
    const weekendNote = weekend ? `<div class="card notice weekend-note">
        <p>😊 주말은 쉬어도 괜찮아요. <b>하고 싶다면</b> 오늘의 한자를 배워 봐요!</p>
        ${wk.length >= 2 && !S.weekly[fmt(mondayOf(t))] ? `<p class="small">이번 주 <b>일주일 복습</b>을 아직 안 했어요.</p><a class="btn soft block" href="#/weekly">⭐ 일주일 복습 하기</a>` : ''}
      </div>` : '';
    if (weekend && nextNewIdx() === null && !(entry && entry.done)) {
      return `<div class="card hero">
        <div class="big-hanja">休</div>
        <div class="hunum-read">쉴 휴</div>
        <p class="muted">지금은 새로 배울 한자가 없어요. 주말엔 푹 쉬어요! 😊</p>
        ${wk.length >= 2 && !S.weekly[fmt(mondayOf(t))] ? `<a class="btn block" href="#/weekly">⭐ 일주일 복습 하기</a>` : ''}
        ${S.order.length ? `<a class="btn soft block" href="#/review" style="margin-top:10px">🎲 자유 복습 (5문제)</a>` : ''}
      </div>`;
    }
    if (entry && entry.done) {
      const todays = todaysNew(t);
      return `<div class="card hero">
        ${head}
        ${todays.length ? `<div class="today-chars">${todays.map((i, k) => `<button class="tc" data-carousel="${k}"><span class="hanja">${C(i).h}</span><small>${hunum(C(i))}</small></button>`).join('')}</div>` : ''}
        <p class="muted">${t.getDay() === 5 ? '한 주 동안 수고했어요! 주말엔 푹 쉬어요.' : weekend ? '주말에도 공부했어요! 정말 멋져요.' : '잘했어요! 내일 아침에 복습으로 다시 만나요.'}</p>
        <div class="stamp-row">
          <div class="done-stamp" role="img" aria-label="오늘의 학습 완료 도장">${DONE_STAMP_SVG}</div>
          ${nextNewIdx() !== null ? `<a class="btn ghost" href="#/extra">➕ 한 자 더 배우기</a>` : ''}
        </div>
        <div class="btn-row">
          ${todays.length ? `<button class="btn soft" data-carousel="0">📖 다시 보기${todays.length > 1 ? ` (${todays.length}자)` : ''}</button>` : ''}
          <a class="btn soft" href="#/review">자유 복습</a>
        </div>
      </div>`;
    }
    const plan = planToday();
    const c = C(plan.newIdx);
    const started = !!(entry && entry.reviews);
    const rows = [];
    if (plan.reviews.length && S.yReviewDate !== fmt(t)) rows.push(['🔁', '', '어제 배운 한자 복습']);
    ['learn', 'match', 'cloze', 'check', 'infer', 'write'].forEach((k) => {
      const st = STAGES[k];
      rows.push([st.e, st.n, `${st.t}${st.sub ? ` <span class="muted">· ${st.sub}</span>` : ''}`, st.c]);
    });
    if (plan.week.length) rows.push(['⭐', '', `일주일 복습 · 이번 주 ${plan.week.length}자`, 'week']);
    return `${weekendNote}<div class="card hero today-card">
      ${head}
      <div class="big-hanja mystery">${started || isRedo(c.idx) ? c.h : '?'}</div>
      <p class="muted">${isRedo(c.idx) ? `🔁 지난번에 틀린 문제가 있던 '${hunum(c)}'${josa(hunum(c), '을')} 다시 배워요.` : started ? '하던 학습을 이어서 해요.' : '오늘은 어떤 한자를 만날까요?'}</p>
      <ol class="steps">${rows.map(([e, n, txt, cls]) => `<li class="${cls ? `st-${cls}` : ''}"><span class="num">${n || e}</span><span>${txt}</span></li>`).join('')}</ol>
      <div class="stamp-row">
        <div class="done-stamp empty" role="img" aria-label="학습을 마치면 여기에 도장을 찍어요">${EMPTY_STAMP_SVG}</div>
        <a class="btn big" href="#/lesson">${started ? '이어서 하기' : '오늘의 학습 시작!'}<small class="btn-sub">약 5분</small></a>
      </div>
    </div>`;
  }

  // 오늘 새로 배운 한자(오늘의 한자 + 한 자 더 배우기)
  function todaysNew(t) {
    const ds = fmt(t);
    const e = S.log[ds];
    if (!e) return [];
    return [e.newIdx].concat(e.extra || [])
      .filter((i, k, a) => i !== null && i !== undefined && S.learned[i] === ds && a.indexOf(i) === k);
  }
  function todayCharsCard(t) {
    const todays = todaysNew(t);
    if (!todays.length) return '';
    return `<div class="card center">
      <h3>오늘 배운 한자</h3>
      <div class="today-chars">${todays.map((i, k) => `<button class="tc" data-carousel="${k}"><span class="hanja">${C(i).h}</span><small>${hunum(C(i))}</small></button>`).join('')}</div>
      <button class="btn soft block" data-carousel="0">📖 다시 보기${todays.length > 1 ? ` (${todays.length}자)` : ''}</button>
    </div>`;
  }

  function journeyHtml() {
    return `<div class="journey">${GRADES.map((g, k) => {
      const cls = S.passed[g.id] ? 'done' : k === S.gradeIdx && S.phase !== 'done' ? 'now' : '';
      return `<span class="jn ${cls}">${S.passed[g.id] ? '✓ ' : ''}${g.name}</span>`;
    }).join('<i></i>')}</div>`;
  }

  function renderHome(entering = false) {
    setTab('home');
    // 앱을 열거나 입장했을 때만, 그날 처음이면 지난 급수 복습부터 해요.
    // (시험·학습을 마치고 '홈으로'를 누를 때는 홈으로 가요)
    if (entering && oldReviewDue()) { goHash('#/oldreview'); return; }
    syncPhase();
    const t = today();
    let main = '';
    if (!S.order.length && !Object.keys(S.known).length && S.phase === 'level' && S.gradeIdx === 0 && !S.test) {
      main += `
      <div class="card welcome">
        <h2>반가워요, ${esc(user)}! 👋</h2>
        <p>먼저 <b>레벨테스트</b>로 내가 이미 아는 한자를 확인해요. 모르는 한자만 평일 아침 5분씩 공부하고,
        급수 시험에서 <b>100점</b>을 받으면 다음 급수로 올라가요!</p>
      </div>`;
    }
    main += journeyHtml();
    main += phaseCard(t);
    // 학습 완료 카드가 없는 단계(급수 시험 볼 차례 등)에서도 오늘 배운 한자를 다시 볼 수 있게
    const ent = S.log[fmt(t)];
    if (!(S.phase === 'study' && ent && ent.done)) main += todayCharsCard(t);

    const g = curGrade();
    const total = g.end - g.start;
    let knownN = 0, learnedN = 0;
    const ks = knownSet(S);
    for (let i = g.start; i < g.end; i++) { if (ks.has(i)) knownN++; else if (S.learned[i]) learnedN++; }
    const ds = fmt(t);
    // 이번 주 상황판: 월~일 7칸, 학습을 마친 날에 출석 도장 (누르면 그날 배운 한자)
    const mon = mondayOf(t);
    const cells = [0, 1, 2, 3, 4, 5, 6].map((k) => {
      const d = fmt(addDays(mon, k));
      const e = S.log[d];
      const idx = e && e.newIdx !== null && e.newIdx !== undefined && S.learned[e.newIdx] === d ? e.newIdx : null;
      const came = studiedOn(S, d);
      const cls = [came ? 'done' : '', d === ds ? 'today' : '', k >= 5 ? 'wkend' : ''].join(' ');
      const dayChars = todaysNew(parseDate(d));
      const stamp = came
        ? (dayChars.length ? `<button class="cell-in stamp-btn" data-day="${d}" aria-label="${DAY[(k + 1) % 7]}요일 출석 · 배운 한자 ${dayChars.length}자 보기">${STAMP_SVG}</button>` : `<span class="stamp-btn" aria-label="출석">${STAMP_SVG}</span>`)
        : '';
      // 금요일: 일주일 복습 하는 날 (마치면 ✔)
      const wk = k === 4 ? (S.weekly[fmt(mon)] ? '<div class="wk-tag done">복습 완료</div>' : '<div class="wk-tag">복습날</div>') : '';
      return `<div class="d ${cls}">${wk}<div class="lbl">${DAY[(k + 1) % 7]}</div><div class="cell">${stamp}</div></div>`;
    }).join('');
    main += `
      <div class="card">
        <h3 style="margin:0">이번 주 학습 현황</h3>
        <div class="week">${cells}</div>
      </div>
      <div class="card">
        <div class="stats home-stats">
          <div><i class="st-ico" aria-hidden="true">🔥</i><p><b>${streak()}</b><span>연속 학습일</span></p></div>
          <div><i class="st-ico" aria-hidden="true">📚</i><p><b>${S.order.length}</b><span>공부한 한자</span></p></div>
          <div><i class="st-ico" aria-hidden="true">💡</i><p><b>${knownCount(S)}</b><span>이미 아는 한자</span></p></div>
          ${(() => { const r = ranking(); const me = r.find((x) => x.n === user); return `<div class="rank-cell"><i class="st-ico" aria-hidden="true">🏅</i><p><b>${me ? `${me.rank}<small class="unit">위</small>` : '-'}</b><span>${me ? `${r.length}명 중 ` : ''}랭킹</span></p></div>`; })()}
        </div>
        <div class="row" style="margin-top:16px"><b>${g.name}</b><span class="spacer"></span>
          <span class="small muted">아는 ${knownN} + 공부 ${learnedN} / ${total}자</span></div>
        <div class="progress two" style="margin-top:6px"><span class="k" style="width:${(knownN / total) * 100}%"></span><span style="width:${(learnedN / total) * 100}%"></span></div>
      </div>`;
    const tSec = todaySecs();
    const timeBar = `<div class="home-time"><span>⏱ 오늘 공부한 시간 <b>${fmtTime(tSec)}</b></span>
      ${tSec >= CHEER_AT ? '<span class="ht-ok">🌟 오늘 목표 5분 달성!</span>' : ''}</div>`;
    $app.innerHTML = `${timeBar}${main}<p class="maker">만든이 ㅊㅂㄹ</p>`;
    bindOpen();
    const todays = todaysNew(t);
    $app.querySelectorAll('[data-carousel]').forEach((b) => b.addEventListener('click', () => openCarousel(todays, +b.dataset.carousel)));
    // 출석 도장: 그날 배운 한자 모두 (두 자 이상이면 넘겨 보기)
    $app.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => {
      const d = parseDate(b.dataset.day);
      openCarousel(todaysNew(d), 0, `${d.getMonth() + 1}월 ${d.getDate()}일 ${DAY[d.getDay()]}요일에 배운 한자`);
    }));
  }

  /* ================= 화면: 학습 세션 ================= */
  function startLesson(kind) {
    const t = today();
    if (kind === 'lesson') {
      const e = S.log[fmt(t)];
      if ((e && e.done) || (S.phase !== 'study' && !(e && e.newIdx !== null && e.newIdx !== undefined))) { location.hash = '#/'; return; }
      if (!session || session.type !== 'lesson' || session.date !== fmt(t)) {
        const kept = storedSession('lesson');
        session = kept && kept.plan.newIdx === planToday().newIdx ? kept : buildLesson();
      }
    } else if (kind === 'extra') {
      const e = S.log[fmt(t)];
      if (!session || session.type !== 'extra') {
        session = storedSession('extra');
        if (!session) {
          if (!(e && e.done) || nextNewIdx() === null) { location.hash = '#/'; return; }
          session = buildExtra();
        }
      }
    } else if (kind === 'relearn') {
      if (!session || session.type !== 'relearn') {
        if (S.phase !== 'relearn' || !S.relearn.length) { location.hash = '#/'; return; }
        session = storedSession('relearn') || buildRelearn();
      }
    } else if (kind === 'oldreview') {
      if (!session || session.type !== 'oldreview') session = storedSession('oldreview');
      if (!session || session.type !== 'oldreview') {
        if (!oldReviewDue()) { location.hash = '#/'; return; }
        session = buildOldReview();
        S.oldReviewDate = fmt(t); // 그만두어도 오늘은 다시 나오지 않아요
        save();
      }
    } else if (kind === 'weekly') {
      if (learnedInWeek(t).length === 0) { location.hash = '#/'; return; }
      if (!session || session.type !== 'weekly') session = storedSession('weekly') || buildWeekly();
    } else {
      if (!S.order.length) { location.hash = '#/'; return; }
      if (!session || session.type !== 'review') session = buildFreeReview();
    }
    document.body.classList.add('in-lesson');
    renderStep();
    stopTimer();
  }

  /* ================= 학습 시간 ================= */
  // 공부 화면(학습·복습·레벨테스트·급수 시험)을 실제로 보고 있는 시간만 셉니다.
  // 다른 창으로 가거나 화면이 꺼졌을 때, 30초 동안 아무 입력이 없을 때는 세지 않아요.
  const STUDY_SCREENS = ['lesson', 'extra', 'relearn', 'weekly', 'review', 'oldreview', 'level', 'test'];
  const IDLE_LIMIT = 30 * 1000;
  const CHEER_AT = 5 * 60;
  const CHEERS = [
    '벌써 5분이 넘었어요! 꾸준히 하는 힘이 진짜 실력이 돼요.',
    '5분 넘게 집중했어요! 오늘도 한 걸음 더 자랐어요.',
    '대단해요! 끝까지 해내는 모습이 정말 멋져요.',
    '5분을 넘겼어요! 이렇게 조금씩 쌓이면 어휘가 쑥쑥 늘어요.',
    '오늘 공부한 시간이 내일의 실력이 돼요. 계속 힘내요!',
    '와, 5분 넘게 공부했어요! 한자 박사가 되는 길에 성큼 다가섰어요.',
  ];
  let lastInput = Date.now();
  ['pointerdown', 'keydown', 'touchstart', 'input'].forEach((ev) => document.addEventListener(ev, () => { lastInput = Date.now(); }, true));
  const fmtTime = (sec) => {
    sec = Math.round(sec || 0);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s2 = sec % 60;
    return h ? `${h}시간 ${m}분` : m ? `${m}분${s2 ? ` ${s2}초` : ''}` : `${s2}초`;
  };
  const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const todaySecs = (st = S) => (st.time || {})[fmt(today())] || 0;
  const totalSecs = (st = S, upTo = null) => Object.keys(st.time || {}).filter((d) => !upTo || d <= upTo).reduce((n, d) => n + st.time[d], 0);
  const cheerOf = (ds) => CHEERS[[...ds].reduce((n, ch) => n + ch.charCodeAt(0), 0) % CHEERS.length];
  let unsaved = 0;
  setInterval(() => {
    const screen = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (!user || !STUDY_SCREENS.includes(screen) || document.visibilityState !== 'visible') return;
    if (Date.now() - lastInput > IDLE_LIMIT) return;
    const ds = fmt(today());
    S.time = S.time || {};
    S.time[ds] = (S.time[ds] || 0) + 1;
    document.querySelectorAll('.study-clock').forEach((el) => { el.textContent = clock(S.time[ds]); });
    if (S.time[ds] >= CHEER_AT && S.cheerDate !== ds) {
      S.cheerDate = ds;
      showCheer(cheerOf(ds));
      save();
      unsaved = 0;
    } else if (++unsaved >= 15) { save(); unsaved = 0; }
  }, 1000);
  function showCheer(text) {
    document.querySelectorAll('.cheer-toast').forEach((x) => x.remove());
    const el = document.createElement('div');
    el.className = 'cheer-toast';
    el.innerHTML = `<span class="ct-ico">🌟</span><span>${text}</span>`;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('out'), 5000);
    setTimeout(() => el.remove(), 5600);
  }
  const studyClock = () => `<span class="timer" title="오늘 공부한 시간">⏱ <span class="study-clock">${clock(todaySecs())}</span></span>`;
  // 끝 화면에 보여 주는 오늘 학습 시간과 격려
  // 5분이 안 됐을 때 (오늘 한자 학습 끝 화면): 조금 더 해 보자는 격려
  function todayTimeHtml(nudge = false) {
    const sec = todaySecs();
    const ds = fmt(today());
    let note = '';
    if (sec >= CHEER_AT) note = `<div class="cheer">🌟 ${cheerOf(ds)}</div>`;
    else if (nudge) {
      // 짧고 한눈에: 5칸 막대(1칸 = 1분)와 '○분만 더!'
      const left = Math.max(1, Math.ceil((CHEER_AT - sec) / 60));
      const full = Math.min(5, sec / 60);
      const cells = [0, 1, 2, 3, 4].map((k) => `<i style="--f:${Math.max(0, Math.min(1, full - k)) * 100}%"></i>`).join('');
      note = `<div class="goal5" role="img" aria-label="목표 5분까지 ${left}분 남음">
          <div class="g5-bar">${cells}<span class="g5-flag">🏁</span></div>
          <div class="g5-msg">${left}분만 더! 💪</div>
        </div>`;
    }
    return `<div class="time-box">⏱ 오늘 공부한 시간 <b>${fmtTime(sec)}</b>${note}</div>`;
  }

  function nextStep() {
    session.i++;
    renderStep();
    window.scrollTo(0, 0);
  }

  // 오늘 학습 1~6단계 진행 표시
  function trackerHtml(step) {
    if (!['lesson', 'extra'].includes(session.type) || session.plan.newIdx === null || session.plan.newIdx === undefined) return '';
    const cur = STAGES[step.stage] ? STAGES[step.stage].n : 0;
    const passed = step.kind === 'done' || step.stage === 'week';
    return `<div class="tracker">${['learn', 'match', 'cloze', 'check', 'infer', 'write'].map((k) => {
      const s = STAGES[k];
      const cls = passed || (cur && s.n < cur) ? 'done' : s.n === cur ? 'now' : '';
      return `<span class="tk tk-${s.c} ${cls}" title="${s.t}">${cls === 'done' ? '✓' : s.n}</span>`;
    }).join('<i></i>')}</div>`;
  }

  function renderStep() {
    keepSession();
    const step = session.steps[session.i];
    const pct = (session.i / (session.steps.length - 1)) * 100;
    const head = step.kind === 'done' ? '' : `
      <div class="lesson-head">
        <button class="close-x" id="quit" aria-label="그만하기">✕</button>
        <div class="progress"><span style="width:${pct}%"></span></div>
        ${studyClock()}
      </div>${trackerHtml(step)}`;
    const R = {
      learn: renderLearn, match: renderMatch, cloze: renderCloze, check: renderCheck, write: renderWrite,
      infer: renderInfer, pick: renderPick, weekIntro: renderWeekIntro, weekSummary: renderWeekSummary, done: renderDone,
    };
    $app.innerHTML = head + R[step.kind](step);
    const quit = document.getElementById('quit');
    if (quit) quit.addEventListener('click', () => { location.hash = '#/'; });
    const B = {
      learn: bindLearn,
      match: bindMatch, cloze: bindCloze, check: bindCheck, write: bindWrite, infer: bindInfer, pick: bindPick,
      weekIntro: () => document.getElementById('next').addEventListener('click', nextStep),
      weekSummary: () => document.getElementById('next').addEventListener('click', nextStep),
      // 이미 '#/extra' 주소에 있으면 주소가 바뀌지 않아 화면이 넘어가지 않으므로 직접 시작합니다.
      done: () => {
        const more = document.getElementById('more');
        if (more) more.addEventListener('click', () => goHash('#/extra'));
      },
    };
    if (B[step.kind]) B[step.kind](step);
    bindOpen();
  }
  const nextBtn = (label = '다음 →') => `<button class="btn block big" id="next">${label}</button>`;
  function bindNext() {
    const b = document.getElementById('next');
    if (b) { b.addEventListener('click', nextStep); b.focus({ preventScroll: true }); }
  }

  // 1. 오늘의 한자
  // 1. 오늘의 한자: 뜻·소리 버튼을 차례로 눌러 듣고 → 소리 내어 읽기(녹음) → 다음 단계
  const RECORD_MS = 2000;
  function renderLearn(step) {
    const c = C(step.idx);
    step.heard = step.heard || 0;
    const total = hunumPairs(c).length * 2;
    const allHeard = step.heard >= total;
    let rec = '';
    if (allHeard && step.easyOn && !step.recorded && (step.easyDone || !easyMeanText(c))) {
      // 소리 내어 읽도록 이끄는 버튼 (녹음은 하지 않아요): 누르면 2초 동안 막대가 채워지고, 다 채워지면 사라져요
      rec = `<div class="read-box">
        <button type="button" class="btn rec-btn" id="rec" ${step.recording ? 'disabled' : ''}>뜻과 소리를 소리 내어 읽어 보세요</button>
        <div class="rec-bar${step.recording ? ' on' : ''}" aria-hidden="true"><span></span></div>
        <div id="recmsg" class="small muted">${step.recording ? `"${hunum(c)}" 소리 내어 읽어요…` : ''}</div>
      </div>`;
    }
    return `<div class="card lesson-card">${stageHtml('learn')}${charHeadHtml(c, step)}
      ${isRedo(c.idx) ? '<p class="center redo-note">🔁 다시 배우는 한자예요. 이번에는 끝까지 모두 맞혀 봐요!</p>' : ''}
      ${allHeard ? (!step.easyOn ? '<p class="center tip">👂 끝까지 들어 보세요.</p>' : step.easyDone || !easyMeanText(c) ? '' : '<p class="center tip">📜 훈장님 가르침을 끝까지 읽어 보세요.</p>') : `<p class="center tip">👆 <b>뜻</b>과 <b>소리</b> 칸을 <b>차례대로</b> 눌러 들어 보세요.</p>`}
      <div id="fb"></div>
      ${rec}
      <p class="center tts-link"><button type="button" class="linkbtn small" id="tts-help">🔇 소리가 안 들려요</button></p>
      ${step.recorded ? nextBtn('활용 어휘 만나러 가기 →') : ''}</div>`;
  }
  // 읽어 주기. onEnd는 다 읽은 뒤(소리를 낼 수 없는 기기에서는 읽는 데 걸릴 만큼 기다린 뒤) 한 번 불러요
  /* ---------- 읽어 주기 (기기의 음성 합성) ---------- */
  // 기기마다 다른 문제를 피해요:
  //  - 목소리 목록이 늦게 오는 기기: voiceschanged를 기다렸다가 한국어 목소리를 골라요
  //  - 말하던 것을 멈추고 바로 다시 말하면 소리가 안 나는 기기(안드로이드 크롬): 멈춘 뒤 잠깐 쉬고 말해요
  //  - 말하기 객체가 지워져 끝 신호가 안 오는 기기: 객체를 붙잡아 둬요
  //  - 잠깐 멈춤 상태로 굳는 기기: resume()으로 깨워요
  let koVoice = null;
  const pickVoice = () => {
    try {
      const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
      koVoice = vs.find((x) => /^ko[-_]KR/i.test(x.lang) && x.localService) || vs.find((x) => /^ko/i.test(x.lang)) || null;
      return vs;
    } catch (e) { return []; }
  };
  if (window.speechSynthesis) {
    pickVoice();
    try { speechSynthesis.addEventListener('voiceschanged', pickVoice); } catch (e) { speechSynthesis.onvoiceschanged = pickVoice; }
  }
  // 소리를 낼 수 있는지: 'ok' | 'novoice'(한국어 목소리 없음) | 'none'(읽어 주기 기능 없음) | 'unknown'
  function ttsStatus() {
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return 'none';
    const vs = pickVoice();
    if (!vs.length) return 'unknown';
    return koVoice ? 'ok' : 'novoice';
  }
  let speakingU = null;
  function speak(text, onEnd) {
    let done = false;
    const end = () => { if (!done) { done = true; if (onEnd) onEnd(); } };
    const guess = 900 + text.replace(/\s/g, '').length * 260;
    try {
      if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') { ttsFailed(); setTimeout(end, guess); return; }
      const busy = speechSynthesis.speaking || speechSynthesis.pending;
      if (busy) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR';
      u.rate = 0.85;
      u.volume = 1;
      if (!koVoice) pickVoice();
      if (koVoice) u.voice = koVoice;
      let started = false;
      u.onstart = () => { started = true; ttsWorked(); };
      u.onend = () => { started = true; end(); };
      // 마지막 낱말을 읽기 시작하면 그 낱말 길이만큼만 기다렸다가 끝난 것으로 봐요 (onend가 늦게 오는 기기에서 기다리지 않게)
      const lastAt = text.trimEnd().search(/[^\s,.]+[\s,.]*$/);
      const lastLen = text.slice(lastAt).replace(/[\s,.]/g, '').length;
      u.onboundary = (e) => { started = true; if (e.charIndex >= lastAt) setTimeout(end, 150 + lastLen * 280); };
      u.onerror = (e) => { if (!e || e.error !== 'interrupted') ttsFailed(); setTimeout(end, guess); }; // 소리가 나지 않아도 읽는 시간만큼 기다려요
      speakingU = u; // 지워지지 않게 붙잡아 둬요
      const go = () => {
        try { speechSynthesis.resume(); } catch (e) { /* 무시 */ }
        speechSynthesis.speak(u);
        // 1.5초가 지나도 말을 시작하지 않으면 이 기기에서는 소리가 안 나는 거예요
        setTimeout(() => { if (!started && !done) ttsFailed(); }, 1500);
      };
      if (busy) setTimeout(go, 80); else go();
      setTimeout(end, guess + 2500); // onend가 오지 않는 기기를 위한 안전장치
    } catch (e) { ttsFailed(); setTimeout(end, guess); }
  }
  // 소리가 안 나는 기기에서는 한 번 안내해요 (이 기기에 기억)
  let ttsOkSeen = false;
  function ttsWorked() { ttsOkSeen = true; }
  function ttsFailed() {
    if (ttsOkSeen) return;
    if (lsGet('everyday-hanja:tts-note')) return;
    lsSet('everyday-hanja:tts-note', '1');
    setTimeout(() => openTtsHelp(), 300);
  }
  function ttsHelpHtml() {
    const st = ttsStatus();
    const ua = navigator.userAgent;
    const inApp = /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\//i.test(ua);
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const samsung = /SamsungBrowser/i.test(ua);
    const tips = [];
    if (inApp) tips.push('지금 <b>카카오톡·네이버 같은 앱 안의 창</b>으로 열었어요. 오른쪽 위 메뉴에서 <b>"다른 브라우저로 열기"</b>를 눌러 <b>크롬</b>이나 <b>삼성 인터넷</b>으로 열어 주세요.');
    tips.push('기기의 <b>소리(미디어 음량)</b>가 켜져 있는지, <b>무음·방해 금지 모드</b>가 아닌지 확인해 주세요.');
    if (ios) tips.push('아이패드는 <b>설정 › 손쉬운 사용 › 읽기 및 말하기 › 음성</b>에서 <b>한국어</b> 목소리를 내려받아 주세요. 옆면의 무음 스위치도 확인해 주세요.');
    else tips.push(`안드로이드 태블릿은 <b>설정 › 일반(또는 접근성) › 텍스트 음성 변환(TTS)</b>에서 기본 엔진을 <b>${samsung ? '삼성 TTS 또는 ' : ''}Google 음성 서비스</b>로 고르고, <b>언어를 한국어</b>로 정한 뒤 <b>한국어 음성 데이터를 설치</b>해 주세요.`);
    tips.push('그래도 안 되면 <b>크롬</b> 브라우저 최신 버전으로 열어 주세요.');
    const stTxt = { ok: '✅ 이 기기에는 한국어 목소리가 있어요.', novoice: '⚠️ 이 기기에는 한국어 목소리가 없어요.', none: '⚠️ 이 브라우저는 읽어 주기 기능이 없어요.', unknown: '⚠️ 이 기기에서 읽어 주는 목소리를 찾지 못했어요.' }[st];
    return `<p class="small">${stTxt}${koVoice ? ` <span class="muted">(${esc(koVoice.name)})</span>` : ''}</p><ol class="plain small tts-tips">${tips.map((t) => `<li>${t}</li>`).join('')}</ol>
      <p class="small muted">소리가 나지 않아도 학습은 그대로 할 수 있어요. 뜻과 소리를 눈으로 읽고 소리 내어 따라 읽어 보세요.</p>`;
  }
  function openTtsHelp() {
    if (document.querySelector('.tts-pop')) return;
    const back = document.createElement('div');
    back.className = 'modal-back center';
    back.innerHTML = `<div class="modal note-pop tts-pop" role="dialog" aria-modal="true">
      <div class="np-head">🔇 읽어 주는 소리가 안 들리나요?</div>
      ${ttsHelpHtml()}
      <div class="row" style="gap:8px"><button class="btn soft" id="tts-test">🔊 다시 들어 보기</button><button class="btn" id="tts-ok" style="flex:1">알겠어요</button></div>
    </div>`;
    const close = () => back.remove();
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.querySelector('#tts-ok').addEventListener('click', close);
    back.querySelector('#tts-test').addEventListener('click', () => speak('가르칠 교, 학교 교'));
    document.body.appendChild(back);
  }

  let typeTimer = null;
  const TYPE_MS = 100; // 한 글자에 걸리는 시간 (0.1초)
  function typeEasy(step) {
    clearInterval(typeTimer);
    const c = C(step.idx);
    const box = $app.querySelector('.easy-mean.typing');
    if (!box || step.easyDone) return;
    const txtEl = box.querySelector('.em-txt');
    const exP = box.querySelector('.em-ex');
    const exEl = box.querySelector('.em-ex-t');
    const plain = easyMeanText(c).replace(/[「」]/g, '');
    const ex = typeof EASY_EXAMPLES !== 'undefined' && EASY_EXAMPLES[c.h] ? EASY_EXAMPLES[c.h][0] : '';
    const parts = [...plain];
    const exParts = [...ex];
    const total = parts.length + exParts.length;
    step.easyPos = step.easyPos || 0;
    const draw = () => {
      const k = step.easyPos;
      txtEl.textContent = parts.slice(0, k).join('');
      if (exEl && k > parts.length) { exP.hidden = false; box.classList.add('on-ex'); exEl.textContent = exParts.slice(0, k - parts.length).join(''); }
    };
    draw();
    typeTimer = setInterval(() => {
      if (!document.body.contains(txtEl)) { clearInterval(typeTimer); return; }
      step.easyPos += 1;
      draw();
      if (step.easyPos >= total) {
        clearInterval(typeTimer);
        step.easyDone = true;
        setTimeout(() => { if (session && session.steps[session.i] === step) renderStep(); }, 400);
      }
    }, TYPE_MS);
  }
  function bindLearn(step) {
    const c = C(step.idx);
    typeEasy(step);
    const th = document.getElementById('tts-help');
    if (th) th.addEventListener('click', openTtsHelp);
    const pairs = hunumPairs(c);
    const texts = pairs.flatMap(([m, s]) => [m, s]);
    $app.querySelectorAll('[data-say]').forEach((b) => b.addEventListener('click', () => {
      const k = +b.dataset.say;
      // 마지막 칸을 다 읽어 준 뒤에 훈장님 가르침이 나타나요
      speak(texts[k], k === texts.length - 1 ? () => { if (step.heard >= texts.length && !step.easyOn) { step.easyOn = true; if (session && session.steps[session.i] === step) renderStep(); } } : undefined);
      if (k === step.heard) { step.heard++; renderStep(); }
      else if (k > step.heard) {
        b.classList.add('shake');
        setTimeout(() => b.classList.remove('shake'), 500);
        document.getElementById('fb').innerHTML = `<div class="feedback no">${step.heard % 2 === 0 ? '<b>뜻</b>' : '<b>소리</b>'} 칸부터 눌러요.</div>`;
      }
    }));
    const recBtn = document.getElementById('rec');
    if (recBtn) recBtn.addEventListener('click', () => {
      if (step.recording || step.recorded) return;
      step.recording = true;
      recBtn.disabled = true;
      $app.querySelector('.rec-bar').classList.add('on');
      document.getElementById('recmsg').textContent = `"${hunum(c)}" 소리 내어 읽어요…`;
      setTimeout(() => {
        step.recording = false;
        step.recorded = true;
        if (session && session.steps[session.i] === step) renderStep();
      }, RECORD_MS);
    });
    const next = document.getElementById('next');
    if (next) next.addEventListener('click', () => { commitLearn(step.idx); nextStep(); });
  }

  // 선생님 캐릭터가 문제 위에 잠깐 나타나 한마디 해요
  const TEACHER_SVG = `<svg viewBox="0 0 120 120" aria-hidden="true">
    <path d="M24 40 L30 14 L46 30 Z M96 40 L90 14 L74 30 Z" fill="#8a5a36"/>
    <ellipse cx="60" cy="70" rx="40" ry="44" fill="#a8703f"/>
    <ellipse cx="60" cy="84" rx="25" ry="27" fill="#f3dcb8"/>
    <path d="M44 74q4 4 8 0M56 82q4 4 8 0M68 74q4 4 8 0M50 92q4 4 8 0M62 92q4 4 8 0" fill="none" stroke="#c9a77a" stroke-width="2" stroke-linecap="round"/>
    <circle cx="42" cy="52" r="16" fill="#fff"/><circle cx="78" cy="52" r="16" fill="#fff"/>
    <circle cx="42" cy="52" r="17" fill="none" stroke="#3b3b4f" stroke-width="3"/><circle cx="78" cy="52" r="17" fill="none" stroke="#3b3b4f" stroke-width="3"/>
    <path d="M59 50h2" stroke="#3b3b4f" stroke-width="3" stroke-linecap="round"/>
    <circle cx="44" cy="53" r="6.5" fill="#2b2118"/><circle cx="76" cy="53" r="6.5" fill="#2b2118"/>
    <circle cx="46" cy="51" r="2.2" fill="#fff"/><circle cx="78" cy="51" r="2.2" fill="#fff"/>
    <path d="M54 62 L66 62 L60 72 Z" fill="#f2a33a" stroke="#d8862a" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M22 72q-6 18 6 32M98 72q6 18-6 32" fill="none" stroke="#8a5a36" stroke-width="7" stroke-linecap="round"/>
    <path d="M30 22 L60 10 L90 22 L60 32 Z" fill="#2f3550"/><path d="M60 22v0M86 23v12" stroke="#2f3550" stroke-width="2"/>
    <circle cx="86" cy="37" r="3" fill="#f5b72f"/></svg>`;
  function teacherSays(html, ms = 2600) {
    // 화면이 다시 그려져도 사라지지 않도록 문서에 붙이고, 문제 카드 위쪽에 맞춰 놓아요
    const card = $app.querySelector('.lesson-card');
    if (!card) return;
    let pop = document.querySelector('.teacher-pop');
    if (!pop) {
      pop = document.createElement('div');
      pop.className = 'teacher-pop';
      pop.setAttribute('role', 'status');
      document.body.appendChild(pop);
    }
    const r = card.getBoundingClientRect();
    pop.style.top = `${Math.max(12, r.top + 64)}px`;
    pop.style.left = `${r.left + 8}px`;
    pop.style.width = `${r.width - 16}px`;
    pop.innerHTML = `<div class="tp-face">${TEACHER_SVG}</div><div class="tp-bubble">${html}</div>`;
    pop.classList.remove('show');
    void pop.offsetWidth;
    pop.classList.add('show');
    clearTimeout(pop._t);
    pop._t = setTimeout(() => pop.classList.remove('show'), ms);
  }

  // 2. 활용 어휘 ① — 왼쪽(한자+음훈)과 오른쪽(뜻)을 선으로 연결
  function renderMatch(step) {
    const c = C(step.idx);
    const all = step.done.length === c.words.length;
    const left = c.words.map((w, k) => {
      const ok = step.done.includes(k);
      return `<button class="mbox ml${ok ? ' ok' : ''}${step.selL === k ? ' sel' : ''}${step.reading === k ? ' reading' : ''}" data-w="${k}" ${ok ? 'disabled' : ''}>
        ${wordCharsHtml(w, c.h).replace('class="wchars"', `class="wchars one-line n${[...w.word].length}"`)}<span class="dot"></span></button>`;
    }).join('');
    const right = step.order.filter((k) => k >= 0 || step.decoy).map((k) => {
      if (k < 0) {
        // 함정 뜻: 다 이으면 '짝이 없는 뜻'으로 흐리게 남아요
        return `<button class="mbox mr decoy${all ? ' left-over' : ''}${step.selR === k ? ' sel' : ''}" data-m="-1" ${all ? 'disabled' : ''}>
          <span class="dot"></span><span class="mtext">${step.decoy.mean}${all ? `<small class="decoy-note">짝이 없는 뜻이에요 (${esc(step.decoy.read)})</small>` : ''}</span></button>`;
      }
      const ok = step.done.includes(k);
      return `<button class="mbox mr${ok ? ' ok' : ''}${step.selR === k ? ' sel' : ''}" data-m="${k}" ${ok ? 'disabled' : ''}>
        <span class="dot"></span><span class="mtext">${c.words[k].mean}</span></button>`;
    }).join('');
    return `<div class="card lesson-card">${stageHtml('match')}
      <p class="guide">${all ? '🎉 모두 연결했어요!'
        : `<b>어휘 카드</b>를 눌러 글자마다 <b>뜻과 소리</b>를 들은 뒤, 알맞은 <b>뜻</b>을 눌러 <b>선으로 연결</b>해요.${step.decoy ? ' <span class="decoy-tip">뜻 하나는 짝이 없어요!</span>' : ''}`}</p>
      <div class="mboard" id="mboard">
        <div class="mcol">${left}</div>
        <div class="mcol">${right}</div>
        <svg class="mlines" id="mlines" aria-hidden="true"></svg>
      </div>
      <div id="fb"></div>
      ${all ? nextBtn('빈칸 채우기 →') : ''}
    </div>`;
  }
  const LINE_COLORS = ['var(--s2)', 'var(--s1)', 'var(--s4)', 'var(--s3)'];
  function drawLines() {
    const board = document.getElementById('mboard');
    const svg = document.getElementById('mlines');
    const step = session && session.steps[session.i];
    if (!board || !svg || !step || step.kind !== 'match') return;
    const b = board.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`);
    svg.innerHTML = step.done.map((k, n) => {
      const L = board.querySelector(`[data-w="${k}"]`).getBoundingClientRect();
      const R = board.querySelector(`[data-m="${k}"]`).getBoundingClientRect();
      const x1 = L.right - b.left, y1 = L.top + L.height / 2 - b.top;
      const x2 = R.left - b.left, y2 = R.top + R.height / 2 - b.top;
      const col = LINE_COLORS[n % LINE_COLORS.length];
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="4" stroke-linecap="round"/>
        <circle cx="${x1}" cy="${y1}" r="6" fill="${col}"/><circle cx="${x2}" cy="${y2}" r="6" fill="${col}"/>`;
    }).join('');
  }
  window.addEventListener('resize', drawLines);
  // 어휘 카드의 글자가 한 줄에 들어가도록 카드 폭에 맞춰 글자 크기를 줄여요
  function fitOneLine() {
    $app.querySelectorAll('.wchars.one-line').forEach((el) => {
      let fit = 1;
      el.style.setProperty('--fit', fit);
      while (el.scrollWidth > el.clientWidth + 1 && fit > 0.7) { fit -= 0.04; el.style.setProperty('--fit', fit.toFixed(2)); }
    });
  }
  window.addEventListener('resize', () => { if ($app.querySelector('.wchars.one-line')) fitOneLine(); });
  function bindMatch(step) {
    const c = C(step.idx);
    fitOneLine();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitOneLine);
    requestAnimationFrame(drawLines);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawLines);
    if (step.done.length === c.words.length) { bindNext(); return; }
    const tryPair = () => {
      if (step.selL === null || step.selR === null) return renderStep();
      if (step.selL === step.selR) {
        const w = c.words[step.selL];
        step.done.push(step.selL);
        step.selL = step.selR = null;
        renderStep();
        // 설명이 필요한 낱말이면 카드를 띄워요 (같은 설명은 한 번만)
        step.notes = step.notes || [];
        const notes = wordNote(w).filter((n) => n.key.startsWith('w:') || !step.notes.includes(n.key));
        if (notes.length) { notes.forEach((n) => step.notes.push(n.key)); openNotePop(w, notes, c.h); }
      } else {
        const w = c.words[step.selL];
        const L = $app.querySelector(`[data-w="${step.selL}"]`);
        const R = $app.querySelector(`[data-m="${step.selR}"]`);
        [L, R].forEach((x) => x.classList.add('shake', 'bad'));
        document.getElementById('fb').innerHTML = '';
        teacherSays('천천히 다시<br>생각해 봐요!');
        step.selL = step.selR = null;
        setTimeout(() => { [L, R].forEach((x) => x.classList.remove('shake', 'bad', 'sel')); }, 600);
        // 아무거나 눌러 맞히지 않도록 3초 동안 멈춰요 (그동안 음훈을 읽어 봐요)
        const board = document.getElementById('mboard');
        board.classList.add('locked');
        setTimeout(() => board.classList.remove('locked'), 3000);
      }
    };
    const locked = () => document.getElementById('mboard').classList.contains('locked');
    // 어휘 카드를 누르면 글자마다 '뜻 소리'를 읽어 주고, 다 읽으면 뜻 카드와 연결할 수 있어요
    $app.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => {
      if (locked() || step.reading !== undefined && step.reading !== null) return;
      const k = +b.dataset.w;
      const w = c.words[k];
      step.reading = k;
      step.selL = null;
      step.selR = null;
      renderStep();
      speak(wordParts(w).map((p) => `${p.m} ${p.s}`).join(', '), () => {
        if (session.steps[session.i] !== step || step.reading !== k) return;
        step.reading = null;
        step.selL = k;
        renderStep();
      });
    }));
    $app.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => {
      if (locked()) return;
      if (step.reading !== undefined && step.reading !== null) {
        teacherSays('끝까지 듣고,<br>천천히 생각해 봐요!');
        return;
      }
      if (step.selL === null) {
        document.getElementById('fb').innerHTML = '<div class="feedback no">먼저 왼쪽 <b>어휘 카드</b>를 눌러 들어 봐요.</div>';
        return;
      }
      step.selR = +b.dataset.m;
      tryPair();
    }));
  }

  // 3. 활용 어휘 ② — 빈칸에 알맞은 어휘 넣기
  function renderCloze(step) {
    const c = C(step.idx);
    const all = step.filled.length === c.words.length;
    const bank = c.words.map((w, k) => {
      const used = step.filled.includes(k);
      // 쓴 보기도 그대로 남겨 두어, 마지막 빈칸도 4개 가운데에서 골라야 해요
      return `<button class="chip bank${used ? ' used' : ''}" data-k="${k}" ${all ? 'disabled' : ''}>
        <b>${w.read}</b><small class="hanja">${w.word}</small></button>`;
    }).join('');
    const items = step.order.map((k, n) => {
      const { before, after } = blankSentence(c, k);
      const filled = step.filled.includes(k);
      const cur = !all && step.cur === k;
      return `<li class="cz${cur ? ' cur' : ''}${filled ? ' ok' : ''}" data-s="${k}"><span class="cz-n">${n + 1}</span>
        <span>${esc(before)}<span class="blank">${filled ? c.words[k].read : cur ? '?' : '&nbsp;&nbsp;&nbsp;'}</span>${esc(after)}</span></li>`;
    }).join('');
    return `<div class="card lesson-card">${stageHtml('cloze')}
      <p class="guide">${all ? '🎉 빈칸을 모두 채웠어요!' : '빈칸에 들어갈 알맞은 <b>활용 어휘</b>를 위의 보기에서 골라요.'}</p>
      <div class="bank-wrap"><div class="bank-title">활용 어휘 (보기)</div><div class="chips">${bank}</div></div>
      <ol class="cloze">${items}</ol>
      <div id="fb"></div>
      ${all ? nextBtn('확인하기 →') : ''}
    </div>`;
  }
  function bindCloze(step) {
    const c = C(step.idx);
    if (step.filled.length === c.words.length) { bindNext(); return; }
    $app.querySelectorAll('[data-s]').forEach((li) => li.addEventListener('click', () => {
      const k = +li.dataset.s;
      if (!step.filled.includes(k)) { step.cur = k; renderStep(); }
    }));
    $app.querySelectorAll('.bank').forEach((b) => b.addEventListener('click', () => {
      const k = +b.dataset.k;
      if (k === step.cur) {
        step.filled.push(k);
        const left = step.order.filter((x) => !step.filled.includes(x));
        step.cur = left.length ? left[0] : null;
        renderStep();
      } else {
        b.classList.add('shake', 'bad');
        setTimeout(() => b.classList.remove('shake', 'bad'), 600);
        teacherSays('천천히 다시<br>생각해 봐요!');
      }
    }));
  }

  // 4. 확인하기 — 한글 어휘의 표시된 글자에 쓰인 한자의 뜻과 음 쓰기 (바로 채점, 틀리면 해설)
  function wordQuestionHtml(c, w, mark = '') {
    return `<div class="quiz-q${mark ? ' graded' : ''}">${mark}
        <div class="qword">${hangulMarked(c, w)}</div>
        <div class="qhint">뜻: ${w.mean}</div>
        <div class="prompt"><mark>색으로 표시된 글자</mark>에 쓰인 한자의 <b>뜻(훈)</b>과 <b>음</b>을 쓰세요.</div>
      </div>`;
  }
  // 4·5단계: 처음 제출하면 '검토하세요.'를 보여 주고, 한 번 더 눌러야 채점해요
  const REVIEW_MSG = '<div class="feedback review-ask">🧐 검토하세요.</div>';
  const REVIEW_BTN = '검토했어요, 제출하기';
  function renderCheck(step) {
    const c = C(step.idx);
    const next = session.steps[session.i + 1] || {};
    const nextLabel = next.kind === 'check' ? '다음 문제 →' : next.kind === 'infer' ? '어휘 탐정 →' : '다음 →';
    return `<div class="card lesson-card">${stageHtml(step.stage)}
      ${step.old ? `<p class="small muted center">${c.gradeName}에서 공부한 한자예요</p>` : step.stage === 'review' ? '<p class="small muted center">어제 배운 한자예요</p>' : step.stage === 'missed' ? '<p class="small muted center">전에 틀렸던 한자예요</p>' : ''}
      ${wordQuestionHtml(c, step.word, step.graded ? stampHtml(step.ok) : '')}
      <form id="f" autocomplete="off">
        <div class="exam-inputs">
          <div><label for="m">뜻 (훈)</label><input id="m" lang="ko" value="${esc(step.m)}" ${step.graded ? 'readonly' : ''}></div>
          <div><label for="s">음 (소리)</label><input id="s" lang="ko" value="${esc(step.s)}" ${step.graded ? 'readonly' : ''}></div>
        </div>
        <div id="fb">${step.graded ? checkFeedback(step) : step.reviewed ? REVIEW_MSG : ''}</div>
        ${step.graded ? nextBtn(nextLabel) : `<button class="btn block big" id="go">${step.reviewed ? REVIEW_BTN : '정답 확인'}</button>`}
      </form>
    </div>`;
  }
  function checkFeedback(step) {
    const c = C(step.idx);
    const w = step.word;
    const { syl } = targetPos(c, w);
    const own = charHunum(c.h, syl);
    if (step.ok) return `<div class="explain"><div class="solve">'${w.read}'의 '${syl}'${josa(syl, '은')} <b>${own.m} ${own.s}</b>(<span class="hj">${c.h}</span>)${josa(own.s, '이에요')}.</div></div>`;
    const why = [];
    if (!step.okM) why.push(`뜻을 <b>'${esc(step.m)}'</b>${josa(step.m, '이라고')} 썼어요. 이 글자의 뜻(훈)은 <b>'${c.meanings.join(', ')}'</b>${josa(c.meanings.join(', '), '이에요')}.`);
    if (!step.okS) why.push(`음을 <b>'${esc(step.s)}'</b>${josa(step.s, '이라고')} 썼어요. 이 글자의 소리(음)는 <b>'${c.sounds.join(', ')}'</b>${josa(c.sounds.join(', '), '이에요')}.`);
    if (!c.sounds.includes(syl)) why.push(`'${w.read}'에서는 '${syl}'${josa(syl, '으로')} 읽지만 본래 소리는 '${c.sounds[0]}'${josa(c.sounds[0], '이에요')}. (두음 법칙)`);
    return `<div class="explain"><div class="answer">정답 <b>${own.m} ${own.s}</b>(<span class="hj">${c.h}</span>)</div><div class="why"><b>틀린 까닭</b> ${why.join(' ')}</div>
      <div class="solve"><b>해설</b> ${breakdown(w)}<br>'${w.read}'의 '${targetPos(c, w).syl}'${josa(targetPos(c, w).syl, '은')} <span class="hj">${c.h}</span>(${own.m} ${own.s})${josa(own.s, '이에요')}.</div></div>`;
  }
  function bindCheck(step) {
    if (step.graded) { bindNext(); return; }
    const c = C(step.idx);
    const m = document.getElementById('m');
    const s = document.getElementById('s');
    m.focus();
    document.getElementById('f').addEventListener('submit', (e) => {
      e.preventDefault();
      step.m = m.value.trim();
      step.s = s.value.trim();
      if (!step.m || !step.s) {
        document.getElementById('fb').innerHTML = '<div class="feedback no">뜻과 음을 모두 써 주세요. 모르면 짐작해서 써도 괜찮아요!</div>';
        (step.m ? s : m).focus();
        return;
      }
      if (step.stage === 'check' && !step.reviewed) {
        step.reviewed = true;
        save();
        document.getElementById('fb').innerHTML = REVIEW_MSG;
        document.getElementById('go').textContent = REVIEW_BTN;
        return;
      }
      step.okM = meaningOk(c, step.m);
      step.okS = soundOk(c, step.s);
      step.ok = step.okM && step.okS;
      step.graded = true;
      score(step.ok, step.idx);
      if (step.old) S.oldSeen = Object.assign(S.oldSeen || {}, { [step.idx]: fmt(today()) });
      // 오늘 학습 기록에만 남겨요 (급수 시험 뒤 '다시 보기'의 확인하기는 학습 계획이 아니에요)
      else if (S.log[session.date] && session.plan && step.idx === session.plan.newIdx) S.log[session.date].check = step.ok;
      save();
      renderStep();
    });
  }

  // 5. 적용하기 — 짧은 글짓기
  // 글짓기에 넣을 낱말: 5단계 어휘 탐정에서 만난 어휘
  const writeWords = (c) => { const x = INFER_WORDS[c.h]; return [{ word: x[0], read: x[1], mean: x[4][0] }]; };
  function usedWord(c, text) {
    const t = text.replace(/\s/g, '');
    return writeWords(c).find((w) => t.includes(plainRead(w)) || t.includes(w.word)) || null;
  }
  /* ---------- 글짓기 첨삭: 정해진 규칙으로 바로 고쳐 줘요 ---------- */
  // 자주 틀리는 낱말 [틀린 말, 바른 말]
  const SPELL = [
    ['됬', '됐'], ['되요', '돼요'], ['안되요', '안 돼요'], ['안돼', '안 돼'], ['뵈요', '봬요'],
    ['할께', '할게'], ['줄께', '줄게'], ['갈께', '갈게'], ['볼께', '볼게'], ['올께', '올게'], ['먹을께', '먹을게'], ['읽을께', '읽을게'], ['도와줄께', '도와줄게'],
    ['할려고', '하려고'], ['갈려고', '가려고'], ['볼려고', '보려고'], ['먹을려고', '먹으려고'],
    ['몇일', '며칠'], ['몇 일', '며칠'], ['어떻해', '어떡해'], ['금새', '금세'], ['오랫만', '오랜만'], ['설겆이', '설거지'], ['희안', '희한'],
    ['역활', '역할'], ['깨끗히', '깨끗이'], ['일일히', '일일이'], ['곰곰히', '곰곰이'], ['틈틈히', '틈틈이'], ['왠일', '웬일'], ['왠만', '웬만'], ['웬지', '왠지'],
    ['어의없', '어이없'], ['문안하', '무난하'], ['설레임', '설렘'], ['가르키', '가리키'], ['안밖', '안팎'], ['그리고나서', '그러고 나서'], ['읍니다', '습니다'],
    ['않하', '안 하'], ['않해', '안 해'], ['않했', '안 했'], ['않가', '안 가'], ['않갔', '안 갔'], ['않와', '안 와'], ['않왔', '안 왔'],
    ['않먹', '안 먹'], ['않좋', '안 좋'], ['않돼', '안 돼'], ['않되', '안 되'], ['않보', '안 보'], ['않봤', '안 봤'],
  ];
  // 배운 낱말 뒤에 붙는 조사 [받침 있을 때, 없을 때]
  const JOSA_PAIRS = [['으로', '로'], ['이랑', '랑'], ['이나', '나'], ['을', '를'], ['은', '는'], ['과', '와'], ['이', '가']];
  const SPACE_JOSA = ['에서는', '에서도', '에게는', '에서', '에게', '에는', '에도', '을', '를', '은', '는', '에'];
  function proofread(c, text) {
    const fixes = [];
    const add = (i, len, to, why) => fixes.push({ i, len, to, why });
    // 1. 자주 틀리는 낱말
    SPELL.forEach(([bad, good]) => {
      let i = text.indexOf(bad);
      while (i >= 0) { add(i, bad.length, good, `'${bad}'${josa(bad, '은')} <b>'${good}'</b>${josa(good, '이')} 바른 말이에요.`); i = text.indexOf(bad, i + bad.length); }
    });
    // 2. 배운 낱말: 알맞은 조사, 조사는 붙여 쓰고 그 뒤는 띄어 쓰기
    writeWords(c).forEach((w) => {
      const word = plainRead(w);
      const jong = jongOf(word.slice(-1));
      let i = text.indexOf(word);
      while (i >= 0) {
        const at = i + word.length;
        const rest = text.slice(at);
        const pair = JOSA_PAIRS.find(([a, b]) => new RegExp(`^(${a}|${b})(?=[\\s.,!?~]|$)`).test(rest));
        if (pair) {
          const used = rest.match(new RegExp(`^(${pair[0]}|${pair[1]})`))[1];
          const right = pair[0] === '으로' ? (jong && jong !== 8 ? '으로' : '로') : (jong ? pair[0] : pair[1]);
          if (used !== right) add(at, used.length, right, `'${word}' 뒤에는 <b>'${right}'</b>${josa(right, '이')} 어울려요. (${word}${right})`);
        }
        const sp = rest.match(/^ +/);
        if (sp && SPACE_JOSA.concat(['가', '와', '과', '도', '의', '로', '으로', '만']).some((j) => new RegExp(`^ +${j}(?=[\\s.,!?~]|$)`).test(rest))) {
          add(at, sp[0].length, '', `조사는 앞말에 <b>붙여 써요</b>. (${word}${rest.slice(sp[0].length).match(/^[가-힣]+/)[0]})`);
        }
        const ey = rest.match(/^(이에요|예요|에요)(?=[\s.,!?~]|$)/);
        if (ey && ey[1] !== (jong ? '이에요' : '예요')) add(at, ey[1].length, jong ? '이에요' : '예요', `'${word}' 뒤에는 <b>'${jong ? '이에요' : '예요'}'</b>를 써요. (${word}${jong ? '이에요' : '예요'})`);
        const j = SPACE_JOSA.find((x) => rest.startsWith(x));
        if (j && /^[가-힣]/.test(rest.slice(j.length)) && !(j === '에' && rest[1] === '요')) {
          add(at + j.length, 0, ' ', `'${word}${j}' 다음은 <b>띄어 써요</b>.`);
        }
        i = text.indexOf(word, at);
      }
    });
    // 띄어 쓴 조사: 선생님 께서 → 선생님께서
    const re0 = /([가-힣]+) +(께서|에게서|에게|한테|에서는|에서)(?=[\s.,!?~]|$)/g;
    let m0;
    while ((m0 = re0.exec(text))) add(m0.index + m0[1].length, m0[0].length - m0[1].length - m0[2].length, '', `조사는 앞말에 <b>붙여 써요</b>. (${m0[1]}${m0[2]})`);
    // 3. 문장 부호: 부호 앞 빈칸은 지우고, 글 끝에는 마침표
    let m;
    const re = / +(?=[.,!?])/g;
    while ((m = re.exec(text))) add(m.index, m[0].length, '', '문장 부호는 앞말에 <b>붙여 써요</b>.');
    const re2 = / {2,}/g;
    while ((m = re2.exec(text))) add(m.index + 1, m[0].length - 1, '', '빈칸은 <b>한 칸만</b> 띄어요.');
    if (/[가-힣a-zA-Z0-9)]$/.test(text)) add(text.length, 0, '.', '문장 끝에는 <b>마침표(.)</b>를 찍어요.');
    // 겹치는 것은 앞의 것만
    fixes.sort((a, b) => a.i - b.i || b.len - a.len);
    const list = [];
    fixes.forEach((f) => { const last = list[list.length - 1]; if (!last || f.i >= last.i + last.len + (last.len ? 0 : 1) || (f.i === last.i + last.len && f.len)) list.push(f); });
    let fixed = '';
    let html = '';
    let k = 0;
    list.forEach((f) => {
      fixed += text.slice(k, f.i) + f.to;
      html += esc(text.slice(k, f.i));
      const from = text.slice(f.i, f.i + f.len);
      if (from) html += from.trim() ? `<del>${esc(from)}</del>` : '<del class="sp" title="붙여 써요">⌒</del>';
      if (f.to) html += f.to === ' ' ? '<ins class="sp" title="띄어 써요">∨</ins>' : `<ins>${esc(f.to)}</ins>`;
      k = f.i + f.len;
    });
    fixed += text.slice(k);
    html += esc(text.slice(k));
    const hints = [];
    if (text.length >= 12 && !/\s/.test(text)) hints.push('낱말과 낱말 사이를 <b>띄어 써</b> 보세요.');
    const used = writeWords(c).filter((w) => text.replace(/\s/g, '').includes(plainRead(w)));
    const good = [];
    if (used.length) good.push(`어휘 탐정에서 만난 <b>'${used[0].read}'</b>${josa(used[0].read, '을')} 넣어 썼어요.`);
    if (text.length >= 25) good.push('자세하게 잘 썼어요.');
    return { fixes: list, fixed, html, hints, good, used };
  }
  function proofHtml(c, text) {
    const r = proofread(c, text);
    const whys = [...new Set(r.fixes.map((f) => f.why))];
    const w = r.used[0] || writeWords(c)[0];
    return `<div class="proof">
      <div class="pf-title">✏️ 첨삭</div>
      ${r.good.map((g) => `<div class="pf-good">👍 ${g}</div>`).join('')}
      ${r.fixes.length ? `<div class="pf-text">${r.html}</div>
        <ul class="pf-why">${whys.map((x) => `<li>${x}</li>`).join('')}</ul>` : '<div class="pf-good">🎉 고칠 곳을 찾지 못했어요. 맞춤법과 띄어쓰기가 훌륭해요!</div>'}
      ${r.hints.map((h) => `<div class="pf-hint">💡 ${h}</div>`).join('')}
      <div class="pf-hint">🔎 <b>'${w.read}'</b>의 뜻은 '${w.mean}'${josa(w.mean, '이에요')}. 뜻에 맞게 썼는지 소리 내어 읽어 보세요.</div>
      ${r.fixes.length ? '<button type="button" class="btn ghost block" id="apply">✏️ 고친 대로 바꾸기</button>' : ''}
    </div>`;
  }
  function renderWrite(step) {
    const c = C(step.idx);
    const chips = writeWords(c).map((w) => `<button type="button" class="chip" data-read="${w.read}"><b>${w.read}</b><small>${w.mean}</small></button>`).join('');
    return `<div class="card lesson-card">${stageHtml('write')}
      <p class="guide">5단계 어휘 탐정에서 만난 낱말을 넣어 짧은 글을 지어 보세요. 낱말을 누르면 글에 들어가요.</p>
      <div class="chips">${chips}</div>
      <textarea id="text" class="text-input" rows="3" maxlength="200" placeholder="'${writeWords(c)[0].read}'${josa(writeWords(c)[0].read, '을')} 넣어 내 생활 이야기로 써 보세요.">${esc(step.text)}</textarea>
      <div id="fb">${step.checked && step.checked === step.text ? proofHtml(c, step.text.trim()) : ''}</div>
      <button class="btn block big" id="save">${step.checked && step.checked === step.text ? '글 저장하고 다음 →' : '다 썼어요! 첨삭 받기'}</button>
    </div>`;
  }
  function bindWrite(step) {
    const c = C(step.idx);
    const ta = document.getElementById('text');
    const saveBtn = document.getElementById('save');
    // 글을 고치면 다시 첨삭을 받아요
    const edited = () => {
      step.text = ta.value;
      if (step.checked && step.checked !== step.text) { step.checked = null; document.getElementById('fb').innerHTML = ''; saveBtn.textContent = '다 썼어요! 첨삭 받기'; }
    };
    ta.addEventListener('input', edited);
    const bindApply = () => {
      const ap = document.getElementById('apply');
      if (ap) ap.addEventListener('click', () => {
        ta.value = proofread(c, ta.value.trim()).fixed;
        step.text = ta.value;
        step.checked = step.text;
        document.getElementById('fb').innerHTML = proofHtml(c, step.text);
        bindApply();
      });
    };
    bindApply();
    $app.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
      const pos = ta.selectionStart ?? ta.value.length;
      ta.value = ta.value.slice(0, pos) + b.dataset.read + ta.value.slice(ta.selectionEnd ?? pos);
      edited();
      ta.focus();
    }));
    saveBtn.addEventListener('click', () => {
      const text = ta.value.trim();
      const fb = document.getElementById('fb');
      if (text.length < 5) {
        fb.innerHTML = '<div class="feedback no">조금 더 길게, 한 문장으로 써 보세요.</div>';
        return;
      }
      const w = usedWord(c, text);
      if (!w) {
        fb.innerHTML = `<div class="feedback no">어휘 탐정에서 만난 낱말 '${writeWords(c)[0].read}'${josa(writeWords(c)[0].read, '을')} 넣어 써 보세요.</div>`;
        return;
      }
      if (step.checked !== ta.value) {
        // 먼저 첨삭을 보여 주고, 한 번 더 누르면 저장해요
        step.text = ta.value;
        step.checked = ta.value;
        fb.innerHTML = proofHtml(c, text);
        saveBtn.textContent = '글 저장하고 다음 →';
        bindApply();
        fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      const ds = session.date;
      S.writings = S.writings.filter((x) => !(x.date === ds && x.idx === step.idx));
      S.writings.push({ date: ds, idx: step.idx, word: w.word, text });
      save();
      nextStep();
    });
  }

  // 5. 어휘 탐정(추론) — 짧은 글 속 낯선 어휘의 뜻을 추론 방법(문맥, 아는 한자)로 짐작해 3개 가운데 고르기
  const inferParts = (c) => INFER_WORDS[c.h][2].split('/').map((x) => { const [ch, ...r] = x.split(' '); return { ch, s: r.pop(), m: r.join(' ') }; });
  function renderInfer(step) {
    // 예전 방식(어휘 2개 가운데 고르기)으로 저장된 진행 중 단계는 새 문제로 바꿔요. 이미 답했다면 그 결과를 이어받아요.
    if (!step.word) {
      const was = step.chosen === null ? null : step.chosen === step.answer;
      Object.assign(step, inferQuestion(step.idx));
      if (was !== null) step.chosen = was ? step.answer : step.options.find((o) => o !== step.answer);
    }
    const c = C(step.idx);
    const [, , , text, , clue1, clue2] = INFER_WORDS[c.h];
    const answered = step.chosen !== null;
    const label = `${step.read}(${step.word})`;
    const passage = esc(text).replace(step.read, `<b class="inf-word">${step.read}</b>`);
    const open = (k) => answered || step.open.includes(k);
    const chars = `<div class="wchars">${inferParts(c).map((p) => `<span class="wc${p.ch === c.h ? ' on' : ''}"><b class="hanja">${p.ch}</b><small>${p.m} <strong>${p.s}</strong></small></span>`).join('')}</div>`;
    const clue = (k, title, body) => `<button class="btn ghost block clue-btn${open(k) ? ' on' : ''}" data-clue="${k}" ${answered ? 'disabled' : ''} aria-expanded="${open(k)}">🔎 추론 방법${k}: ${title}</button>
      ${open(k) ? `<div class="clue-box">${body}</div>` : ''}`;
    const opts = step.options.map((o, k) => {
      let cls = '';
      if (answered && o === step.answer) cls = ' correct';
      else if (answered && o === step.chosen) cls = ' wrong';
      else if (!answered && o === step.pick) cls = ' sel';
      return `<button class="opt inf-opt${cls}" data-k="${k}" ${answered ? 'disabled' : ''} aria-pressed="${!answered && o === step.pick}"><span class="opt-n">${k + 1}</span>${o}</button>`;
    }).join('');
    return `<div class="card lesson-card">${stageHtml('infer')}
      <div class="inf-head"><span class="inf-tag">오늘의 어휘 탐정</span><span class="today-chip"><span class="hanja">${c.h}</span> ${hunum(c)}</span></div>
      <h3 class="inf-title">${label}</h3>
      <div class="inf-text">${passage}</div>
      <div class="clues">
        ${clue(1, '문맥에서 단서 찾기', esc(clue1))}
        ${clue(2, '알고 있는 한자 활용하기', `${chars}<p>${esc(clue2)}</p>`)}
      </div>
      <div class="quiz-q inf-q${answered ? ' graded' : ''}">${answered ? stampHtml(step.chosen === step.answer) : ''}
        <div class="prompt">미션. <b>'${label}'</b>${josa(step.read, '은')} 무슨 뜻일까요?</div>
      </div>
      <div class="options">${opts}</div>
      <div id="fb">${answered ? `<div class="explain"><div class="answer">${step.chosen === step.answer ? '⭕ 잘 추론했어요!' : `정답 <b>${step.answer}</b>`}</div>
        <p class="inf-sum"><b>${label}</b> : ${step.answer}</p></div>` : step.reviewed ? REVIEW_MSG : ''}</div>
      ${answered ? '' : `<button class="btn block big" id="go" ${step.pick ? '' : 'disabled'}>${step.reviewed ? REVIEW_BTN : '정답 확인'}</button>`}
      ${answered ? `<button class="btn block big" id="next" ${waitLeft(step) ? 'disabled' : ''}>${waitLeft(step) ? `해설을 읽어 봐요 (<span id="wait">${waitLeft(step)}</span>)` : inferNextLabel()}</button>` : ''}
    </div>`;
  }
  const inferNextLabel = () => ((session.steps[session.i + 1] || {}).kind === 'write' ? '적용하기 →' : '다음 →');
  // 해설을 읽도록 '다음' 버튼은 몇 초 뒤에 눌러져요
  const READ_WAIT = 5;
  const waitLeft = (step) => (step.readyAt ? Math.max(0, Math.ceil((step.readyAt - Date.now()) / 1000)) : 0);
  function bindInfer(step) {
    if (step.chosen !== null) {
      bindNext();
      if (waitLeft(step)) {
        const t = setInterval(() => {
          const b = document.getElementById('next');
          if (!b || session.steps[session.i] !== step) { clearInterval(t); return; }
          const n = waitLeft(step);
          if (n) { const w = document.getElementById('wait'); if (w) w.textContent = n; return; }
          clearInterval(t);
          b.disabled = false;
          b.textContent = inferNextLabel();
          b.focus({ preventScroll: true });
        }, 250);
      }
      return;
    }
    $app.querySelectorAll('[data-clue]').forEach((b) => b.addEventListener('click', () => {
      const k = +b.dataset.clue;
      step.open = step.open.includes(k) ? step.open.filter((x) => x !== k) : step.open.concat([k]);
      save();
      renderStep();
    }));
    $app.querySelectorAll('.inf-opt').forEach((b) => b.addEventListener('click', () => {
      step.pick = step.options[+b.dataset.k];
      save();
      renderStep();
    }));
    const go = document.getElementById('go');
    if (go) go.addEventListener('click', () => {
      if (!step.pick) return;
      if (!step.reviewed) {
        step.reviewed = true;
        save();
        renderStep();
        return;
      }
      step.chosen = step.pick;
      step.readyAt = Date.now() + READ_WAIT * 1000;
      const ok = step.chosen === step.answer;
      score(ok, step.idx);
      if (S.log[session.date] && session.plan && step.idx === session.plan.newIdx) S.log[session.date].infer = ok;
      save();
      renderStep();
    });
  }

  // 복습 문제(객관식, 바로 채점)
  function renderPick(step) {
    const c = C(step.idx);
    const w = step.word;
    let q;
    if (step.type === 'sound') {
      q = `<div class="qword">${hangulMarked(c, w)}</div><div class="qhint">뜻: ${w.mean}</div>
        <div class="prompt"><mark>색으로 표시된 글자</mark>에 쓰인 한자의 <b>음훈</b>은?</div>`;
    } else {
      q = `${hangulPartsHtml(w, c.h)}<div class="prompt">음훈을 보고 <b>'${w.read}'</b>의 <b>뜻</b>을 골라요.</div>`;
    }
    const answered = step.chosen !== undefined;
    const opts = step.options.map((o, k) => {
      let cls = '';
      if (answered && o === step.answer) cls = ' correct';
      else if (answered && o === step.chosen) cls = ' wrong';
      return `<button class="opt${cls}" data-k="${k}" ${answered ? 'disabled' : ''}>${o}</button>`;
    }).join('');
    let fb = '';
    if (answered) {
      const ok = step.chosen === step.answer;
      fb = `<div class="explain"><div class="solve">${breakdown(w)}${ok ? '' : '<br><span class="small">다음 복습 때 다시 나와요.</span>'}</div></div>${nextBtn()}`;
    }
    return `<div class="card lesson-card">${stageHtml(step.stage)}
      <div class="quiz-q${answered ? ' graded' : ''}">${answered ? stampHtml(step.chosen === step.answer) : ''}${q}</div>
      <div class="options">${opts}</div>
      <div id="fb">${fb}</div></div>`;
  }
  function bindPick(step) {
    if (step.chosen !== undefined) { bindNext(); return; }
    $app.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => {
      step.chosen = step.options[+b.dataset.k];
      score(step.chosen === step.answer, step.idx);
      renderStep();
    }));
  }

  function renderWeekIntro(step) {
    const list = step.list.map((i) => `<span class="wk-char">${C(i).h}<small>${hunum(C(i))}</small></span>`).join('');
    return `<div class="card lesson-card center">${stageHtml('week')}
      <h2>이번 주에 배운 한자 ${step.list.length}자</h2>
      <div class="wk-list">${list}</div>
      <p class="muted small">일주일이 지나면 배운 내용을 많이 잊어버려요.<br>지금 한 번 더 떠올리면 기억이 훨씬 오래가요!</p>
      ${nextBtn('복습 시작 →')}</div>`;
  }

  function renderWeekSummary(step) {
    const rows = step.list.map((i) => {
      const c = C(i);
      const miss = S.missed.includes(i);
      return `<tr><td><button class="cell-in hanja${miss ? ' miss' : ''}" data-open="${i}">${c.h}</button></td>
        <td><b>${hunum(c)}</b> ${miss ? '<span class="pill">다시 보기</span>' : ''}<div class="ws">${c.words.map((w) => w.read).join(', ')}</div></td></tr>`;
    }).join('');
    return `<div class="card lesson-card">${stageHtml('week')}
      <h2>이번 주 한자 정리</h2>
      <table class="summary-table">${rows}</table>
      ${nextBtn('마치기 →')}</div>`;
  }

  function renderDone() {
    stopTimer();
    finishSession();
    if (S.phase === 'study' && !queueLeft()) { S.phase = 'exam'; save(); }
    document.body.classList.remove('in-lesson');
    const g = curGrade();
    let title = '오늘 학습 끝!';
    let msg = '잘했어요! 틀린 한자는 다음 복습에 다시 나와요.';
    let writing = '';
    let action = '';
    const learnedNew = ['lesson', 'extra'].includes(session.type) && session.plan.newIdx !== null && session.plan.newIdx !== undefined;
    if (learnedNew) {
      const wr = S.writings.find((x) => x.date === session.date && x.idx === session.plan.newIdx);
      if (wr) writing = `<div class="my-writing"><span class="lbl">✏️ 오늘 지은 글</span>${esc(wr.text)}</div>`;
      if (session.type === 'lesson' && !session.plan.week.length) msg = '내일 아침 복습에서 다시 만나요.';
    }
    if (session.type === 'lesson' && session.plan.week.length) title = '한 주 학습 끝!';
    if (session.type === 'extra') title = '한 자 더 배웠어요!';
    if (session.type === 'weekly') title = '일주일 복습 끝!';
    if (session.type === 'review') title = '복습 끝!';
    if (session.type === 'oldreview') { title = '복습 끝!'; msg = '틀린 한자는 다음 복습에 다시 나와요. 이제 오늘 공부하러 가요!'; }
    if (session.type === 'relearn' && S.relearn.length) {
      title = '조금만 더!';
      msg = `틀린 문제가 있어서 <span class="hanja">${S.relearn.map((x) => C(x).h).join(' ')}</span>${S.relearn.length > 1 ? '를' : josa(hunum(C(S.relearn[0])), '을')} 한 번 더 익혀요. 모두 맞히면 재시험을 봐요.`;
      action = `<a class="btn block big" href="#/relearn/again">🔁 다시 익히기</a>`;
    } else if (session.type === 'relearn') {
      title = '다시 보기 끝!';
      msg = `이제 ${g.name} 급수 시험을 다시 볼 차례예요. 100점에 도전해요!`;
      action = `<a class="btn block big" href="#/test">🏆 ${g.name} 급수 시험 다시 보기</a>`;
    } else if (S.phase === 'exam' && learnedNew) {
      action = `<div class="card notice" style="text-align:left;margin-top:16px">
        <h3>🎓 ${g.name}에서 공부할 한자를 모두 배웠어요!</h3>
        <p class="small muted">${g.name} ${g.end - g.start}자 전체로 급수 시험을 봐요. 100점이면 다음 급수로 올라가요.</p>
        <a class="btn block" href="#/test">🏆 급수 시험 도전</a></div>`;
    } else if (learnedNew && nextNewIdx() !== null) {
      action = `<button class="btn ghost block" id="more" style="margin-top:12px">➕ 한 자 더 배우기 (남은 한자 ${queueLeft()}자)</button>`;
    }
    // 확인하기·어휘 탐정에서 틀리면 다음 학습일에 다시 배워요 (완전 학습).
    let redoNote = '';
    if (learnedNew && session.failed) {
      const rc = C(session.plan.newIdx);
      redoNote = `<div class="redo-note">🔁 틀린 문제가 있어서 <span class="hanja">${rc.h}</span>(${hunum(rc)})는
        <b>다음 학습일에 다시 배워요.</b><br><span class="small">모든 한자를 완전히 익혀야 급수 시험에 도전할 수 있어요.</span></div>`;
    }
    const html = `<div class="card celebrate">
      <div class="emoji">${session.failed ? '💪' : '🏅'}</div>
      <h2>${title}</h2>
      ${redoNote}
      ${session.total ? `<p>문제 <b>${session.correct} / ${session.total}</b> 정답</p>` : ''}
      ${todayTimeHtml(['lesson', 'extra'].includes(session.type))}
      ${writing}
      <p class="muted">${msg}</p>
      ${session.type === 'lesson' ? `<p class="streak">🔥 연속 학습 <b>${streak()}일</b></p>` : ''}
      ${session.type === 'relearn' ? action : `<a class="btn block big" href="#/">홈으로</a>${action}`}
      ${['lesson', 'extra'].includes(session.type) && todaySecs() < CHEER_AT && S.order.length ? '<a class="btn soft block" href="#/review" style="margin-top:10px">🎲 자유 복습 (5문제)</a>' : ''}
    </div>`;
    session = null;
    return html;
  }

  /* ================= 화면: 한자 목록 ================= */
  let listGrade = null;
  // 급수 한자: 급수별 한자 목록 + 그 급수의 레벨테스트·급수 시험 상태 (예전 '한자 목록'과 '급수 시험'을 합쳤어요)
  function renderList() {
    setTab('list');
    if (listGrade === null) listGrade = Math.min(S.gradeIdx, GRADES.length - 1);
    const k = listGrade;
    const g = GRADES[k];
    const tabs = GRADES.map((x, j) => `<button class="${j === k ? 'on' : ''}${S.passed[x.id] ? ' passed' : ''}" data-g="${j}">${x.name}${S.passed[x.id] ? '<small>통과</small>' : ''}</button>`).join('');
    const lv = S.levels[g.id];
    const ex = S.exams[g.id];
    const now = k === S.gradeIdx && !S.passed[g.id];
    let status;
    if (S.passed[g.id]) status = '<span class="pill green">통과 ✓</span>';
    else if (now) status = `<span class="pill">${{ level: '레벨테스트', study: '공부 중', exam: '시험 볼 차례', relearn: '다시 보기' }[S.phase] || ''}</span>`;
    else status = '<span class="pill gray">잠김</span>';
    // 레벨테스트를 아직 안 본 급수는 정확한 레벨테스트를 위해 뜻과 음을 보여 주지 않아요
    const sealed = !S.levels[g.id] && !S.passed[g.id] && !HANJA.slice(g.start, g.end).some((c) => S.learned[c.idx] || S.known[c.idx]);
    const cells = HANJA.slice(g.start, g.end).map((c) => {
      if (sealed) return `<span class="cell-btn locked sealed" aria-label="${c.h}"><span class="hanja">${c.h}</span><span class="hu">?</span></span>`;
      const cls = S.missed.includes(c.idx) ? 'missed' : S.learned[c.idx] ? 'learned' : S.known[c.idx] ? 'known' : 'locked';
      return `<button class="cell-btn ${cls} ${hideHunum ? 'hide-hu' : ''}" data-open="${c.idx}" aria-label="${c.h} ${hunum(c)}">
        <span class="hanja">${c.h}</span><span class="hu">${hunum(c)}</span></button>`;
    }).join('');
    let action = '';
    if (now && S.phase === 'exam') action = '<a class="btn block big" href="#/test">🏆 급수 시험 보기</a>';
    else if (now && S.phase === 'relearn') action = '<a class="btn block big" href="#/relearn">🔁 틀린 한자 다시 보기</a>';
    else if (now && S.phase === 'level') action = '<a class="btn block big" href="#/level">🧪 레벨테스트 보기</a>';
    $app.innerHTML = `
      <div class="card">
        <div class="row"><h2 style="margin:0">급수 한자</h2><span class="spacer"></span>
          <span class="small muted">배운 한자 ${S.order.length} / ${HANJA.length}</span></div>
        <p class="small muted" style="margin:6px 0 0">레벨테스트 → 공부 → 급수 시험(급수 전체 한자). <b>100점</b>이면 다음 급수로 올라가요.</p>
      </div>
      <div class="tabs grade-tabs" style="--n:${GRADES.length}">${tabs}</div>
      <div class="card${now ? ' grade-now' : ''}">
        <div class="row"><b style="font-size:20px">${g.name}</b> ${status}<span class="spacer"></span><span class="small muted">${g.end - g.start}자</span></div>
        <div class="small muted" style="margin:4px 0 8px">${lv ? `레벨테스트: 아는 한자 ${lv.known}/${lv.total}` : '레벨테스트 전'}${ex ? ` · 급수 시험 ${ex.attempts}번, 최근 ${ex.last}점` : ''}</div>
        ${action}
        ${sealed ? '' : `<div class="legend"><span><i style="background:var(--blue)"></i>이미 아는 한자</span><span><i style="background:var(--green)"></i>공부한 한자</span>
          <span><i style="background:var(--red)"></i>다시 볼 한자</span><span><i style="background:var(--line)"></i>아직 안 배움</span></div>`}
        ${sealed ? '<p class="small sealed-note">🔒 레벨테스트를 본 뒤에 뜻과 음을 볼 수 있어요. 미리 보지 않아야 내가 아는 한자를 정확히 알 수 있어요.</p>'
          : `<label class="row small" style="margin:8px 0 12px"><input type="checkbox" class="switch" id="hide" ${hideHunum ? 'checked' : ''}> 뜻·음 가리고 스스로 떠올리기</label>`}
        <div class="grid">${cells}</div>
      </div>
      <p class="small muted center">준비 중: ${UPCOMING_GRADES.join(' · ')}</p>`;
    $app.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => { listGrade = +b.dataset.g; renderList(); }));
    if (document.getElementById('hide')) document.getElementById('hide').addEventListener('change', (e) => { hideHunum = e.target.checked; renderList(); });
    bindOpen();
  }

  /* ================= 화면: 학습 기록 ================= */
  function renderRecords() {
    setTab('records');
    const lessons = S.activity.filter((a) => a.type === 'lesson');
    const quizT = S.activity.reduce((n, a) => n + (a.total || 0), 0);
    const quizC = S.activity.reduce((n, a) => n + (a.correct || 0), 0);
    const byDate = {};
    S.activity.forEach((a) => { (byDate[a.date] = byDate[a.date] || []).push(a); });
    S.writings.forEach((w) => { (byDate[w.date] = byDate[w.date] || []).push({ type: 'writing', ...w }); });
    Object.keys(S.time || {}).forEach((d) => { byDate[d] = byDate[d] || []; });
    const dates = Object.keys(byDate).sort().reverse();
    const label = (a) => {
      if (a.type === 'lesson') {
        const c = a.idx !== null && a.idx !== undefined ? C(a.idx) : null;
        return `📘 ${c ? `<button class="linkbtn hanja" data-open="${c.idx}">${c.h}</button> ${hunum(c)} 학습` : '복습'}${a.extra ? ' (더 배우기)' : ''}${a.week ? ' · 일주일 복습' : ''} · 퀴즈 ${a.correct}/${a.total}`;
      }
      if (a.type === 'weekly') return `🗓 일주일 복습 · 퀴즈 ${a.correct}/${a.total}`;
      if (a.type === 'review') return `🔁 자유 복습 · 퀴즈 ${a.correct}/${a.total}`;
      if (a.type === 'oldreview') return `🔁 입장 복습(지난 급수·어제 배운 한자) · ${a.correct}/${a.total}`;
      if (a.type === 'exam') return `🏆 ${a.grade} 급수 시험 ${a.score}점 ${a.passed ? '(통과)' : ''}`;
      if (a.type === 'accept') return `👩‍🏫 선생님이 <span class="hanja">${C(a.idx).h}</span>의 답을 인정했어요${a.undone ? ` <span class="muted">(${shortDate(a.undone)}에 인정 취소)</span>` : ''}`;
      if (a.type === 'level') return `🧪 ${a.grade} 레벨테스트 · 아는 한자 ${a.known}/${a.total}`;
      if (a.type === 'relearn') return `🔁 틀린 한자 다시 보기 ${(a.list || []).map((i) => C(i).h).join(' ')}`;
      if (a.type === 'writing') return `✏️ 글짓기: “${esc(a.text)}”`;
      return '';
    };
    const timeline = dates.map((d) => `<div class="tl-day"><div class="tl-date">${shortDate(d)}${(S.time || {})[d] ? `<span class="tl-time">⏱ ${fmtTime(S.time[d])}</span>` : ''}</div>
      <ul>${byDate[d].map((a) => `<li>${label(a)}</li>`).join('')}</ul></div>`).join('');

    $app.innerHTML = `
      <div class="card">
        <h2>${esc(user)}의 학습 기록</h2>
        <div class="stats" style="grid-template-columns:repeat(4,1fr)">
          <div><b>${lessons.length}</b><span>학습한 날</span></div>
          <div><b>${S.order.length}</b><span>공부한 한자</span></div>
          <div><b>${S.writings.length}</b><span>글짓기</span></div>
          <div><b>${quizT ? Math.round((quizC / quizT) * 100) : 0}%</b><span>퀴즈 정답률</span></div>
        </div>
        <div class="stats" style="grid-template-columns:repeat(2,1fr);margin-top:10px">
          <div><b>${fmtTime(todaySecs())}</b><span>오늘 공부한 시간</span></div>
          <div><b>${fmtTime(totalSecs())}</b><span>모두 합친 시간</span></div>
        </div>
      </div>
      <div class="card">
        <h3>날짜별 활동</h3>
        ${timeline || '<p class="muted small">아직 기록이 없어요. 오늘의 학습을 시작해 보세요!</p>'}
      </div>`;
    bindOpen();
  }

  /* ================= 레벨테스트 · 급수 시험 ================= */
  // 두 시험은 같은 모양입니다: 한자 1자 + 활용 어휘 2개(한자, 한글 읽기) → 뜻(훈)과 음 쓰기
  function makeTest(kind) {
    const g = curGrade();
    let idxs = HANJA.slice(g.start, g.end).map((c) => c.idx);
    // 재시험: 틀린 한자 + 같은 급수의 다른 한자를 무작위로 더해 틀린 수의 3배 (급수 전체보다 많으면 전체)
    const re = kind === 'exam' ? retestList() : [];
    if (re.length) {
      const others = shuffle(idxs.filter((i) => !re.includes(i))).slice(0, Math.max(0, Math.min(re.length * 3, idxs.length) - re.length));
      idxs = re.concat(others);
    }
    if (kind === 'exam') idxs = shuffle(idxs);
    return {
      kind, grade: g.id, i: 0, finished: false, started: fmt(today()), retest: re.length > 0,
      items: idxs.map((i) => ({ idx: i, words: shuffle(C(i).words.map((_, k) => k)).slice(0, 2), m: '', s: '', skip: false, over: false })),
    };
  }
  const itemOk = (it) => !it.skip && soundOk(C(it.idx), it.s) && (it.over || meaningOk(C(it.idx), it.m));
  const testName = (t) => (t.kind === 'level' ? '레벨테스트' : t.retest ? '급수 재시험' : '급수 시험');
  // 지난 급수 시험에서 틀린 한자 (재시험에 꼭 넣어요)
  function retestList(st = S) {
    const g = GRADES[Math.min(st.gradeIdx, GRADES.length - 1)];
    if (st.passed[g.id]) return [];
    if (st.retest && st.retest.length) return st.retest.slice();
    const rec = st.exams[g.id];
    return rec && rec.wrong && rec.wrong.length ? rec.wrong.slice() : [];
  }

  function startTest(kind) {
    const want = kind === 'level' ? 'level' : 'exam';
    if (S.phase !== want) { location.hash = '#/'; return; }
    // 재시험을 볼 차례인데 예전에 만들어 둔(아직 시작 안 한) 전체 시험이 있으면 새로 만들어요
    const stale = S.test && S.test.kind === 'exam' && S.test.i === 0 && !S.test.retest && retestList().length > 0;
    if (!S.test || stale || S.test.kind !== kind || S.test.grade !== curGrade().id) {
      S.test = makeTest(kind);
      save();
    }
    document.body.classList.add('in-lesson');
    renderTest();
  }

  function renderTest() {
    const t = S.test;
    if (t.i >= t.items.length) { renderTestResult(); return; }
    const it = t.items[t.i];
    const c = C(it.idx);
    const g = GRADES.find((x) => x.id === t.grade);
    const pct = (t.i / t.items.length) * 100;
    const words = it.words.map((k) => {
      const w = c.words[k];
      // 어휘 읽기에서 이 한자의 음만 빨간색
      const { k: pos } = targetPos(c, w);
      const read = [...plainRead(w)].map((ch, j) => (j === pos ? `<b class="tw-on">${ch}</b>` : ch)).join('');
      return `<span class="tw">${read}</span>`; // 한글만 보여 줘요
    }).join('');
    $app.innerHTML = `
      <div class="lesson-head">
        <button class="close-x" id="quit" aria-label="나중에 이어서 하기">✕</button>
        <div class="progress"><span style="width:${pct}%"></span></div>
        <span class="timer">${t.i + 1} / ${t.items.length}</span>${studyClock()}
      </div>
      <div class="card lesson-card">
        <div class="stage stage-${t.kind === 'level' ? 's3' : 'week'}"><span class="stage-e">${t.kind === 'level' ? '🧪' : '🏆'}</span><b>${g.name} ${testName(t)}</b></div>
        <div class="quiz-q">
          <div class="test-pair">
            <div class="test-hanja">${c.h}</div>
            <div class="test-words">${words}</div>
          </div>
          <div class="prompt">이 한자의 <b>뜻(훈)</b>과 <b>음</b>을 쓰세요.</div>
        </div>
        <form id="f" autocomplete="off">
          <div class="exam-inputs">
            <div><label for="m">뜻 (훈)</label><input id="m" lang="ko" enterkeyhint="next" value="${esc(it.m)}"></div>
            <div><label for="s">음 (소리)</label><input id="s" lang="ko" enterkeyhint="done" value="${esc(it.s)}"></div>
          </div>
          ${it.skip ? '<p class="small muted center" style="margin:8px 0 0">앞에서 \'몰라요\'로 넘긴 문제예요. 답을 쓰면 고칠 수 있어요.</p>' : ''}
          <div id="fb"></div>
          <div class="btn-row test-btns">
            <button type="button" class="btn ghost" id="prev" ${t.i === 0 ? 'disabled' : ''}>← 이전</button>
            <button type="button" class="btn soft" id="skip">🤔 몰라요</button>
            <button class="btn" id="go">다음 →</button>
          </div>
        </form>
        <p class="small muted center">${t.kind === 'level' ? '모르는 한자는 \'몰라요\'를 눌러요. 틀린 한자만 공부하게 돼요.' : '채점은 모든 문제를 푼 뒤에 해요.'}</p>
      </div>`;
    const m = document.getElementById('m');
    const s = document.getElementById('s');
    m.focus();
    m.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); s.focus(); } });
    const advance = () => { t.i++; save(); renderTest(); window.scrollTo(0, 0); };
    document.getElementById('prev').addEventListener('click', () => {
      if (t.i === 0) return;
      // 지금 쓴 답은 남겨 두고 이전 문제로 돌아가 고칠 수 있어요.
      if (m.value.trim() || s.value.trim()) Object.assign(it, { m: m.value.trim(), s: s.value.trim(), skip: false });
      t.i--;
      save();
      renderTest();
      window.scrollTo(0, 0);
    });
    document.getElementById('quit').addEventListener('click', () => { location.hash = '#/'; });
    document.getElementById('skip').addEventListener('click', () => {
      Object.assign(it, { m: '', s: '', skip: true });
      advance();
    });
    document.getElementById('f').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!m.value.trim() || !s.value.trim()) {
        document.getElementById('fb').innerHTML = '<div class="feedback no">뜻과 음을 모두 써 주세요. 모르면 \'몰라요\'를 눌러요.</div>';
        (m.value.trim() ? s : m).focus();
        return;
      }
      Object.assign(it, { m: m.value.trim(), s: s.value.trim(), skip: false });
      advance();
    });
  }

  // 음은 맞고 뜻을 다르게 쓴 답: 선생님이 확인해야 인정할 수 있어요.
  const isAmbiguous = (it) => !it.skip && !!it.m && !it.over && soundOk(C(it.idx), it.s) && !meaningOk(C(it.idx), it.m);
  let resultTeacher = false;
  function renderTestResult() {
    const t = S.test;
    const g = GRADES.find((x) => x.id === t.grade);
    t.finished = true;
    save();
    document.body.classList.remove('in-lesson');
    const wrong = t.items.filter((it) => !itemOk(it));
    const right = t.items.length - wrong.length;
    const scoreN = Math.round((right / t.items.length) * 100);
    const accepted = t.items.filter((it) => it.over).length;
    const amb = wrong.filter(isAmbiguous);
    const list = wrong.map((it) => {
      const c = C(it.idx);
      const k = t.items.indexOf(it);
      return `<li${isAmbiguous(it) ? ' class="amb"' : ''}><button class="cell-in hanja miss" data-open="${c.idx}">${c.h}</button>
        <div class="wl-body"><b>${hunum(c)}</b>
          <div class="small muted">내 답: ${it.skip ? '몰라요' : `${esc(it.m)} ${esc(it.s)}`}</div>
          ${isAmbiguous(it) ? (resultTeacher
            ? `<button class="btn soft small-btn" data-over="${k}">✔ 뜻 "${esc(it.m)}" 인정하기</button>`
            : '<span class="pill">🤔 선생님 확인 필요</span>') : ''}
        </div></li>`;
    }).join('');
    const head = t.kind === 'level'
      ? `<div class="score">${right}<small> / ${t.items.length}자</small></div>
         <p>이미 아는 한자 <b>${right}자</b> · 공부할 한자 <b>${wrong.length}자</b></p>
         <p class="small muted">${wrong.length ? `이제 공부할 한자 ${wrong.length}자만 평일 아침에 하루 한 자씩 배워요.` : `${g.name} 한자를 모두 알고 있어요! 바로 다음 급수로 올라가요.`}</p>`
      : `<div class="score">${scoreN}<small>점</small></div>
         <p>${t.items.length}문항 중 ${right}문항 정답</p>
         <div class="stamp ${scoreN === 100 ? 'pass' : 'fail'}">${scoreN === 100 ? '통과' : '다시 도전'}</div>
         <p class="small muted" style="margin-top:14px">${scoreN === 100 ? '완벽해요! 다음 급수 레벨테스트로 올라가요.' : `100점이어야 다음 급수로 올라가요. 틀린 ${wrong.length}자를 다시 익히고 급수 시험을 다시 봐요.`}</p>`;
    let teacherBox = '';
    if (amb.length && !resultTeacher) {
      teacherBox = `<div class="card notice">
        <h3>🤔 뜻을 다르게 쓴 답이 ${amb.length}개 있어요</h3>
        <p class="small">음은 맞았지만 뜻을 다른 말로 쓴 답이에요. 선생님께 보여 드리고 확인을 받으면 맞은 답으로 인정돼요.
          지금 확인하지 못하면 나중에 선생님이 선생님 메뉴에서 인정할 수 있어요.</p>
        ${teacherSet() ? `<form id="tchk" class="row" autocomplete="off">
            <input id="tpw" type="password" class="text-input" placeholder="선생님 비밀번호" style="flex:1;margin:0">
            <button class="btn">👩‍🏫 선생님 확인</button></form><div id="tfb"></div>`
          : '<p class="small muted">선생님 비밀번호가 아직 없어요. 선생님 메뉴에서 먼저 만들어 주세요.</p>'}
      </div>`;
    } else if (amb.length) {
      teacherBox = '<div class="card notice"><h3>👩‍🏫 선생님 확인 중</h3><p class="small">맞다고 판단한 답의 \'인정하기\'를 눌러 주세요. 인정하지 않은 답은 틀린 답으로 남아요.</p></div>';
    }
    $app.innerHTML = `
      <div class="card celebrate">
        <div class="stage-label">${g.name} ${testName(t)} 결과</div>
        ${head}
        ${accepted ? `<p class="small">👩‍🏫 선생님이 인정한 답 ${accepted}개</p>` : ''}
        <button class="btn block big" id="confirm">확인</button>
      </div>
      ${teacherBox}
      ${wrong.length ? `<div class="card"><h3>${t.kind === 'level' ? '공부할 한자' : '틀린 한자'} ${wrong.length}자</h3>
        <ul class="wrong-list">${list}</ul></div>` : ''}`;
    bindOpen();
    const tchk = document.getElementById('tchk');
    if (tchk) tchk.addEventListener('submit', (e) => {
      e.preventDefault();
      if (checkTeacher(document.getElementById('tpw').value)) { resultTeacher = true; renderTestResult(); }
      else document.getElementById('tfb').innerHTML = '<div class="feedback no">선생님 비밀번호가 맞지 않아요.</div>';
    });
    $app.querySelectorAll('[data-over]').forEach((b) => b.addEventListener('click', () => {
      t.items[+b.dataset.over].over = true;
      save();
      renderTestResult();
    }));
    document.getElementById('confirm').addEventListener('click', () => { resultTeacher = false; finalizeTest(); });
  }

  function passGrade(g, st = S) {
    st.passed[g.id] = fmt(today());
    st.gradeIdx = GRADES.indexOf(g) + 1;
    st.queue = [];
    st.relearn = [];
    if (st.test && st.test.grade === g.id) st.test = null;
    st.retest = [];
    st.redo = [];
    st.phase = st.gradeIdx >= GRADES.length ? 'done' : 'level';
  }
  // 마지막 급수 시험에서 아직 인정받지 못한 틀린 한자 수
  // (예전 기록은 틀린 한자 목록이 없어서, 점수와 그 뒤에 선생님이 인정한 한자로 셈해요)
  function examWrongLeft(st, g) {
    const rec = st.exams[g.id];
    if (!rec) return null;
    if (rec.wrong) return rec.wrong.length;
    const total = rec.n || g.end - g.start;
    let n = Math.round(((100 - rec.last) / 100) * total);
    let k = -1;
    st.activity.forEach((a, j) => { if (a.type === 'exam' && a.grade === g.name) k = j; });
    const acc = new Set(st.activity.slice(k + 1)
      .filter((a) => a.type === 'accept' && a.kind === 'exam' && !a.undone && C(a.idx).gradeIdx === GRADES.indexOf(g)).map((a) => a.idx));
    return Math.max(0, n - acc.size);
  }
  // 급수 시험 뒤(다시 보기 전이든 후든) 선생님 인정으로 틀린 한자가 모두 없어졌으면 통과
  function checkExamPass(st) {
    if (!['exam', 'relearn'].includes(st.phase) || st.gradeIdx >= GRADES.length) return false;
    const g = GRADES[st.gradeIdx];
    const rec = st.exams[g.id];
    if (!rec || st.passed[g.id]) return false;
    if (examWrongLeft(st, g) !== 0) return false;
    rec.last = 100;
    rec.best = 100;
    passGrade(g, st);
    return true;
  }
  const goHash = (h) => { if (location.hash === h) route(); else location.hash = h; };
  function finalizeTest() {
    const t = S.test;
    const g = GRADES.find((x) => x.id === t.grade);
    const ds = fmt(today());
    const wrong = t.items.filter((it) => !itemOk(it)).map((it) => it.idx);
    const right = t.items.length - wrong.length;
    // 확인받지 못한 애매한 답은 선생님 메뉴에서 나중에 인정할 수 있게 모아 둡니다.
    S.pending = (S.pending || []).filter((p) => !(p.kind === t.kind && p.grade === g.id))
      .concat(t.items.filter(isAmbiguous).map((it) => ({ kind: t.kind, grade: g.id, idx: it.idx, m: it.m, s: it.s, date: ds })));
    let next;
    // 결과 화면에서 선생님이 바로 인정한 답도 기록해요 (나중에 선생님 메뉴에서 취소할 수 있게)
    t.items.filter((it) => it.over && itemOk(it)).forEach((it) => logActivity({ type: 'accept', idx: it.idx, kind: t.kind, grade: g.id, m: it.m, s: it.s }));
    if (t.kind === 'level') {
      t.items.forEach((it) => { if (itemOk(it) && !S.learned[it.idx]) S.known[it.idx] = ds; });
      S.levels[g.id] = { date: ds, known: right, total: t.items.length };
      logActivity({ type: 'level', grade: g.name, known: right, total: t.items.length });
      if (!wrong.length) {
        passGrade(g);
        next = 'pass';
      } else {
        S.queue = wrong.sort((a, b) => a - b);
        S.phase = 'study';
        next = 'study';
      }
    } else {
      const scoreN = Math.round((right / t.items.length) * 100);
      const rec = S.exams[g.id] || { best: 0, attempts: 0 };
      // wrong: 아직 인정받지 못한 틀린 한자 (선생님이 인정하면 빠지고, 다 빠지면 통과)
      S.exams[g.id] = { best: Math.max(rec.best, scoreN), last: scoreN, attempts: rec.attempts + 1, date: ds, wrong: wrong.slice(), n: t.items.length };
      logActivity({ type: 'exam', grade: g.name, score: scoreN, passed: scoreN === 100, correct: right, total: t.items.length });
      wrong.forEach(addMissed);
      if (!wrong.length) {
        passGrade(g);
        next = 'pass';
      } else {
        S.relearn = wrong;
        S.retest = wrong.slice();
        S.phase = 'relearn';
        next = 'relearn';
      }
    }
    S.test = null;
    save();
    const ng = S.phase === 'done' ? null : curGrade();
    const body = next === 'pass'
      ? `<div class="emoji">🎉</div><h2>${g.name} 통과!</h2>
         ${ng ? `<p>이제 <b>${ng.name}</b> 레벨테스트를 볼 차례예요.</p><button class="btn block big" data-go="#/level">${ng.name} 레벨테스트 시작</button>`
              : '<p>준비된 모든 급수를 통과했어요! 정말 대단해요.</p>'}
         <a class="btn soft block" href="#/" style="margin-top:10px">나중에 하기</a>`
      : next === 'study'
        ? `<div class="emoji">📚</div><h2>공부할 한자 ${wrong.length}자</h2>
           <p>평일 아침에 하루 한 자씩 배워요. 다 배우면 ${g.name} 급수 시험을 봐요.</p><a class="btn block big" href="#/">홈으로</a>`
        : `<div class="emoji">💪</div><h2>틀린 한자 ${wrong.length}자 다시 보기</h2>
           <p>틀린 한자를 다시 익히고 ${g.name} 급수 시험을 다시 봐요.</p><button class="btn block big" data-go="#/relearn">다시 보기 시작</button>
           <a class="btn soft block" href="#/" style="margin-top:10px">나중에 하기</a>`;
    $app.innerHTML = `<div class="card celebrate">${body}${todayTimeHtml()}</div>`;
    // 이미 같은 주소(#/level)에 있어도 다음 레벨테스트가 시작되도록 직접 이동합니다.
    $app.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => goHash(b.dataset.go)));
  }

  /* ================= 화면: 급수 시험 탭 ================= */
  let hideHunum = false;
  // 예전 '급수 시험' 주소(#/exam)는 '급수 한자'의 지금 급수로 보여 줘요
  function renderExamHome() {
    listGrade = Math.min(S.gradeIdx, GRADES.length - 1);
    renderList();
  }

  /* ================= 화면: 설정 ================= */
  function renderSettings() {
    setTab('settings');
    $app.innerHTML = `
      <div class="card">
        <h2>설정</h2>
        <form class="setting pw-form" id="pwf" autocomplete="off">
          <div class="txt"><b>비밀번호 바꾸기</b>
            <input id="pw0" type="password" class="text-input" placeholder="지금 비밀번호">
            <input id="pw1" type="password" class="text-input" placeholder="새 비밀번호 (4글자 이상)">
            <div id="pwfb"></div></div>
          <button class="btn ghost">바꾸기</button>
        </form>
        <div class="setting">
          <div class="txt"><b>읽어 주는 소리 확인</b><div class="small muted">카드를 눌러도 소리가 안 나면 눌러 보세요.</div></div>
          <button class="btn ghost" id="tts-check">🔊 확인</button>
        </div>
        <div class="setting" id="inst-row">
          <div class="txt"><b>📲 태블릿에 앱으로 설치</b><div class="small muted" id="inst-help"></div></div>
          <button class="btn ghost" id="inst-btn" hidden>설치</button>
        </div>
        <div class="setting">
          <div class="txt"><b>학습 기록 초기화</b><div class="small muted">${esc(user)}의 배운 한자, 글짓기, 시험 기록이 모두 지워져요.</div></div>
          <button class="btn ghost" id="reset">초기화</button>
        </div>
      </div>

      <div class="card">
        <h2>이렇게 공부해요</h2>
        <h3 class="meta-title">🧠 메타인지 학습법</h3>
        <p class="small"><b>메타인지</b>는 <b>'내가 무엇을 알고, 무엇을 모르는지 스스로 아는 힘'</b>이에요.
          공부를 잘하는 사람은 머리가 좋아서가 아니라, 모르는 것을 정확히 찾아내서 그것을 공부해요.</p>
        <div class="meta-cycle" aria-label="떠올리기, 확인하기, 고치기를 되풀이해요">
          <div><span>🤔</span><b>떠올리기</b><small>답을 보기 전에 먼저 생각해요</small></div>
          <i>→</i>
          <div><span>✅</span><b>확인하기</b><small>맞았는지 스스로 살펴요</small></div>
          <i>→</i>
          <div><span>🔁</span><b>고치기</b><small>틀린 까닭을 알고 다시 익혀요</small></div>
        </div>
        <ul class="plain small meta-tips">
          <li><b>모르면 솔직하게 '몰라요'</b> — 레벨테스트에서 찍지 않아야 내가 모르는 한자만 골라 공부할 수 있어요.</li>
          <li><b>먼저 떠올리고 확인해요</b> — 급수 한자에서 '뜻·음 가리고 스스로 떠올리기'를 켜고, 떠올린 뒤에 눌러 확인해요.</li>
          <li><b>틀린 까닭을 읽어요</b> — 확인하기·어휘 탐정 해설에서 왜 틀렸는지 알면 같은 실수를 하지 않아요.</li>
          <li><b>소리 내어 말해 봐요</b> — 뜻과 소리를 소리 내어 읽고, 배운 낱말로 글을 지어 보면 진짜 아는지 알 수 있어요.</li>
          <li><b>천천히 생각해요</b> — 빨리 누르는 것보다 한 번 더 생각하는 것이 더 많이 배우는 길이에요.</li>
        </ul>
        <h3 class="meta-title">📉 잊기 전에 다시 떠올리기</h3>
        <p class="small">독일의 심리학자 <b>에빙하우스</b>는 사람이 새로 배운 것을 하루만 지나도 절반 넘게 잊어버린다는
          <b>망각 곡선</b>을 발견했어요. 하지만 잊어버리기 전에 다시 떠올리면 기억이 점점 오래 남아요.</p>
        ${curveSvg()}
        <ol class="plain small">
          <li><b>🧪 레벨테스트</b> — 급수마다 먼저 한자와 활용 어휘 2개를 보고 뜻과 음을 써요. 맞은 한자는 건너뛰고, <b>틀린 한자만</b> 공부하게 됩니다.</li>
          <li><b>① 오늘의 한자</b> — 뜻(훈)과 소리(음)를 익혀요.</li>
          <li><b>② 활용 어휘 ①</b> — 한자 아래 음훈을 힌트로 어휘와 뜻을 선으로 연결해요.</li>
          <li><b>③ 활용 어휘 ②</b> — 문장의 빈칸에 알맞은 활용 어휘를 넣어요.</li>
          <li><b>④ 확인하기</b> — 한글 어휘에 쓰인 오늘 한자의 뜻과 음을 써요.</li>
          <li><b>⑤ 어휘 탐정(추론)</b> — 짧은 글 속 처음 보는 어휘의 뜻을 '문맥에서 단서 찾기'와 '알고 있는 한자 활용하기'로 추론해 골라요.</li>
          <li><b>⑥ 적용하기</b> — 어휘 탐정에서 만난 낱말을 넣어 짧은 글을 지어요.</li>
          <li><b>1일 후 복습</b> — 다음 학습일 아침에 바로 전 한자를 퀴즈로 떠올려요. (금요일 한자는 월요일에)</li>
          <li><b>일주일 복습</b> — 금요일마다 그 주의 한자 5자를 모두 다시 풀어요.</li>
          <li><b>틀린 한자</b> — 틀리면 '다시 볼 한자'로 모아 매일 복습에 최대 ${MAX_EXTRA_REVIEW}자씩 다시 나와요.</li>
          <li><b>🏆 급수 시험</b> — 틀린 한자를 다 배우면 급수 전체로 시험을 봐요. <b>100점</b>이면 다음 급수 레벨테스트로 올라가고, 아니면 틀린 한자를 다시 익히고 다시 도전해요. (완전 학습)</li>
        </ol>
      </div>

      <div class="card">
        <h2>수록 한자</h2>
        <p class="small">한국어문회 한자능력검정시험 배정 한자 기준으로 ${GRADES.map((g) => `${g.name} ${g.end - g.start}자`).join(', ')} —
          모두 <b>${HANJA.length}자</b>가 들어 있어요. 평일마다 한 자씩, 약 ${Math.round(HANJA.length / 5)}주 분량이에요.</p>
        <p class="small muted">준비 중: ${UPCOMING_GRADES.join(', ')}</p>
      </div>`;
    document.getElementById('pwf').addEventListener('submit', (e) => {
      e.preventDefault();
      const fb = (t, ok) => { document.getElementById('pwfb').innerHTML = `<div class="feedback ${ok ? 'ok' : 'no'}">${t}</div>`; };
      const p0 = document.getElementById('pw0').value;
      const p1 = document.getElementById('pw1').value;
      if (!checkPassword(user, p0)) return fb('지금 비밀번호가 맞지 않아요.');
      if (p1.length < 4) return fb('새 비밀번호는 4글자 이상으로 만들어요.');
      setPassword(user, p1);
      document.getElementById('pw0').value = document.getElementById('pw1').value = '';
      fb('비밀번호를 바꿨어요.', true);
    });
    document.getElementById('tts-check').addEventListener('click', () => { speak('가르칠 교, 학교 교'); openTtsHelp(); });
    // 앱으로 설치: 크롬이 설치 창을 띄울 수 있으면 단추로, 아니면 메뉴에서 설치하는 방법을 알려 줘요
    const instRow = () => {
      const help = document.getElementById('inst-help');
      const btn = document.getElementById('inst-btn');
      if (!help || !btn) return;
      const I = window.Install;
      if (I && I.installed()) { help.textContent = '지금 설치한 앱으로 열었어요.'; btn.hidden = true; return; }
      btn.hidden = !(I && I.can());
      help.innerHTML = btn.hidden
        ? '크롬 오른쪽 위 <b>⋮</b> 메뉴에서 <b>\'앱 설치\'</b>나 <b>\'홈 화면에 추가\'</b>를 누르면, 홈 화면에 아이콘이 생겨 앱처럼 열 수 있어요.'
        : '누르면 홈 화면에 \'매일 한자\' 아이콘이 생겨요. 주소창 없이 앱처럼 열려요.';
    };
    instRow();
    if (window.Install) window.Install.onChange(instRow);
    document.getElementById('inst-btn').addEventListener('click', () => window.Install && window.Install.prompt());
    document.getElementById('reset').addEventListener('click', () => {
      if (confirm(`정말 ${user}의 모든 학습 기록을 지울까요? 되돌릴 수 없어요.`)) {
        S = blankState();
        save();
        dropSession();
        session = null;
        listGrade = null;
        location.hash = '#/';
      }
    });
  }

  function curveSvg() {
    // 복습하지 않을 때(점선)와 1일·1주 뒤 복습할 때(실선)의 기억 비교 그림
    const W = 320, H = 150, x0 = 30, y0 = 12, w = 280, h = 110;
    const X = (d) => x0 + (d / 14) * w;
    const Y = (p) => y0 + (1 - p) * h;
    const decay = (t, s) => Math.exp(-t / s);
    let noRev = '';
    for (let d = 0; d <= 14; d += 0.25) noRev += `${d ? 'L' : 'M'}${X(d).toFixed(1)},${Y(0.25 + 0.75 * decay(d, 1.2)).toFixed(1)}`;
    const seg = (from, to, s) => {
      let p = '';
      for (let d = from; d <= to + 1e-9; d += 0.25) p += `${d === from ? 'M' : 'L'}${X(d).toFixed(1)},${Y(0.25 + 0.75 * decay(d - from, s)).toFixed(1)}`;
      return p;
    };
    const rev = seg(0, 1, 1.2) + seg(1, 4, 4) + seg(4, 14, 14);
    return `<svg class="curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="망각 곡선: 복습하면 기억이 오래 남아요">
      <line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 + h}" stroke="currentColor" stroke-opacity=".3"/>
      <line x1="${x0}" y1="${y0 + h}" x2="${x0 + w}" y2="${y0 + h}" stroke="currentColor" stroke-opacity=".3"/>
      <path d="${noRev}" fill="none" stroke="var(--ink-soft)" stroke-width="2" stroke-dasharray="4 4"/>
      <path d="${rev}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
      <text x="${X(1)}" y="${y0 + h + 14}" font-size="10" text-anchor="middle" fill="var(--accent)">1일 후</text>
      <text x="${X(4)}" y="${y0 + h + 14}" font-size="10" text-anchor="middle" fill="var(--accent)">금요일</text>
      <text x="${X(14)}" y="${y0 + h + 14}" font-size="10" text-anchor="end" fill="var(--ink-soft)">2주</text>
      <text x="${x0 - 4}" y="${y0 + 8}" font-size="10" text-anchor="end" fill="var(--ink-soft)">기억</text>
      <text x="${X(9)}" y="${Y(0.8)}" font-size="11" fill="var(--accent)">복습했을 때</text>
      <text x="${X(9)}" y="${Y(0.18)}" font-size="11" fill="var(--ink-soft)">복습 안 했을 때</text>
    </svg>`;
  }

  /* ================= 화면: 선생님 메뉴 ================= */
  // 선생님이 나중에 애매한 답을 인정하면 학생의 진도에 반영합니다.
  // 선생님 인정 취소: 그 한자를 틀린 답으로 되돌려요. 이미 그 급수를 통과했으면 되돌릴 수 없어요.
  function unacceptReason(st, a) {
    const g = GRADES.find((x) => x.id === a.grade) || GRADES[C(a.idx).gradeIdx];
    const k = GRADES.indexOf(g);
    if (st.passed[g.id]) return `${g.name}${josa(g.name, '을')} 이미 통과해서 취소할 수 없어요.`;
    if (k !== st.gradeIdx) return '지금 공부하는 급수가 아니라서 취소할 수 없어요.';
    if (a.kind === 'level' && st.exams[g.id]) return '이미 급수 시험을 봐서 취소할 수 없어요.';
    if (a.kind === 'exam' && !['exam', 'relearn'].includes(st.phase)) return '취소할 수 없는 단계예요.';
    return '';
  }
  function unacceptAnswer(st, a) {
    if (unacceptReason(st, a)) return false;
    const g = GRADES.find((x) => x.id === a.grade) || GRADES[C(a.idx).gradeIdx];
    const i = a.idx;
    if (a.kind === 'level') {
      if (st.known[i]) delete st.known[i];
      if (!st.learned[i] && !st.queue.includes(i)) st.queue = st.queue.concat([i]).sort((x, y) => x - y);
      if (st.levels[g.id]) st.levels[g.id].known = Math.max(0, st.levels[g.id].known - 1);
      if (st.phase === 'exam' || st.phase === 'level') st.phase = 'study';
    } else {
      const rec = st.exams[g.id];
      if (rec) {
        if (rec.wrong && !rec.wrong.includes(i)) rec.wrong.push(i);
        const total = rec.n || g.end - g.start;
        rec.last = Math.round(((total - (examWrongLeft(st, g) || 0)) / total) * 100);
      }
      if (!st.missed.includes(i)) st.missed.push(i);
      if (!st.relearn.includes(i)) st.relearn.push(i);
      st.retest = [...new Set((st.retest || []).concat([i]))];
      st.phase = 'relearn';
    }
    a.undone = fmt(today());
    return true;
  }
  function acceptAnswer(st, q) {
    const g = GRADES.find((x) => x.id === q.grade);
    const cur = GRADES[Math.min(st.gradeIdx, GRADES.length - 1)];
    const ds = fmt(today());
    if (q.kind === 'level') {
      if (!st.learned[q.idx]) st.known[q.idx] = ds;
      st.queue = st.queue.filter((x) => x !== q.idx);
      if (st.levels[g.id]) st.levels[g.id].known++;
      // 공부할 한자가 하나도 남지 않으면(모두 아는 한자) 급수를 통과해요.
      if (cur === g && st.phase === 'study' && !st.queue.length) passGrade(g, st);
    }
    st.activity.push({ date: ds, type: 'accept', idx: q.idx, kind: q.kind, grade: q.grade, m: q.m, s: q.s });
    // 급수 시험: '틀린 한자 다시 보기'를 했든 안 했든, 인정으로 100점이 되면 다음 급수로
    if (q.kind === 'exam' && cur === g && ['relearn', 'exam'].includes(st.phase)) {
      const rec = st.exams[g.id];
      st.relearn = st.relearn.filter((x) => x !== q.idx);
      st.missed = st.missed.filter((x) => x !== q.idx);
      if (rec) {
        if (rec.wrong) rec.wrong = rec.wrong.filter((x) => x !== q.idx);
        const total = rec.n || g.end - g.start;
        const scoreN = Math.round(((total - examWrongLeft(st, g)) / total) * 100);
        rec.last = scoreN;
        rec.best = Math.max(rec.best, scoreN);
      }
      if (!checkExamPass(st) && st.phase === 'relearn' && !st.relearn.length) st.phase = 'exam';
    }
  }
  let teacherOk = false;
  let teacherOpen = null;
  let teacherTab = 'status';
  let easyGrade = 0; // 옛말 풀이 탭에서 보고 있는 급수
  let inferGrade = 0; // 어휘 탐정 탭에서 보고 있는 급수
  // 선생님 메뉴: 이름 앞의 학년·반(예: '5-4 ', '5학년 4반 3번 ')은 빼고 보여 줘요
  const shortName = (n) => {
    const t = String(n).replace(/^\s*\d+\s*(?:학년|헉년|-|\.)?\s*\d*\s*반?\s*(?:\d+\s*번)?\s*/, '');
    return /[가-힣A-Za-z]/.test(t) ? t : n;
  };
  const TEACHER_FIRST = ['강하윤', '강현우'];
  function teacherOrder(list) {
    const key = (n) => { const k = TEACHER_FIRST.indexOf(shortName(n)); return k < 0 ? TEACHER_FIRST.length : k; };
    return list.slice().sort((a, b) => key(a) - key(b) || shortName(a).localeCompare(shortName(b), 'ko') || a.localeCompare(b, 'ko'));
  }
  // 합격증: 새 창에 그려서 바로 인쇄 창을 열어요
  const CERT_KEY = 'everyday-hanja:cert';
  const certInfo = () => { try { return Object.assign({ school: '', teacher: '' }, JSON.parse(lsGet(CERT_KEY))); } catch (e) { return { school: '', teacher: '' }; } };
  function printCertificate(name, st, g) {
    const info = certInfo();
    const pd = st.passed[g.id];
    const d = typeof pd === 'string' ? parseDate(pd) : today();
    name = shortName(name); // 학년·반은 빼고 이름만
    const dateKo = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
    const sample = HANJA.slice(g.start, g.end).map((c) => c.h).join('');
    const w = window.open('', '_blank');
    if (!w) { alert('팝업이 막혀 있어요. 브라우저에서 이 사이트의 팝업을 허용해 주세요.'); return; }
    w.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>합격증 - ${esc(name)} ${g.name}</title>
      <link href="https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@500;700;900&display=swap" rel="stylesheet">
      <style>
        @page { size: A4 portrait; margin: 0; }
        * { box-sizing: border-box; }
        body { margin: 0; font-family: 'Noto Serif KR', serif; color: #2b2118; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .page { width: 210mm; height: 297mm; padding: 14mm; margin: 0 auto; background: #fffdf6; }
        .frame { position: relative; height: 100%; border: 3mm double #b8862b; padding: 20mm 18mm; text-align: center; overflow: hidden; }
        .bg { position: absolute; inset: 30mm 10mm auto; font-size: 11mm; line-height: 1.6; color: rgba(184,134,43,.08); word-break: break-all; z-index: 0; }
        .in { position: relative; z-index: 1; height: 100%; display: flex; flex-direction: column; }
        .mark { width: 22mm; height: 22mm; margin: 0 auto 6mm; border-radius: 6mm; background: #e05a2b; color: #fff; font-size: 13mm; display: grid; place-items: center; }
        h1 { font-size: 22mm; letter-spacing: 8mm; margin: 0 0 4mm; font-weight: 900; }
        .sub { font-size: 5mm; color: #8a6a3a; margin-bottom: 18mm; }
        .row { font-size: 7mm; margin: 3mm 0; }
        .row b { font-size: 9mm; }
        .text { font-size: 6.2mm; line-height: 2; margin: 16mm 0 0; word-break: keep-all; }
        .info { font-size: 4.6mm; color: #6b5a44; margin-top: 10mm; }
        .foot { margin-top: auto; }
        .date { font-size: 6mm; margin-bottom: 10mm; }
        .sign { font-size: 7mm; font-weight: 700; }
        .seal { display: inline-grid; place-items: center; width: 16mm; height: 16mm; margin-left: 4mm; border: .8mm solid #d23; border-radius: 50%; color: #d23; font-size: 4mm; vertical-align: middle; transform: rotate(-10deg); }
        .noprint { text-align: center; padding: 8px; font-family: sans-serif; }
        @media print { .noprint { display: none; } .page { margin: 0; } }
      </style></head><body>
      <div class="noprint"><button onclick="print()">🖨 인쇄하기</button></div>
      <div class="page"><div class="frame"><div class="bg">${sample.repeat(3)}</div><div class="in">
        <div class="mark">漢</div>
        <h1>합격증</h1>
        <div class="sub">매일 한자 · 한자 급수 시험</div>
        <div class="row">이 름 &nbsp; <b>${esc(name)}</b></div>
        <div class="row">급 수 &nbsp; <b>${g.name}</b></div>
        <p class="text">위 학생은 꾸준히 한자를 익혀<br><b>${g.name}</b> 한자 ${g.end - g.start}자의 뜻과 음을 모두 알고<br>급수 시험에 합격하였으므로 이 증서를 드립니다.</p>
        <div class="info">총 학습 시간 ${fmtTime(totalSecs(st, pd))}</div>
        <div class="foot">
          <div class="date">${dateKo}</div>
          <div class="sign">${info.school ? `${esc(info.school)} ` : '매일 한자 '}${info.teacher ? `담임 ${esc(info.teacher)}` : ''}<span class="seal">${info.teacher ? '인' : '漢'}</span></div>
        </div>
      </div></div></div>
      <script>document.fonts.ready.then(() => setTimeout(() => print(), 300));<\/script>
      </body></html>`);
    w.document.close();
  }
  const PHASE_NAME = { level: '레벨테스트', study: '공부 중', exam: '시험 볼 차례', relearn: '다시 보기', done: '모두 통과' };
  // 선생님이 바꾼 학생 기록(인정·비밀번호·삭제)은 서버에 저장될 때까지 기억해 둬요.
  // 그 학생이 다른 기기에서 공부하고 있어 저장이 부딪히면, 서버 기록을 받아 온 뒤 다시 적용해요.
  const teacherOps = {};
  function teacherDo(n, op) {
    (teacherOps[n] = teacherOps[n] || []).push({ op, at: Date.now() });
    op();
  }
  function redoTeacherOps(n) { (teacherOps[n] || []).forEach((o) => o.op()); }
  cloud.onSaved((n, startedAt) => {
    if (!teacherOps[n]) return;
    teacherOps[n] = teacherOps[n].filter((o) => o.at >= startedAt);
    if (!teacherOps[n].length) delete teacherOps[n];
  });
  function renderTeacher() {
    setTab('settings');
    if (!user) document.body.classList.add('logged-out');
    const back = user ? '#/settings' : '#/';
    if (!teacherSet() || !teacherOk) {
      const first = !teacherSet();
      $app.innerHTML = `
        <div class="row" style="margin-bottom:10px"><a href="${back}" class="small">← 돌아가기</a></div>
        <div class="card">
          <h2>👩‍🏫 선생님 메뉴</h2>
          <p class="small muted">${first ? '처음 한 번 선생님 비밀번호를 정해요. 학생 비밀번호를 초기화하고 학생 기록을 볼 때 써요.' : '선생님 비밀번호를 넣어 주세요.'}</p>
          <form id="tf" autocomplete="off">
            <input id="t1" type="password" class="text-input" placeholder="${first ? '선생님 비밀번호 만들기 (4글자 이상)' : '선생님 비밀번호'}">
            ${first ? '<input id="t2" type="password" class="text-input" placeholder="한 번 더">' : ''}
            <div id="fb"></div>
            <button class="btn block" style="margin-top:12px">${first ? '만들기' : '들어가기'}</button>
          </form>
        </div>`;
      document.getElementById('tf').addEventListener('submit', (e) => {
        e.preventDefault();
        const fb = (t) => { document.getElementById('fb').innerHTML = `<div class="feedback no">${t}</div>`; };
        const p1 = document.getElementById('t1').value;
        if (first) {
          if (p1.length < 4) return fb('4글자 이상으로 만들어 주세요.');
          if (p1 !== document.getElementById('t2').value) return fb('두 비밀번호가 달라요.');
          setTeacher(p1);
        } else if (!checkTeacher(p1)) {
          return fb('비밀번호가 맞지 않아요.');
        }
        teacherOk = true;
        renderTeacher();
      });
      return;
    }
    const list = teacherOrder(users());
    const rows = list.map((n) => {
      const st = n === user ? S : loadState(n);
      const g = GRADES[Math.min(st.gradeIdx, GRADES.length - 1)];
      const last = st.activity.length ? st.activity[st.activity.length - 1].date : null;
      const ex = st.exams[g.id];
      const left = st.phase === 'study' ? ` (${st.queue.filter((x) => !st.learned[x]).length}자 남음)` : '';
      const passedG = GRADES.filter((x) => st.passed[x.id]);
      const days = [];
      for (let d = today(), k = 0; k < 14; k++, d = addDays(d, -1)) if (isWeekday(d) || (st.time || {})[fmt(d)]) days.push(fmt(d));
      const detail = teacherOpen === n ? `<tr class="detail"><td colspan="8">
          ${shortName(n) !== n ? `<b>입장 이름</b> ${esc(n)}<br>` : ''}<b>통과한 급수</b> ${passedG.length ? passedG.map((x) => x.name).join(', ') : '없음'}<br>
          <b>최근 2주 학습 시간</b> <span class="small muted">(모두 ${fmtTime(totalSecs(st))})</span>
          <div class="time-days">${days.slice().reverse().map((d) => `<span class="${(st.time || {})[d] ? '' : 'none'}"><small>${shortDate(d)}</small>${(st.time || {})[d] ? fmtTime(st.time[d]) : '-'}</span>`).join('')}</div>
          <b>선생님 확인을 기다리는 답</b>${(st.pending || []).length ? `<ul class="plain-list pend">${st.pending.map((q, k) => {
            const pc = C(q.idx);
            return `<li><span class="hanja">${pc.h}</span> ${hunum(pc)} — 학생 답 “<b>${esc(q.m)} ${esc(q.s)}</b>” <span class="small muted">(${GRADES.find((x) => x.id === q.grade).name} ${q.kind === 'level' ? '레벨테스트' : '급수 시험'}, ${shortDate(q.date)})</span>
              <span class="row" style="margin-top:4px"><button class="btn soft" data-acc="${k}" data-st="${esc(n)}">✔ 인정</button><button class="btn ghost" data-rej="${k}" data-st="${esc(n)}">인정 안 함</button></span></li>`;
          }).join('')}</ul>` : ' 없음<br>'}
          <b>선생님이 인정한 답</b>${(() => {
            const acc = st.activity.map((a, j) => ({ a, j })).filter(({ a }) => a.type === 'accept' && (a.kind === 'level' || a.kind === 'exam')).reverse().slice(0, 15);
            if (!acc.length) return ' 없음<br>';
            return `<ul class="plain-list acc-list">${acc.map(({ a, j }) => {
              const ac = C(a.idx);
              const g = GRADES.find((x) => x.id === a.grade) || GRADES[ac.gradeIdx];
              const why = a.undone ? '' : unacceptReason(st, a);
              return `<li class="${a.undone ? 'undone' : ''}"><span class="hanja">${ac.h}</span> ${hunum(ac)} — ${a.m || a.s ? `학생 답 “<b>${esc(a.m || '')} ${esc(a.s || '')}</b>”` : '<span class="muted">학생 답 기록 없음</span>'}
                <span class="small muted">(${g.name} ${a.kind === 'level' ? '레벨테스트' : '급수 시험'}, ${shortDate(a.date)})</span>
                ${a.undone ? `<span class="pill gray">${shortDate(a.undone)} 취소함</span>` : why ? `<div class="small muted">${why}</div>` : `<button class="btn ghost small-btn" data-unacc="${j}" data-st="${esc(n)}">↩ 인정 취소</button>`}</li>`;
            }).join('')}</ul>`;
          })()}
          <b>최근 글짓기</b><ul class="plain-list">${st.writings.slice(-5).reverse().map((w) => `<li>${shortDate(w.date)} “${esc(w.text)}”</li>`).join('') || '<li>없음</li>'}</ul>
          <p class="small muted" style="margin:8px 0 0">비밀번호 초기화와 학생 삭제는 '설정' 탭에서 할 수 있어요.</p></td></tr>` : '';
      return `<tr><td><button class="linkbtn" data-open-st="${esc(n)}">${esc(shortName(n))}</button></td>
        <td>${st.phase === 'done' ? '완료' : g.name}<div class="small muted">${PHASE_NAME[st.phase] || ''}${left}</div>${(st.pending || []).length ? `<div class="pill">🤔 확인 ${st.pending.length}</div>` : ''}</td>
        <td>${knownCount(st)}</td><td>${st.order.length}</td>
        <td>${ex ? `${ex.last}점<div class="small muted">${ex.attempts}번</div>` : '-'}</td>
        <td>${todaySecs(st) ? fmtTime(todaySecs(st)) : '-'}</td><td>${fmtTime(totalSecs(st))}</td>
        <td>${last ? shortDate(last) : '-'}</td></tr>${detail}`;
    }).join('');
    const TABS = [['status', '학습 현황'], ['rank', '랭킹'], ['easy', '옛말 풀이'], ['infer', '어휘 탐정'], ['cert', '합격증'], ['settings', '설정']];
    let body = '';
    if (teacherTab === 'status') {
      body = `<div class="card">
        <p class="small muted" style="margin-top:0">공부한 학생 ${list.length}명 · 이름을 누르면 자세히 볼 수 있어요.</p>
        ${list.length ? `<div style="overflow-x:auto"><table class="class-table">
          <tr><th>이름</th><th>급수·단계</th><th>아는<br>한자</th><th>공부한<br>한자</th><th>급수<br>시험</th><th>오늘<br>시간</th><th>총<br>시간</th><th>최근</th></tr>${rows}</table></div>`
          : '<p class="muted">아직 학생이 없어요.</p>'}
      </div>`;
    } else if (teacherTab === 'rank') {
      const r = ranking();
      const medal = (k) => ['🥇', '🥈', '🥉'][k - 1] || `${k}위`;
      body = `<div class="card">
        <h3 style="margin-top:0">🏆 이미 아는 한자 랭킹</h3>
        <p class="small muted" style="margin-top:0">이미 아는 한자가 많은 순서예요. 같으면 공부한 한자가 많은 학생이 앞이에요. (학생은 자기 순위만 볼 수 있어요)</p>
        ${r.length ? `<ol class="rank-list">${r.map((x) => `<li class="${x.rank <= 3 ? `top${x.rank}` : ''}"><span class="rk">${medal(x.rank)}</span><span class="nm">${esc(shortName(x.n))}</span>
          <span class="sc"><b>${x.known}</b>자<small> · 공부 ${x.learned}</small></span></li>`).join('')}</ol>` : '<p class="muted">아직 학생이 없어요.</p>'}
      </div>`;
    } else if (teacherTab === 'easy') {
      const keys = typeof EASY_MEANINGS === 'undefined' ? [] : Object.keys(EASY_MEANINGS);
      const byGrade = GRADES.map((g, k) => ({ g, k, list: HANJA.slice(g.start, g.end).filter((c) => keys.includes(c.h)) })).filter((x) => x.list.length);
      if (!byGrade.some((x) => x.k === easyGrade)) easyGrade = byGrade.length ? byGrade[0].k : 0;
      const shown = byGrade.filter((x) => x.k === easyGrade);
      const mark = (t) => esc(t).replace(/「([^」]*)」/g, '<b>$1</b>');
      body = `<div class="card">
        <h3 style="margin-top:0">📜 옛말 풀이 <span class="small muted">${keys.length}자</span></h3>
        <p class="small muted" style="margin-top:0">훈이 옛말이라 어려운 글자에 1단계 '오늘의 한자'와 한자 카드에서 '훈장님 가르침'으로 보여 주는 풀이와 예문이에요. 풀이는 표준국어대사전의 뜻풀이와 한자사전의 한자 뜻에서만 가져왔고, 글자마다 출처를 적었어요. 예문은 훈(옛말)이 들어간 표준국어대사전의 용례이고, 사전에 없으면 널리 알려진 고전에서 가져왔어요. 예문이 없는 글자는 '예문 없음'으로 표시돼요.</p>
        <div class="tabs grade-tabs easy-tabs" style="--n:${byGrade.length}">${byGrade.map(({ g, k, list }) => `<button class="${k === easyGrade ? 'on' : ''}" data-eg="${k}">${g.name}<small>${list.length}자</small></button>`).join('')}</div>
        ${shown.map(({ g, list }) => `<h4 class="easy-g">${g.name} <span class="small muted">${list.length}자</span></h4>
          <div style="overflow-x:auto"><table class="class-table easy-table">
            <tr><th>한자</th><th>훈 음</th><th>풀이 · 예문</th></tr>
            ${list.map((c) => `<tr><td class="hanja">${c.h}</td><td>${hunum(c)}</td><td>${mark(EASY_MEANINGS[c.h])}${easySrc(c) ? `<small class="note-src">출처: ${easySrc(c)}</small>` : ''}${easyExample(c) ? `<div class="ex">📖 ${easyExample(c)}</div>` : '<div class="ex muted">📖 예문 없음</div>'}</td></tr>`).join('')}
          </table></div>`).join('')}
      </div>`;
    } else if (teacherTab === 'infer') {
      // 5단계 어휘 탐정(추론) 문항 검토: 낯선 어휘, 짧은 글, 보기(정답 먼저), 추론 방법 2개
      const byGrade = GRADES.map((g, k) => ({ g, k, list: HANJA.slice(g.start, g.end).filter((c) => INFER_WORDS[c.h]) })).filter((x) => x.list.length);
      if (!byGrade.some((x) => x.k === inferGrade)) inferGrade = byGrade.length ? byGrade[0].k : 0;
      const g = byGrade.find((x) => x.k === inferGrade);
      body = `<div class="card">
        <h3 style="margin-top:0">🔍 어휘 탐정 <span class="small muted">${Object.keys(INFER_WORDS).length}문항</span></h3>
        <p class="small muted" style="margin-top:0">5단계 '어휘 탐정(추론)'에 나오는 문항이에요. 한자마다 활용 어휘에 없는 낯선 어휘 1개가 짧은 글 속에 나오고, 학생은 추론 방법을 열어 보며 뜻을 3개 가운데에서 골라요. 앱에서는 보기 순서가 섞여서 나와요.</p>
        <div class="tabs grade-tabs easy-tabs" style="--n:${byGrade.length}">${byGrade.map(({ g: gg, k, list }) => `<button class="${k === inferGrade ? 'on' : ''}" data-ig="${k}">${gg.name}<small>${list.length}자</small></button>`).join('')}</div>
        <div class="inf-list">${g ? g.list.map((c) => {
          const [word, read, parts, text, opts, k1, k2] = INFER_WORDS[c.h];
          return `<div class="inf-item">
            <div class="ii-top"><span class="hanja">${c.h}</span><span class="small muted">${hunum(c)}</span><b class="ii-word">${read} <span class="hanja">${word}</span></b></div>
            <div class="small muted">활용 어휘: ${c.words.map((w) => w.read).join(', ')}</div>
            <div class="inf-text">${esc(text).replace(read, `<b class="inf-word">${read}</b>`)}</div>
            <ul class="ii-opts">${opts.map((o, k) => `<li class="${k ? 'x' : 'ok'}">${k ? '오답' : '정답'} · ${esc(o)}</li>`).join('')}</ul>
            <div class="ii-clue"><b>방법1 문맥</b> ${esc(k1)}</div>
            <div class="ii-clue"><b>방법2 한자</b> ${esc(k2)} <span class="muted">(${esc(parts.split('/').join(' · '))})</span></div>
          </div>`;
        }).join('') : ''}</div>
      </div>`;
    } else if (teacherTab === 'cert') {
      const items = list.map((n) => {
        const st = n === user ? S : loadState(n);
        const passedG = GRADES.filter((x) => st.passed[x.id]);
        return `<li><span class="nm">${esc(shortName(n))}</span><span class="cg">${passedG.length
          ? passedG.map((x) => `<span class="cert-item">${x.name} <button class="btn soft small-btn" data-cert="${x.id}" data-st="${esc(n)}">🖨 출력</button></span>`).join('')
          : '<span class="small muted">아직 통과한 급수가 없어요</span>'}</span></li>`;
      }).join('');
      body = `<div class="card">
        <h3 style="margin-top:0">📜 합격증</h3>
        <p class="small muted" style="margin-top:0">급수 시험에 통과한 급수만 '출력' 버튼이 나와요.</p>
        ${list.length ? `<ul class="cert-list">${items}</ul>` : '<p class="muted">아직 학생이 없어요.</p>'}
      </div>
      <div class="card">
        <form class="setting" id="certf" autocomplete="off">
          <div class="txt"><b>합격증에 넣을 이름</b><div class="small muted">비워 두면 넣지 않아요. 이 기기에 저장돼요.</div>
            <input id="cschool" class="text-input" maxlength="30" placeholder="학교 이름 (예: 한빛초등학교)" value="${esc(certInfo().school)}">
            <input id="cteacher" class="text-input" maxlength="20" placeholder="담임 이름" value="${esc(certInfo().teacher)}"><div id="cfb"></div></div>
          <button class="btn ghost">저장</button>
        </form>
      </div>`;
    } else {
      body = `<div class="card">
        <h3 style="margin-top:0">👥 학생 계정 관리</h3>
        <p class="small muted" style="margin-top:0">🔑 초기화는 비밀번호를 새로 정하고, 🗑 삭제는 학생과 학습 기록을 지워요. 한 명씩 하거나, 여러 명을 골라 한꺼번에 할 수 있어요.</p>
        ${list.length ? `<div class="acct-bar">
            <label class="row small"><input type="checkbox" id="acct-all"> 모두 선택</label><span class="muted small" id="acct-n"></span>
            <span class="spacer"></span>
            <button class="btn soft small-btn" id="acct-reset" disabled>비번 초기화</button>
            <button class="btn ghost small-btn" id="acct-del" disabled>계정 삭제</button>
          </div>
          <ul class="acct-list">${list.map((n) => `<li>
            <label class="row"><input type="checkbox" class="acct-ck" value="${esc(n)}"><span class="nm">${esc(shortName(n))}</span>${shortName(n) !== n ? `<small class="muted">${esc(n)}</small>` : ''}</label>
            <span class="acct-btns"><button class="btn soft small-btn" data-reset="${esc(n)}" title="비밀번호 초기화">🔑 초기화</button><button class="btn ghost small-btn" data-del="${esc(n)}" title="학생 삭제">🗑 삭제</button></span>
          </li>`).join('')}</ul>` : '<p class="muted">아직 학생이 없어요.</p>'}
      </div>
      <div class="card">
        <form class="setting" id="tpw" autocomplete="off">
          <div class="txt"><b>선생님 비밀번호 바꾸기</b><input id="tn" type="password" class="text-input" placeholder="새 비밀번호 (4글자 이상)"><div id="tfb"></div></div>
          <button class="btn ghost">바꾸기</button>
        </form>
        <button class="btn soft block" id="tout" style="margin-top:8px">선생님 메뉴 닫기</button>
      </div>`;
    }
    $app.innerHTML = `
      <div class="row" style="margin-bottom:10px"><a href="${back}" class="small">← 돌아가기</a></div>
      <h2 style="margin:0 0 10px">👩‍🏫 선생님 메뉴</h2>
      <div class="tabs teacher-tabs">${TABS.map(([k, t]) => `<button class="${k === teacherTab ? 'on' : ''}" data-ttab="${k}">${t}</button>`).join('')}</div>
      ${body}`;
    $app.querySelectorAll('[data-ttab]').forEach((b) => b.addEventListener('click', () => { teacherTab = b.dataset.ttab; renderTeacher(); }));
    $app.querySelectorAll('[data-eg]').forEach((b) => b.addEventListener('click', () => { easyGrade = +b.dataset.eg; renderTeacher(); }));
    $app.querySelectorAll('[data-ig]').forEach((b) => b.addEventListener('click', () => { inferGrade = +b.dataset.ig; renderTeacher(); }));
    $app.querySelectorAll('[data-open-st]').forEach((b) => b.addEventListener('click', () => {
      teacherOpen = teacherOpen === b.dataset.openSt ? null : b.dataset.openSt;
      renderTeacher();
    }));
    $app.querySelectorAll('[data-unacc]').forEach((b) => b.addEventListener('click', () => {
      const n = b.dataset.st;
      const j = +b.dataset.unacc;
      const a0 = (n === user ? S : loadState(n)).activity[j];
      if (!a0 || a0.type !== 'accept') return;
      const what = a0.kind === 'level' ? '아는 한자에서 빼고 공부할 한자에 넣어요' : '틀린 답으로 되돌리고 다시 익힌 뒤 재시험을 보게 해요';
      if (!confirm(`${shortName(n)}의 ${C(a0.idx).h}(${hunum(C(a0.idx))}) 인정을 취소할까요?\n${what}.`)) return;
      const why = unacceptReason(n === user ? S : loadState(n), a0);
      if (why) { alert(why); return; }
      teacherDo(n, () => {
        const st = n === user ? S : loadState(n);
        const a = st.activity[j];
        if (!a || a.type !== 'accept' || a.idx !== a0.idx || a.undone || !unacceptAnswer(st, a)) return;
        if (n === user) save(); else lsSet(stateKey(n), JSON.stringify(st));
      });
      renderTeacher();
    }));
    $app.querySelectorAll('[data-acc], [data-rej]').forEach((b) => b.addEventListener('click', () => {
      const n = b.dataset.st;
      const q0 = ((n === user ? S : loadState(n)).pending || [])[+(b.dataset.acc ?? b.dataset.rej)];
      if (!q0) return;
      const acc = b.dataset.acc !== undefined;
      teacherDo(n, () => {
        const st = n === user ? S : loadState(n);
        const k = (st.pending || []).findIndex((q) => q.idx === q0.idx && q.kind === q0.kind && q.grade === q0.grade);
        if (k < 0) return;
        const q = st.pending.splice(k, 1)[0];
        if (acc) acceptAnswer(st, q);
        if (n === user) save(); else lsSet(stateKey(n), JSON.stringify(st));
      });
      renderTeacher();
    }));
    // 비밀번호 초기화·학생 삭제 (한 명 또는 고른 학생 모두)
    const resetPw = (names) => {
      const who = names.length === 1 ? shortName(names[0]) : `${names.length}명`;
      const pw = prompt(`${who}의 새 비밀번호를 입력하세요 (4글자 이상)${names.length > 1 ? '\n고른 학생 모두 같은 비밀번호로 바뀌어요.' : ''}`);
      if (pw === null) return;
      if (pw.length < 4) { alert('4글자 이상으로 입력해 주세요.'); return; }
      names.forEach((n) => teacherDo(n, () => setPassword(n, pw)));
      alert(`${who}의 비밀번호를 바꿨어요.`);
    };
    const delStudents = (names) => {
      const who = names.length === 1 ? shortName(names[0]) : `${names.map(shortName).join(', ')} (${names.length}명)`;
      if (!confirm(`${who}의 모든 학습 기록을 지우고 학생을 삭제할까요? 되돌릴 수 없어요.`)) return;
      if (names.length > 1 && !confirm(`정말 ${names.length}명을 모두 삭제할까요?`)) return;
      names.forEach((n) => { teacherDo(n, () => removeUser(n)); if (n === user) logout(); });
      teacherOpen = null;
      renderTeacher();
    };
    $app.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () => resetPw([b.dataset.reset])));
    const checked = () => [...$app.querySelectorAll('.acct-ck:checked')].map((x) => x.value);
    const syncBar = () => {
      const n = checked().length;
      const all = $app.querySelectorAll('.acct-ck').length;
      ['acct-reset', 'acct-del'].forEach((id) => { const b = document.getElementById(id); if (b) b.disabled = !n; });
      const lbl = document.getElementById('acct-n');
      if (lbl) lbl.textContent = n ? `(${n}명)` : '';
      const allBox = document.getElementById('acct-all');
      if (allBox) { allBox.checked = n > 0 && n === all; allBox.indeterminate = n > 0 && n < all; }
    };
    $app.querySelectorAll('.acct-ck').forEach((x) => x.addEventListener('change', syncBar));
    if (document.getElementById('acct-all')) {
      document.getElementById('acct-all').addEventListener('change', (e) => { $app.querySelectorAll('.acct-ck').forEach((x) => { x.checked = e.target.checked; }); syncBar(); });
      document.getElementById('acct-reset').addEventListener('click', () => { if (checked().length) resetPw(checked()); });
      document.getElementById('acct-del').addEventListener('click', () => { if (checked().length) delStudents(checked()); });
    }
    $app.querySelectorAll('[data-cert]').forEach((b) => b.addEventListener('click', () => {
      const n = b.dataset.st;
      printCertificate(n, n === user ? S : loadState(n), GRADES.find((x) => x.id === b.dataset.cert));
    }));
    if (document.getElementById('certf')) document.getElementById('certf').addEventListener('submit', (e) => {
      e.preventDefault();
      lsSet(CERT_KEY, JSON.stringify({ school: document.getElementById('cschool').value.trim(), teacher: document.getElementById('cteacher').value.trim() }));
      document.getElementById('cfb').innerHTML = '<div class="feedback ok">저장했어요.</div>';
    });
    $app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => delStudents([b.dataset.del])));
    if (document.getElementById('tpw')) document.getElementById('tpw').addEventListener('submit', (e) => {
      e.preventDefault();
      const p = document.getElementById('tn').value;
      const ok = p.length >= 4;
      if (ok) setTeacher(p);
      document.getElementById('tfb').innerHTML = `<div class="feedback ${ok ? 'ok' : 'no'}">${ok ? '바꿨어요.' : '4글자 이상으로 입력해 주세요.'}</div>`;
    });
    if (document.getElementById('tout')) document.getElementById('tout').addEventListener('click', () => { teacherOk = false; location.hash = back; });
  }

  /* ================= 라우터 ================= */
  function route() {
    if (isStale()) restoreUser();
    const hash = location.hash.replace(/^#\/?/, '');
    const parts = hash.split('/').filter(Boolean);
    document.getElementById('today-label').textContent = koDate(today());
    const who = document.getElementById('who');
    who.textContent = user ? `👤 ${user}` : '';
    who.hidden = !user;
    document.getElementById('logout').hidden = !user;
    document.querySelectorAll('.modal-back, .teacher-pop').forEach((m) => m.remove());
    if (!['lesson', 'weekly', 'review', 'extra', 'relearn', 'oldreview'].includes(parts[0])) stopTimer();
    if (user && unsaved) { save(); unsaved = 0; }
    document.body.classList.remove('in-lesson', 'logged-out');
    window.scrollTo(0, 0);

    if (parts[0] === 'teacher') {
      renderTeacher();
      // 다른 기기에서 공부한 학생들의 기록도 받아 와요.
      cloud.pullAll().then((changed) => {
        if (changed && location.hash.replace(/^#\/?/, '').startsWith('teacher')) { restoreUser(); renderTeacher(); }
      });
      return;
    }
    if (!user) { stopTimer(); renderLogin(); return; }
    const entering = justEntered;
    justEntered = false;
    switch (parts[0]) {
      case 'lesson': startLesson('lesson'); break;
      case 'extra': startLesson('extra'); break;
      case 'relearn': startLesson('relearn'); break;
      case 'weekly': startLesson('weekly'); break;
      case 'review': startLesson('review'); break;
      case 'oldreview': startLesson('oldreview'); break;
      case 'level': startTest('level'); break;
      case 'test': startTest('exam'); break;
      case 'list': renderList(); break;
      case 'records': renderRecords(); break;
      case 'exam': renderExamHome(); break;
      case 'settings': renderSettings(); break;
      default: renderHome(entering);
    }
  }

  document.getElementById('who').addEventListener('click', () => { location.hash = '#/records'; });
  document.getElementById('logout').addEventListener('click', () => {
    if (!confirm('로그아웃할까요?')) return;
    stopTimer();
    cloud.flush();
    logout();
    goHash('#/');
  });
  window.addEventListener('hashchange', route);

  // 공부 중이 아닐 때 다시 화면으로 돌아오면, 다른 기기에서 공부한 기록을 받아 와요.
  const busyScreens = ['lesson', 'weekly', 'review', 'extra', 'relearn', 'oldreview', 'level', 'test'];
  function onScreen() { return location.hash.replace(/^#\/?/, '').split('/')[0]; }
  let lastRefresh = 0;
  async function refresh() {
    if (document.visibilityState !== 'visible' || busyScreens.includes(onScreen())) return;
    lastRefresh = Date.now();
    const was = user;
    const changed = onScreen() === 'teacher' ? await cloud.pullAll() : await cloud.pullOne(user);
    if (changed && !busyScreens.includes(onScreen())) {
      restoreUser();
      if (user !== was) session = null;
      route();
    }
  }
  document.addEventListener('visibilitychange', refresh);
  // 같은 기기의 다른 탭·창에서 기록이 바뀌면 이 화면도 새 기록으로 바꿔요.
  function followOtherTab() {
    const was = user;
    restoreUser();
    if (user !== was) { stopTimer(); session = null; location.hash = '#/'; route(); return; }
    if (!busyScreens.includes(onScreen())) route();
  }
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === CURRENT_KEY || e.key === USERS_KEY || e.key === PW_KEY) { followOtherTab(); return; }
    if (user && e.key === stateKey(user) && isStale()) followOtherTab();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && isStale()) followOtherTab(); });
  window.addEventListener('focus', () => { if (Date.now() - lastRefresh > 5000) refresh(); });
  // 켜 둔 채로 두는 교실 컴퓨터도 1분마다 새 기록을 확인해요.
  setInterval(() => { if (user) refresh(); }, 60000);

  // 다른 기기에서 먼저 바뀐 기록이 있어 이 기기의 저장을 멈추고 서버 기록을 받아 온 경우
  cloud.onConflict((name) => {
    if (name !== user) {
      redoTeacherOps(name);
      if (onScreen() === 'teacher' && teacherOk) renderTeacher();
      return;
    }
    stopTimer();
    session = null;
    restoreUser();
    redoTeacherOps(name);
    alert('다른 기기에서 공부한 기록이 있어서 그 기록으로 바꿨어요.');
    location.hash = '#/';
    route();
  });

  // 처음 열 때: 서버의 기록을 받아 온 뒤 화면을 그려요.
  (async () => {
    if (cloud.on) {
      $app.innerHTML = '<div class="card center"><p class="muted">기록을 불러오는 중…</p></div>';
      await cloud.pullAll();
    }
    restoreUser();
    route();
  })();
})();
