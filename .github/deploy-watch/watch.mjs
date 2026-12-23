// 반영 확인 알림 (2026-11-30 도입, 2026-12-01 세 앱 공통으로 확장 + 배포기 깨우기)
// main에 병합(push)될 때마다 실행되어, 배포기·호스팅과는 별개로 "실제로 반영됐는지"를 직접 확인하고 텔레그램으로 결과를 보낸다.
//   - 앱(화면): 그 커밋의 호스팅 검사(config.appCheckName — Cloudflare "Workers Builds" 또는 GitHub Pages "deploy") 결과를 기다린다.
//   - 서버(gas/Code.gs가 바뀐 경우):
//       config.serverCheck === 'serverVersion' : 앱 웹앱 ?action=serverVersion 응답이 저장소 SERVER_CODE_VERSION_과 같아질 때까지(머니트레일)
//       config.serverCheck === 'deployer'      : 배포기 ?action=status의 그 저장소 deployedSha가 이번 gas/Code.gs 파일 sha와 같아질 때까지
//     config.deployerUrl이 있으면 1분 뒤 배포기를 직접 깨우고(?action=kick), 7분 뒤에도 안 바뀌면 한 번 더 깨운다.
//     → 구글 정기 실행(5분 트리거)이 조용히 멈춰도 반영되고, 멈춰 있었으면 알림에 적는다.
// 배경: 2026-11-21·11-29 배포기 정기 실행이 조용히 멈춰 서버 코드가 반영되지 않았고, 배포기 안의 하트비트 감시도 함께 멈춰 알림이 없었음.
// 2026-12-23: 실패 알림에 "원인 · 누를 것" 한 줄. 12/23 배포기 웹앱이 JSON이 아닌 화면을 돌려줬는데 "응답 없음"만 남아
//   원인을 알 수 없었음 → 그 화면의 HTTP 상태·주소·제목·글을 읽어 원인을 가르고 실행 기록에 남긴다(explainBad).
// 필요한 저장소 Secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (없으면 이 작업이 실패로 표시되어 GitHub가 메일로 알림)
// 이 파일은 moneytrail·body-recomp-app·meeting-budget 세 저장소에 똑같이 들어 있다. 다른 점은 config.json에만 둔다.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const env = process.env;
const CFG = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
const REPO = env.GITHUB_REPOSITORY;
const AFTER = env.AFTER_SHA;
let BEFORE = env.BEFORE_SHA || '';
const WAIT_SERVER_MIN = Number(env.WAIT_SERVER_MIN || 20);
const WAIT_APP_MIN = Number(env.WAIT_APP_MIN || 15);
const KICK_AT_MIN = [1, 7].map(x => x * Number(env.KICK_SCALE || 1));
const SERVER_PATH = CFG.serverPath || 'gas/Code.gs';
const POLL_MS = Number(env.POLL_SEC || 30) * 1e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sh = cmd => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const kst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');

function fileAt(ref, path) { try { return sh(`git show ${ref}:${path}`); } catch { return ''; } }
function blobSha(ref, path) { try { return sh(`git rev-parse ${ref}:${path}`); } catch { return null; } }
function serverVersionIn(src) { const m = src.match(/var SERVER_CODE_VERSION_ = '([^']*)'/); return m ? m[1] : null; }
async function getJson(url) { const res = await fetch(url, { redirect: 'follow' }); const t = await res.text(); try { return JSON.parse(t); } catch { return null; } }

async function gh(path) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return res.json();
}

