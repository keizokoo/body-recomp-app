/**
 * 계산 기준값 테스트(N1, 2026-12-03 도입) 공통 도우미 — 세 저장소(머니트레일·바디·마이라이프)에 같은 파일.
 * 저장소마다 다른 건 옆의 golden.mjs(테스트 내용)뿐이다. check.mjs가 golden.mjs를 실행해 결과를 PR 요약에 넣는다.
 * - loadGas(path): 서버 코드(Code.gs)를 구글 서비스 없이 Node 안에서 불러와 순수 계산 함수를 직접 부른다.
 * - withApp(htmlPath, fn): index.html을 실제 브라우저(헤드리스)로 열어 화면 코드의 계산 함수를 직접 부른다.
 *   외부 주소(구글·CDN 등)는 모두 막아 실제 데이터·서버에 닿지 않는다. 브라우저는 playwright 또는 playwright-core +
 *   환경변수 CHROME_PATH(깃허브 서버엔 크롬이 이미 깔려 있음)로 연다.
 * - 테스트 데이터는 전부 "가짜 예시"(공개 저장소라 실제 몸·돈 기록을 넣지 않는다). 기댓값은 손계산으로 먼저 적는다.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

export function loadGas(path, extra = {}) {
  const noop = () => {};
  const ctx = Object.assign({ console: { log: noop, warn: noop, error: noop, info: noop }, Logger: { log: noop } }, extra);
  vm.createContext(ctx);
  vm.runInContext(readFileSync(path, 'utf8'), ctx, { filename: path });
  return ctx;
}

async function loadPlaywright() {
  const bases = [join(process.cwd(), 'noop.js'), import.meta.url, '/tmp/pw/noop.js']; // /tmp/pw = 깃허브 검사 서버에서 받아 둔 곳
  for (const name of ['playwright', 'playwright-core']) {
    for (const b of bases) { try { return createRequire(b)(name); } catch {} }
  }
  throw new Error('playwright(또는 playwright-core)를 찾지 못함');
}

export async function withApp(htmlPath, fn, { waitMs = 2500 } = {}) {
  const { chromium } = await loadPlaywright();
  const opts = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {};
  const browser = await chromium.launch(Object.assign({ args: ['--no-sandbox'] }, opts));
  const root = resolve(process.cwd());
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e.message || e)));
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname !== 'golden.local') return route.fulfill({ status: 404, body: '' });
      const f = join(root, u.pathname === '/' ? htmlPath : u.pathname);
      if (!u.pathname.startsWith('/api/') && existsSync(f) && statSync(f).isFile()) return route.fulfill({ path: f });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://golden.local/' + htmlPath, { waitUntil: 'load' });
    await page.waitForTimeout(waitMs);
    return await fn(page, pageErrors);
  } finally { await browser.close(); }
}

/** 숫자 비교: 소수 tol 이내면 같다고 본다(기본 0 = 정확히 같아야 함). */
export function same(a, b, tol = 0) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tol;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 결과 한 줄: {name, ok, expected, actual} — check.mjs가 GOLDEN_RESULT 줄을 읽는다. */
export function report(results) {
  console.log('GOLDEN_RESULT:' + JSON.stringify(results));
}

/* ---- 공휴일·휴장일 표 일치 검사(N3, 2026-12-03) — 머니트레일·마이라이프가 같이 쓴다 ----
   ref = .github/pr-check/holidays.json(두 저장소 같은 파일). 결과 항목에 soft:true가 붙으면 ⚠️만 보이고 병합은 막지 않는다. */
export function loadHolidayRef(path = '.github/pr-check/holidays.json') { return JSON.parse(readFileSync(path, 'utf8')); }
const flat = byYear => Object.values(byYear || {}).flat().sort();
const isWeekend = d => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return w === 0 || w === 6; };
/** 앱·서버의 표 하나를 기준표와 대조: 빠진 날·더 있는 날을 보여준다. fromDate가 있으면 그 날짜 이후만 비교(일부 기간만 담은 표용). */
export function holidayListResult(name, actual, expected, fromDate = '') {
  const a = [...new Set(actual)].filter(d => d >= fromDate).sort(), e = [...new Set(expected)].filter(d => d >= fromDate).sort();
  const missing = e.filter(d => !a.includes(d)), extra = a.filter(d => !e.includes(d));
  return { name, ok: !missing.length && !extra.length, expected: '기준표와 같음', actual: (missing.length || extra.length) ? { 빠진날: missing, 더있는날: extra } : '기준표와 같음' };
}
/** 기준표 자체 점검: ① 평일 공휴일은 모두 휴장일 ② 휴장일인데 공휴일이 아닌 평일은 05-01·12-31·확인 필요 날짜뿐 ③ 마지막 해 일치 ④ 확인 필요 날짜 알림(soft) */
export function holidayRefResults(ref) {
  const krx = flat(ref.krx), pub = flat(ref.public), pend = Object.keys(ref.pending || {}), only = Object.keys(ref.krxOnlyMmdd || {});
  const out = [];
  const pubNotKrx = pub.filter(d => !isWeekend(d) && !krx.includes(d));
  out.push({ name: '기준표: 평일 공휴일은 모두 휴장일', ok: !pubNotKrx.length, expected: [], actual: pubNotKrx });
  const krxOdd = krx.filter(d => !isWeekend(d) && !pub.includes(d) && !only.includes(d.slice(5)) && !pend.includes(d));
  out.push({ name: '기준표: 공휴일이 아닌 평일 휴장일은 05-01·12-31·확인 필요 날짜뿐', ok: !krxOdd.length, expected: [], actual: krxOdd });
  const years = [...Object.keys(ref.krx), ...Object.keys(ref.public)].map(Number);
  out.push({ name: '기준표: 마지막 해 = lastYear', ok: Math.max(...years) === ref.lastYear, expected: ref.lastYear, actual: Math.max(...years) });
  if (pend.length) out.push({ name: `확인 필요 날짜 ${pend.length}개(연말 KRX 공지로 확정 후 holidays.json·앱·서버를 함께 정리)`, ok: false, soft: true, expected: '없음', actual: ref.pending });
  const nowY = new Date().getUTCFullYear(), nowM = new Date().getUTCMonth() + 1;
  if (ref.lastYear < nowY || (ref.lastYear === nowY && nowM >= 11)) out.push({ name: `다음 해(${ref.lastYear + 1}년) 공휴일·휴장일 표 등록 필요`, ok: false, soft: true, expected: ref.lastYear + 1, actual: ref.lastYear });
  return out;
}
export { flat as holidayFlat };
