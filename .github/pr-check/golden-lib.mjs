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