async function waitApp() { // 호스팅 검사 결과 기다리기
  const re = new RegExp(CFG.appCheckName || 'Workers Builds', 'i');
  const end = Date.now() + WAIT_APP_MIN * 60e3;
  while (Date.now() < end) {
    try {
      const j = await gh(`commits/${AFTER}/check-runs?per_page=50`);
      const run = (j.check_runs || []).find(r => re.test(r.name) && r.name !== 'watch');
      if (run && run.status === 'completed') return { ok: run.conclusion === 'success', text: run.conclusion === 'success' ? '앱 화면 반영 완료' : `앱 화면 반영 실패(${run.name}: ${run.conclusion})` };
    } catch (e) { console.log('앱 확인 재시도:', e.message); }
    await sleep(POLL_MS);
  }
  return { ok: false, text: `앱 화면 반영 결과를 ${WAIT_APP_MIN}분 안에 못 받음(호스팅 빌드 확인 필요)` };
}

// 서버 현재 상태 읽기 → { matched, label }
async function readServer(expected) {
  if (CFG.serverCheck === 'serverVersion') {
    const src = readFileSync(CFG.gasUrlFile || 'worker.js', 'utf8');
    const m = src.match(/const GAS_URL = '([^']+)'/);
    if (!m) return { matched: false, label: '서버 주소를 못 찾음' };
    const j = await getJson(m[1] + (m[1].includes('?') ? '&' : '?') + 'action=serverVersion'); // 옛 서버는 이 요청을 모름 — 내용은 기록하지 않음
    const v = j && j.version || null;
    return { matched: v === expected, label: v ? `서버 버전 ${v}` : '버전 표시 없음' };
  }
  if (!CFG.deployerUrl) return { matched: false, label: '배포기 주소가 설정되지 않음' };
  const j = await getJson(CFG.deployerUrl + '?action=status');
  const row = j && j.status && (j.status.apps || []).find(a => a.repo === REPO);
  if (!row) return { matched: false, label: '배포기 응답 없음' };
  return { matched: row.deployedSha === expected, label: `배포기 기록 ${String(row.deployedSha || '없음').slice(0, 7)}${row.liveVersion ? ` · 웹앱 버전 ${row.liveVersion}` : ''}` };
}

