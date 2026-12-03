#!/usr/bin/env node
/**
 * PR 자동 검사 (제안서 5번, 2026-11-15 도입)
 * - 스크립트 문법, 화면에 없는 id 참조(새로 생긴 것만), 버전 올렸는지, 토큰처럼 보이는 문자열이 새로 생겼는지 확인.
 * - 11-15~12-02는 "경고만" 시범. 2026-12-03부터 정희님 결정 (나): 문법 오류·계산 기준값 불일치는 실패(❌)로 끝낸다
 *   (그 외는 여전히 경고만). 결과는 PR의 Job Summary(Checks 탭)에 보기 쉽게 남긴다.
 * - 2주 뒤 정말 막고 싶은 항목이 생기면, 그 항목만 `process.exitCode = 1`로 바꾸면 된다(아래 FAIL_ON 참고).
 * - [2026-12-03] 저장소 맨 위 폴더에서 실행해야 한다(`node .github/pr-check/check.mjs`). 11-15~12-03에는 워크플로가
 *   .github/pr-check 폴더 안에서 실행해 index.html 등을 못 찾고 1~4번 검사를 조용히 건너뛰고 있었다(토큰 줄만 남음).
 *   아래 맨 처음에 맨 위 폴더로 옮겨 가므로, 어디서 실행해도 같은 결과가 나온다.
 * - [2026-12-03] 6) 계산 기준값 테스트(golden.mjs) 추가.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// ---- 저장소별 설정 (이 블록만 저장소마다 다름) ----
const CONFIG = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
process.chdir(new URL('../../', import.meta.url).pathname); // 저장소 맨 위 폴더 기준으로 파일을 찾는다(2026-12-03 수정)
// ----------------------------------------------------

const BASE_REF = process.env.BASE_REF || 'origin/main';
const warnings = []; // {level: 'ok'|'warn'|'info', text}
let blocking = []; // [2026-12-03 정희님 결정 (나)] 병합을 막는 문제(문법 오류·계산 기준값 불일치·기준값 테스트 실행 실패)
const ok = (t) => warnings.push({ level: 'ok', text: t });
const warn = (t) => warnings.push({ level: 'warn', text: t });
const info = (t) => warnings.push({ level: 'info', text: t });

function readAt(ref, path) {
  try { return execSync(`git show ${ref}:${path}`, { maxBuffer: 1024 * 1024 * 50 }).toString('utf8'); }
  catch { return null; }
}
function fileChanged(path) {
  try {
    const out = execSync(`git diff --name-only ${BASE_REF}...HEAD -- ${path}`).toString('utf8').trim();
    return out.length > 0;
  } catch { return false; }
}
function addedLines(path) {
  try {
    const diff = execSync(`git diff ${BASE_REF}...HEAD -- ${path}`, { maxBuffer: 1024 * 1024 * 50 }).toString('utf8');
    return diff.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).map(l => l.slice(1));
  } catch { return []; }
}

// 1) <script> 블록 문법 검사 (HTML 파일)
function extractScripts(html) {
  const blocks = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    if (/\bsrc\s*=/.test(attrs)) continue;
    if (/type\s*=\s*["'](?!text\/javascript)[^"']+["']/.test(attrs)) continue;
    blocks.push(m[2]);
  }
  return blocks.join('\n;\n');
}
for (const htmlPath of CONFIG.htmlFiles || []) {
  if (!existsSync(htmlPath)) continue;
  const html = readFileSync(htmlPath, 'utf8');
  const code = extractScripts(html);
  const tmp = join(mkdtempSync(join(tmpdir(), 'prcheck-')), 'check.js');
  writeFileSync(tmp, code);
  try {
    execSync(`node --check ${tmp}`, { stdio: 'pipe' });
    ok(`\`${htmlPath}\` 스크립트 문법 검사 통과`);
  } catch (e) {
    blocking.push(`${htmlPath} 문법 오류`);
    warn(`\`${htmlPath}\` 스크립트 문법 오류:\n\`\`\`\n${String(e.stderr || e.message).slice(0, 1500)}\n\`\`\``);
  }
}

// 2) 서버 코드(gas/Code.gs, worker.js) 문법 검사
// node --check는 확장자로 모듈 형식을 가리므로, .gs처럼 낯선 확장자는 .js로 복사한 임시파일로 검사한다.
for (const jsPath of CONFIG.jsFiles || []) {
  if (!existsSync(jsPath)) continue;
  const tmp = join(mkdtempSync(join(tmpdir(), 'prcheck-')), 'check.js');
  writeFileSync(tmp, readFileSync(jsPath, 'utf8'));
  try {
    execSync(`node --check ${tmp}`, { stdio: 'pipe' });
    ok(`\`${jsPath}\` 문법 검사 통과`);
  } catch (e) {
    blocking.push(`${jsPath} 문법 오류`);
    warn(`\`${jsPath}\` 문법 오류:\n\`\`\`\n${String(e.stderr || e.message).slice(0, 1500)}\n\`\`\``);
  }
}

// 3) DOM id 전수대조 — base 대비 "새로 생긴" 미참조 id만 알림(기존에 있던 건 소음이라 제외)
function domCheck(html) {
  const ids = new Set(Array.from(html.matchAll(/\bid=["']([^"']+)["']/g)).map(m => m[1]));
  const refs = new Set([
    ...Array.from(html.matchAll(/getElementById\(\s*["']([^"']+)["']\s*\)/g)).map(m => m[1]),
    ...Array.from(html.matchAll(/\$\(\s*['"]([A-Za-z][\w-]*)['"]\s*\)/g)).map(m => m[1]),
  ]);
  return [...refs].filter(r => !ids.has(r)).sort();
}
for (const htmlPath of CONFIG.htmlFiles || []) {
  if (!existsSync(htmlPath)) continue;
  const headHtml = readFileSync(htmlPath, 'utf8');
  const baseHtml = readAt(BASE_REF, htmlPath);
  const headMissing = new Set(domCheck(headHtml));
  const baseMissing = baseHtml ? new Set(domCheck(baseHtml)) : new Set();
  const newlyMissing = [...headMissing].filter(x => !baseMissing.has(x));
  if (newlyMissing.length) warn(`\`${htmlPath}\` 에 새로 생긴 미참조 id(화면에 없는데 JS가 찾음): ${newlyMissing.map(x => '`' + x + '`').join(', ')}`);
  else ok(`\`${htmlPath}\` DOM id 전수대조 — 새로 생긴 미참조 id 없음`);
}

// 4) 버전 올렸는지 — 파일이 바뀌었는데 버전 문자열 줄은 안 바뀌었으면 경고
for (const v of CONFIG.versionChecks || []) {
  if (!fileChanged(v.file)) continue;
  const headFile = existsSync(v.file) ? readFileSync(v.file, 'utf8') : '';
  const baseFile = readAt(BASE_REF, v.file) || '';
  const re = new RegExp(v.pattern);
  const headLine = (headFile.match(re) || [null])[0];
  const baseLine = (baseFile.match(re) || [null])[0];
  if (headLine && headLine !== baseLine) ok(`\`${v.file}\` ${v.label} 올림 확인`);
  else warn(`\`${v.file}\`가 바뀌었는데 ${v.label}을(를) 못 찾았거나 그대로예요 — 배포해도 캐시가 안 바뀔 수 있어요. 확인해 주세요(패턴: \`${v.pattern}\`).`);
}

// 5) 토큰처럼 보이는 새 문자열(코드에 직접 박힌 비밀값 의심) — 추가된 줄만 검사.
// "key"라는 단어가 그냥 들어간 일반 코드(예: 일정표의 key: 'autoReflectIntraday_0905')까지 걸리지 않도록,
// 변수/속성 이름 자체가 key·token·secret 등을 포함하고 바로 그 자리에서 긴 무작위 문자열을 대입하는 경우만 본다.
const SECRET_ASSIGN_RE = /\b[A-Za-z_]*(?:api[_-]?key|token|secret|password)[A-Za-z_]*\s*[:=]\s*['"][A-Za-z0-9_\-]{16,}['"]/gi;
// 변수 이름이 "...KEY"로 끝나되 흔한 비-비밀 용도(날짜/일정 key, 배열 key 등)는 값 자체가 사람이 읽는 평문(영문 식별자)일 때가 많다.
// 값이 무작위로 보이는지까지는 못 가리므로, 흔한 오탐원인 "key: '영문+숫자로만 된 식별자 느낌'"은 그대로 둔다(그래도 거의 안 걸림: 위 정규식이 "KEY/TOKEN/SECRET"를 포함한 "이름" 자체를 요구함).
for (const f of [...(CONFIG.htmlFiles || []), ...(CONFIG.jsFiles || [])]) {
  if (!existsSync(f)) continue;
  const added = addedLines(f);
  const hits = [];
  added.forEach(line => {
    const m = line.match(SECRET_ASSIGN_RE);
    if (m) hits.push(...m);
  });
  if (hits.length) warn(`\`${f}\`에 새로 추가된 줄에 키·토큰 이름의 변수에 긴 문자열을 바로 대입한 곳이 있어요(오탐 가능, 눈으로 확인 필요): ${[...new Set(hits)].slice(0, 5).join(', ')}`);
}
if (!warnings.some(w => w.level === 'warn' && /키·토큰/.test(w.text))) info('새로 추가된 줄에서 키·토큰 이름에 긴 문자열을 바로 대입한 곳 없음');

// 6) 계산 기준값 테스트(N1, 2026-12-03) — 옆에 golden.mjs가 있으면 실행한다(저장소마다 내용이 다름, 가짜 예시 데이터).
// 점수·금액 계산을 바꾼 PR이 손계산으로 확인해 둔 기준값을 바꾸면 여기서 ⚠️로 알린다.
{
  const goldenPath = new URL('./golden.mjs', import.meta.url);
  if (existsSync(goldenPath)) {
    try {
      const out = execSync(`node "${goldenPath.pathname}"`, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 20, timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'] });
      const line = out.split('\n').find(l => l.startsWith('GOLDEN_RESULT:'));
      if (!line) throw new Error('결과 줄(GOLDEN_RESULT)이 없음');
      const res = JSON.parse(line.slice('GOLDEN_RESULT:'.length));
      const soft = res.filter(r => !r.ok && r.soft);   // 알림만(병합은 막지 않음): 예) 확인 필요 휴장일, 다른 저장소와 비교
      soft.forEach(r => warn(`(알림·병합은 막지 않음) ${r.name}: 지금 \`${JSON.stringify(r.actual)}\``));
      const bad = res.filter(r => !r.ok && !r.soft);
      if (bad.length) blocking.push(`계산 기준값 ${bad.length}개 불일치`);
      if (bad.length) warn(`계산 기준값 테스트 ${res.length}개 중 **${bad.length}개가 기준값과 달라요** — 계산 규칙을 일부러 바꾼 게 아니라면 버그예요:\n` +
        bad.slice(0, 15).map(r => `- ${r.name}: 기준 \`${JSON.stringify(r.expected)}\` → 지금 \`${JSON.stringify(r.actual)}\``).join('\n'));
      else ok(`계산 기준값 테스트 ${res.length - soft.length}개 모두 통과(가짜 예시 데이터, 손계산 기준값과 일치)`);
    } catch (e) {
      blocking.push('계산 기준값 테스트 실행 실패');
      warn(`계산 기준값 테스트를 실행하지 못했어요(검사 장치 문제일 수 있음):\n\`\`\`\n${String(e.stderr || e.message).slice(0, 1200)}\n\`\`\``);
    }
  }
}

// ---- 결과 출력 ----
const lines = [];
lines.push(`## 🧪 PR 자동 검사`);
lines.push('');
lines.push(blocking.length ? `### ⛔ 병합을 막는 문제: ${blocking.join(' · ')}` : `### ✅ 병합을 막는 문제 없음 (⚠️ 표시는 참고용 경고)`);
lines.push('');
for (const w of warnings) {
  const icon = w.level === 'ok' ? '✅' : w.level === 'warn' ? '⚠️' : 'ℹ️';
  lines.push(`${icon} ${w.text}`);
  lines.push('');
}
const summary = lines.join('\n');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });

// [2026-12-03 정희님 결정 (나)] 문법 오류·계산 기준값 불일치·기준값 테스트 실행 실패는 검사를 실패로 끝내 병합을 막는다
// (Claude는 실패한 PR을 합치지 않는다. 버튼 자체를 막는 GitHub 브랜치 보호 설정은 Claude 권한 밖이라 아직 없음). 나머지(버전 안 올림·id·토큰 의심·soft 알림)는 경고만.
// FAIL_ON=warn을 주면 모든 경고에서 실패(예전 옵션, 지금은 안 씀).
if (blocking.length || (process.env.FAIL_ON === 'warn' && warnings.some(w => w.level === 'warn'))) {
  process.exitCode = 1;
}
