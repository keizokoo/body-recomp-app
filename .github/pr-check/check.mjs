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
 * - [2026-12-04] 7) 세 저장소 공통 파일 대조(shared.json, 앱3종 2차점검 E-1) 추가.
 * - [2026-12-05] 5-2) 공개 저장소 문서 속 내부 번호·메일 주소 경고(앱3종 2차점검 C-6) 추가.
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

// 5-2) 공개 저장소 문서 속 내부 정보(앱3종 2차점검 C-6, 2026-12-05) — 추가된 줄만, 경고만(병합은 막지 않음).
// 공개 저장소(shared.json publicRepos: 마이라이프·바디)의 .md 문서에 구글 시트·드라이브 파일 번호, Claude 대화·예약 번호,
// 메일 주소가 새로 들어가면 알린다. 이런 번호는 Drive·예약 목록에서 이름으로 찾으면 되므로 문서에는 이름만 적는다.
// (git 커밋 번호처럼 소문자 16진수만 있는 값은 걸리지 않게, 파일 번호는 대문자가 섞인 경우만 본다.)
{
  let selfRepo = process.env.GITHUB_REPOSITORY || '';
  if (!selfRepo) { try { selfRepo = (execSync('git config --get remote.origin.url').toString().match(/([\w.-]+\/[\w.-]+?)(?:\.git)?\s*$/) || [])[1] || ''; } catch {} }
  let pubRepos = [];
  try { pubRepos = JSON.parse(readFileSync(new URL('./shared.json', import.meta.url), 'utf8')).publicRepos || []; } catch {}
  if (selfRepo && pubRepos.some(r => selfRepo.endsWith(r.split('/')[1]))) {
    let mdFiles = [];
    try { mdFiles = execSync(`git diff --name-only ${BASE_REF}...HEAD`).toString('utf8').split('\n').filter(f => /\.md$/i.test(f) && existsSync(f)); } catch {}
    const PRIVATE_RES = [
      [/\b1[A-Za-z0-9_-]{24,}\b/g, s => /[A-Z]/.test(s) && /[a-z]/.test(s)],   // 구글 시트·드라이브 파일 번호
      [/\bsession_[A-Za-z0-9]{10,}/g, () => true],                               // Claude 대화 번호
      [/\btrig_[A-Za-z0-9]{10,}/g, () => true],                                  // 예약 작업 번호
      [/[\w.+-]+@(?:gmail|naver|daum|kakao|hanmail|outlook|hotmail)\.[a-z.]+/gi, () => true], // 개인 메일 주소
    ];
    const found = [];
    for (const f of mdFiles) {
      addedLines(f).forEach(line => PRIVATE_RES.forEach(([re, keep]) => (line.match(re) || []).filter(keep).forEach(m => found.push(`${f}: ${m.slice(0, 6)}…`))));
    }
    if (found.length) warn(`공개 저장소 문서에 내부 번호·메일 주소로 보이는 값이 새로 들어갔어요(오탐 가능, 눈으로 확인): ${[...new Set(found)].slice(0, 5).join(', ')} — 번호 대신 이름만 적어 주세요(C-6).`);
    else info('공개 저장소 문서에 새로 들어간 내부 번호·메일 주소 없음');
  }
}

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

// 7) 세 저장소 공통 파일이 서로 같은지(E-1, 2026-12-04) — 목록·지문은 shared.json(세 저장소 같은 파일).
// ① 이 저장소의 공통 파일 지문이 shared.json과 다르면 ⚠️ : 한 저장소에서만 고쳤다는 뜻. 세 저장소를 같이 고친 뒤
//    `node .github/pr-check/check.mjs --update-shared`로 지문을 새로 적고, 그 shared.json을 세 저장소에 똑같이 넣는다.
// ② 공개 저장소(마이라이프·바디)의 main에 있는 shared.json과 지문이 다르면 알림(먼저 병합된 쪽에 맞춰질 때까지 잠시 뜰 수 있음).
//    머니트레일은 비공개라 다른 저장소에서 못 읽음 — 머니트레일 PR에서만 나머지 둘과 비교된다.
// 병합은 막지 않는다(정희님 결정 (나): 막는 건 문법 오류·계산 기준값뿐).
{
  const sharedUrl = new URL('./shared.json', import.meta.url);
  if (existsSync(sharedUrl)) {
    const { createHash } = await import('node:crypto');
    const shared = JSON.parse(readFileSync(sharedUrl, 'utf8'));
    const partOf = (path) => {                       // "sw.js#공통 본문"처럼 # 뒤가 있으면 표시 줄부터 끝까지만
      const [file, part] = path.split('#');
      if (!existsSync(file)) return null;
      let text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      if (part) { const i = text.indexOf(shared.markers && shared.markers[path] || '\u0000'); if (i < 0) return null; text = text.slice(i); }
      return text;
    };
    const hashOf = (path) => { const t = partOf(path); return t == null ? null : createHash('sha256').update(t, 'utf8').digest('hex').slice(0, 16); };
    const now = {};
    Object.keys(shared.files || {}).forEach(path => { now[path] = hashOf(path); });
    if (process.argv.includes('--update-shared')) {
      shared.files = now;
      writeFileSync(sharedUrl, JSON.stringify(shared, null, 2) + '\n');
      info('shared.json 지문을 지금 파일로 새로 적었어요(세 저장소에 같은 shared.json을 넣어 주세요)');
    } else {
      const diff = Object.keys(now).filter(p => now[p] !== shared.files[p]);
      if (diff.length) warn(`세 저장소 공통 파일이 목록(shared.json)과 달라요: ${diff.map(x => '`' + x + '`').join(', ')} — 한 저장소에서만 고쳤다면 나머지 두 저장소도 같이 고치고, \`node .github/pr-check/check.mjs --update-shared\`로 지문을 새로 적은 shared.json을 세 저장소에 똑같이 넣어 주세요.`);
      else ok(`세 저장소 공통 파일 ${Object.keys(now).length}개가 목록(shared.json)과 같음`);
    }
    // ② 다른 공개 저장소와 비교
    let self = process.env.GITHUB_REPOSITORY || '';
    if (!self) { try { self = (execSync('git config --get remote.origin.url').toString().match(/([\w.-]+\/[\w.-]+?)(?:\.git)?\s*$/) || [])[1] || ''; } catch {} }
    const others = (shared.publicRepos || []).filter(r => !self.endsWith(r.split('/')[1]));
    for (const repo of others) {
      try {
        const res = await fetch(`https://raw.githubusercontent.com/${repo}/main/.github/pr-check/shared.json`, { signal: AbortSignal.timeout(15000) });
        if (res.status === 404) { info(`${repo} main에는 아직 shared.json이 없어요(그 저장소 PR이 병합되면 비교돼요)`); continue; }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const theirs = (await res.json()).files || {};
        const keys = [...new Set([...Object.keys(shared.files || {}), ...Object.keys(theirs)])];
        const d = keys.filter(k => (shared.files || {})[k] !== theirs[k]);
        if (d.length) warn(`(알림·병합은 막지 않음) ${repo} main과 공통 파일 지문이 달라요: ${d.map(x => '`' + x + '`').join(', ')} — 같이 고친 PR이 그 저장소에도 있으면 병합되면 맞춰져요. 없으면 그쪽도 같이 고쳐야 해요.`);
        else ok(`${repo} main과 공통 파일 지문 일치`);
      } catch (e) {
        info(`${repo}의 shared.json을 읽지 못해 비교를 건너뜀(${String(e.message || e).slice(0, 80)})`);
      }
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