// 배포기 웹앱 호출: 정상이면 { json }, 아니면 { why: { cause, todo } } (읽은 화면은 실행 기록에 남김)
const OPEN = '집 PC에서 script.google.com → Claude 배포기 → ';
const RUN_AND_CAPTURE = OPEN + 'deployAll ▶ 실행 → 아래 실행 로그를 캡처해 Claude에게';
function explainBad(status, finalUrl, body) {
  const title = ((body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  const text = body.replace(/<(script|style|title)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
    .replace(/&quot;|&#34;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  console.log(`배포기가 JSON이 아닌 응답: HTTP ${status} · ${finalUrl.split('?')[0]} · 제목 "${title}" · ${text.slice(0, 600)}`);
  const all = `${title} ${text}`;
  if (/\/\/accounts\.google\.com\//.test(finalUrl) || /^(Sign in|로그인)/i.test(title))
    return { cause: '배포기 웹앱이 로그인 화면을 돌려줌(접근 권한이 바뀐 것 같음)', todo: OPEN + '배포 → 배포 관리 → 연필 → 액세스 권한 "모든 사용자" → 배포' };
  if (/authorization is (required|needed)|승인이 필요|권한이 필요합니다/i.test(all))
    return { cause: '배포기의 구글 권한 승인이 풀림', todo: OPEN + 'deployAll ▶ 실행 → 권한 허용' };
  if (/too many times|too much computer time|too many simultaneous|quota|너무 (자주|많이)/i.test(all))
    return { cause: '구글 하루 사용 한도 초과', todo: '없음(24시간 안에 저절로 풀림). 급하면 Claude에게 이 메시지 전달' };
  // 2026-12-23 실제 화면: Drive "Access Denied · You need access". 액세스 권한은 "모든 사용자" 그대로였고, 12/24 deployAll 실행 → 권한 허용으로 풀림
  if (status === 403 && /you need access|access denied|액세스 권한이 필요|액세스가 거부/i.test(all))
    return { cause: '구글이 배포기 웹앱 접속을 "권한 없음"으로 막음(403, 배포기 권한이 풀렸을 가능성)', todo: OPEN + 'deployAll ▶ 실행 → 권한 창이 뜨면 허용. 그래도 계속되면 실행 로그를 캡처해 Claude에게' };
  if (/script function not found|함수를 찾을 수 없/i.test(all))
    return { cause: '배포된 배포기 웹앱이 옛 버전(doGet 없음)', todo: OPEN + '배포 → 배포 관리 → 연필 → 버전 "새 버전" → 배포' };
  if (/(Syntax|Reference|Type|Range)Error|구문 오류/i.test(all))
    return { cause: `배포기 코드 오류(${text.slice(0, 120)})`, todo: '이 메시지를 Claude에게 그대로 전달' };
  if (status === 404 || /unable to open the file|파일을 열 수 없/i.test(all))
    return { cause: '배포기 웹앱 주소를 열 수 없음(배포가 지워졌거나 보관됨)', todo: OPEN + '배포 → 배포 관리 화면을 캡처해 Claude에게' };
  if (status >= 500) return { cause: `구글 일시 오류(HTTP ${status})`, todo: '30분 기다리기. 계속되면 ' + RUN_AND_CAPTURE };
  return { cause: `배포기가 오류 화면을 돌려줌(HTTP ${status}, "${(title || text).slice(0, 80)}")`, todo: RUN_AND_CAPTURE };
}
async function deployer(action) {
  try {
    const res = await fetch(`${CFG.deployerUrl}?action=${action}`, { redirect: 'follow' });
    const body = await res.text();
    try { const json = JSON.parse(body); if (json && typeof json === 'object') return { json }; } catch {}
    return { why: explainBad(res.status, res.url || '', body) };
  } catch (e) {
    console.log('배포기 접속 실패:', e.message, e.cause ? e.cause.code || '' : '');
    return { why: { cause: 'GitHub에서 배포기 주소에 연결하지 못함', todo: '30분 기다리기. 계속되면 ' + RUN_AND_CAPTURE } };
  }
}
const oneLine = w => `👉 원인: ${w.cause} · 누르실 것: ${w.todo}`;
// 배포기가 응답할 때: 스스로 적어 둔 실패 원인·멈춤을 원인 한 줄로
function explainStatus(st) {
  const row = (st.apps || []).find(a => a.repo === REPO);
  if (row && row.failing) return { cause: `배포기 오류 — ${row.failing.cause}`, todo: /일시|연결하지 못|한도/.test(row.failing.cause) ? '30분 기다리기. 계속되면 이 메시지를 Claude에게' : OPEN + 'diagnoseApps ▶ 실행 → 실행 로그를 캡처해 Claude에게' };
  if (st.minutesSinceLastRun == null || st.minutesSinceLastRun > 20) return { cause: `배포기 정기 실행이 ${st.minutesSinceLastRun ?? '?'}분째 멈춤`, todo: OPEN + 'setupTrigger ▶ 실행, 이어서 deployAll ▶ 실행' };
  return { cause: '배포기는 돌고 있는데 이 서버만 안 바뀜', todo: OPEN + 'diagnoseApps ▶ 실행 → 실행 로그를 캡처해 Claude에게' };
}
async function serverWhy() {
  if (!CFG.deployerUrl) return null;
  const r = await deployer('status');
  if (r.why) return r.why;
  return r.json.status ? explainStatus(r.json.status) : { cause: `배포기 내부 오류(${String(r.json.error || '').slice(0, 150)})`, todo: RUN_AND_CAPTURE };
}

const kickNotes = [];
const note = t => { if (!kickNotes.includes(t)) kickNotes.push(t); };
async function kick() {
  if (!CFG.deployerUrl) return;
  try {
    const r = await deployer('kick');
    if (r.why) { note('배포기 깨우기 실패'); return; }
    const j = r.json;
    if (j.throttled) return;
    if (j.stalledMin != null && j.stalledMin > 20) note(`배포기 정기 실행이 ${j.stalledMin}분 멈춰 있었음 → GitHub가 배포기를 깨움${j.reinstalledTriggers ? '(트리거 다시 설치함)' : '(트리거 재설치 실패)'}`);
    if (j.errors && j.errors.length) note('배포기 오류: ' + j.errors.join(' / ').slice(0, 300));
  } catch (e) { note('배포기 깨우기 실패: ' + e.message); }
}

async function waitServer(expected, shown) {
  const start = Date.now(), end = start + WAIT_SERVER_MIN * 60e3;
  const kicks = KICK_AT_MIN.slice();
  let last = '응답 없음';
  while (Date.now() < end) {
    try { const r = await readServer(expected); last = r.label; if (r.matched) return { ok: true, text: `서버 반영 완료(${shown})` }; }
    catch (e) { last = '접속 실패'; }
    if (kicks.length && Date.now() - start >= kicks[0] * 60e3) { kicks.shift(); await kick(); }
    await sleep(POLL_MS);
  }
  return { ok: false, why: await serverWhy(), text: `서버 반영 안 됨 — ${WAIT_SERVER_MIN}분 기다렸지만 ${last} (기대 ${shown})` };
}

async function telegram(text) {
  const t = env.TELEGRAM_BOT_TOKEN, c = env.TELEGRAM_CHAT_ID;
  if (!t || !c) { console.log('⚠ TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID Secrets가 없어 텔레그램을 못 보냄'); return false; }
  for (let i = 1; i <= 3; i++) { // 2026-12-15·12-21: 연결 시간 초과로 알림이 빠진 적이 있어 3번 시도
    try {
      const res = await fetch(`https://api.telegram.org/bot${t}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: c, text }) });
      if (res.ok) return true;
      console.log('⚠ 텔레그램 전송 실패 HTTP', res.status);
    } catch (e) { console.log('⚠ 텔레그램 접속 실패:', e.message); }
    if (i < 3) await sleep(i * 5000);
  }
  return false;
}

// 정기 점검 모드(MODE=health, moneytrail의 deployer-health.yml이 2시간마다 실행): 배포기 정기 실행이 멈췄는지 보고,
// 멈췄으면 깨운 뒤 텔레그램으로 알린다. 정상이면 조용히 끝(수동 실행 때만 "정상" 알림).
async function health() {
  if (!CFG.deployerUrl) { console.log('배포기 주소 없음'); process.exit(1); }
  let r = await deployer('status');
  if (r.why) { await sleep(Number(env.RETRY_SEC || 60) * 1e3); r = await deployer('status'); } // 한 번 튄 오류는 알리지 않음
  const st = r.json && r.json.status;
  let text = null, bad = false;
  if (!st) {
    bad = true;
    const why = r.why || { cause: `배포기 내부 오류(${String(r.json && r.json.error || '').slice(0, 150)})`, todo: RUN_AND_CAPTURE };
    text = `❌ [배포기 점검] 배포기 웹앱이 응답하지 않아요.\n${oneLine(why)}`;
  } else if (st.minutesSinceLastRun == null || st.minutesSinceLastRun > 20) {
    const kr = await deployer('kick');
    const k = kr.json;
    const after = k && k.status ? k.status.minutesSinceLastRun : null;
    bad = !(k && k.ran);
    text = `${bad ? '❌' : '🔧'} [배포기 점검] 정기 실행이 ${st.minutesSinceLastRun ?? '?'}분째 멈춰 있었어요 → ` +
      (k && k.ran ? `깨워서 다시 돌렸어요${k.reinstalledTriggers ? '(트리거 다시 설치함)' : ''}. 하실 일 없음.` : '깨우기에 실패했어요.\n' + oneLine(kr.why || explainStatus(st))) +
      (k && k.errors && k.errors.length ? '\n오류: ' + k.errors.join(' / ').slice(0, 300) : '') + (after != null ? `\n(지금 마지막 실행: ${after}분 전)` : '');
  } else if (env.MANUAL === 'true') {
    text = `✅ [배포기 점검] 정상 — 마지막 정기 실행 ${st.minutesSinceLastRun}분 전 · 트리거 ${(st.triggers || []).join(', ')}`;
  }
  console.log(text || `정상(마지막 실행 ${st.minutesSinceLastRun}분 전) — 알림 생략`);
  if (text) { const sent = await telegram(text); if (!sent) bad = true; }
  if (bad) process.exit(1);
}

(async () => {
  if (env.MODE === 'health') return health();
  if (!BEFORE || /^0+$/.test(BEFORE)) BEFORE = `${AFTER}^`;
  let files = [];
  try { files = sh(`git diff --name-only ${BEFORE} ${AFTER}`).split('\n').filter(Boolean); } catch { files = []; }
  const msgLines = (env.COMMIT_MSG || '').split('\n').map(s => s.trim()).filter(Boolean);
  const pr = (msgLines[0] || '').match(/Merge pull request #(\d+)/);
  const title = pr ? `#${pr[1]} ${msgLines[1] || ''}` : (msgLines[0] || AFTER.slice(0, 7));
  const appFiles = files.filter(f => !/^(gas\/|tools\/|demo\/|\.github\/)|\.md$/.test(f));
  const serverChanged = files.includes(SERVER_PATH);

  const tasks = [];
  if (appFiles.length) tasks.push(waitApp());
  let warnNote = '';
  if (serverChanged) {
    if (CFG.serverCheck === 'serverVersion') {
      const exp = serverVersionIn(fileAt(AFTER, SERVER_PATH)), prev = serverVersionIn(fileAt(BEFORE, SERVER_PATH));
      if (!exp) tasks.push(Promise.resolve({ ok: false, text: '서버 코드에 SERVER_CODE_VERSION_이 없어 반영 확인 불가' }));
      else {
        if (exp === prev) warnNote = '\n(참고: 서버 코드가 바뀌었는데 버전 표시가 그대로라 정확한 확인이 안 될 수 있어요)';
        tasks.push(waitServer(exp, `버전 ${exp}`));
      }
    } else {
      const sha = blobSha(AFTER, SERVER_PATH);
      if (!CFG.deployerUrl) tasks.push(Promise.resolve({ ok: true, text: '서버 반영 확인은 아직 꺼져 있음(배포기 주소 설정 전 — 그동안은 배포기 자체 알림으로 확인)' }));
      else tasks.push(sha ? waitServer(sha, `코드 ${sha.slice(0, 7)}`) : Promise.resolve({ ok: false, text: '서버 코드 파일을 못 찾음' }));
    }
  }
  if (!tasks.length) { console.log('앱·서버 반영 대상 변경 없음(문서·도구만 바뀜) — 알림 생략'); return; }

  const results = await Promise.all(tasks);
  const allOk = results.every(r => r.ok);
  const why = results.find(r => r.why)?.why;
  const text = `${allOk ? '✅' : '❌'} [${CFG.app}] ${title}\n` + results.map(r => `${r.ok ? '• ' : '• ⚠ '}${r.text}`).join('\n') +
    (why ? '\n' + oneLine(why) : '') +
    (kickNotes.length ? '\n• 🔧 ' + kickNotes.join('\n• 🔧 ') : '') + warnNote +
    (allOk || why ? '' : `\n\n하실 일: Claude에게 "반영 확인 알림 실패"라고 이 메시지를 그대로 보내 주세요.`) + `\n(${kst()} KST 확인 · GitHub 반영 확인)`;
  console.log(text);
  const sent = await telegram(text);
  if (!allOk || !sent) process.exit(1); // 실패면 GitHub에도 빨간 X + 메일 알림(텔레그램이 안 될 때의 두 번째 경로)
})().catch(e => { console.error(e); process.exit(1); });
