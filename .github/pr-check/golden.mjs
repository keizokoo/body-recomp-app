/**
 * 바디리컴포지션 계산 기준값 테스트(N1, 2026-12-03). 공개 저장소라 데이터는 전부 가짜 예시(2027-01 주).
 * 기댓값은 손계산(아래 주석). 점수 공식이 바뀌어 기댓값이 달라지면, 손계산을 다시 한 뒤 이 파일의 기댓값도 같이 고친다.
 * 지키는 것: ① 서버 computeWeeklyScore_ 주간 점수 ② 홈트 운동일·단계(2026-11-30 규칙) 서버·앱 일치
 *            ④ 인바디 입력창 저장 규칙(유형·추가 항목, 2026-12-05-f — 캡처 읽기 검사는 2026-12-05-g 기능 삭제로 뺌)
 *            ⑤ 식단 '내 음식' 빠른 추가: 구성 항목 더하기·하루 합계 다시 계산·빼기(2026-12-05-e)
 *            ⑥ 워치 자동 수신(2026-12-08a·b): 받은 본문 정리·심박 구간·수면 단계·운동 칼로리(calc.py exercise_kcal과 같은 값)·비교표
 *            ⑦ 워치 데이터 활용 3종(2026-12-09c): 밤별 수면 합치기·실제 소비 칼로리·효과 분석 나누기·근력 추천 조건(앱)
 *            ⑪ 2026-12-21-b 전체 점검 수정: 추세 부호·섭취 판정·칼로리 하한·골격근 7번 평균·워치 끊김 알림·공백 알림 횟수
 *            ⑫ 2026-12-23-a 인바디 제외 안내 확인·되돌리기: 한국 시각(+09:00)과 세계표준시(Z)가 섞여도 실제 시각으로 비교
 *            ③ 같은 주에 대해 앱(flexWeekStats_)과 서버의 근력·인정 유산소 횟수 일치(반복되던 "앱·서버 점수 다름" 재발 방지)
 */
import vm from 'node:vm';
import { loadGas, withApp, same, report } from './golden-lib.mjs';

const home = (date, sets, extra = {}) => Object.assign({ date, name: '맨몸 스쿼트', part: '하체', place: 'home', calories: 0,
  exercises: [{ name: '맨몸 스쿼트', sets: Array.from({ length: sets }, () => ({ reps: 12, rir: 2 })) }] }, extra);

// ---- 가짜 예시 주(2027-01-04 월 ~ 01-10 일) ----
const W = [
  { date: '2027-01-04', name: 'PT 하체', part: '하체', volume: 5000, ptSession: 'TRUE', calories: 800 },
  { date: '2027-01-05', name: '인클라인 트레드밀', part: '유산소', durationMin: 40, calories: 900 },
  { date: '2027-01-07', name: '실내 사이클', part: '유산소', durationMin: 30, calories: 700 },
  { date: '2027-01-08', name: '걷기', part: '유산소', durationMin: 30, distanceKm: 1.5, calories: 300 }, // 시속 3km → 걷기 속도 미달(불인정)
  home('2027-01-08', 3, { calories: 150 }),
  home('2027-01-09', 3, { calories: 150 }),
];
const M = [
  ['2027-01-04', 1800, 130], ['2027-01-05', 1900, 125], ['2027-01-06', 1800, 100],
  ['2027-01-07', 1900, 140], ['2027-01-08', 1850, 120], ['2027-01-09', 1850, 90],
].map(([date, calories, protein]) => ({ date, calories, protein }));
/* 손계산(기준: 2026-11-30 규칙)
   근력: PT 1일(헬스장·PT 1회) + 홈트 3세트×2일=6세트·2일 → 0.5회 ⇒ 1.5회 → 1.5/2×30 = 22.5
   유산소: 인클라인 40분 ✓, 사이클 30분 ✓, 걷기 30분·1.5km(3km/h<4.0) ✗ ⇒ 70분 → 70/150×20 = 9.33 → 9.3 (2027 주라 150분 기준)
   단백질: 2026-12-21 시작 주부터 하한 140g → 140g 이상 1일(130·125·100·140·120·90 중 140) → 1/5×20 = 4  (옛 기준 120g이면 4일 16점 — ⑩에서 따로 확인)
   기록: 6일 → 6/6×10 = 10
   칼로리: 운동 합계 800+900+700+300+150+150 = 3,000 → 가산 round((3000−2300)×0.6/7) = 60 → 목표 2,110(1,960~2,260)
           평균 (1800+1900+1800+1900+1850+1850)/6 = 1,850 → 부족 110 → 20×(1−110/300) = 12.67 → 12.7
   합계 22.5+9.3+4+10+12.7 = 58.5 */
const EXPECT_WEEK = { score: 58.5, parts: { strength: 22.5, cardio: 9.3, protein: 4, record: 10, calories: 12.7 }, strengthDays: 1.5, cardioDays: 2, avgKcal: 1850, kcalTarget: 2110 };

// 홈트 단계(하루 유효 세트 수 목록 → 근력 인정 회수). 2026-11-30 결정 기록의 검증 사례 그대로.
const HOME_CASES = [
  [[11, 1], 0], [[3, 3], 0.5], [[6], 0], [[6, 6], 1], [[2, 4], 0], [[3, 3, 6], 1],
];

const results = [];
const add = (name, expected, actual, tol = 0) => results.push({ name, ok: same(expected, actual, tol), expected, actual });

// ① 서버
const gas = loadGas('gas/Code.gs');
const r = gas.computeWeeklyScore_('2027-01-04', W, M, '2027-01-20');
add('서버 주간 점수 합계(가짜 예시 주)', EXPECT_WEEK.score, r && r.score);
for (const k of Object.keys(EXPECT_WEEK.parts)) add(`서버 주간 점수 · ${k}`, EXPECT_WEEK.parts[k], r && r.parts[k]);
add('서버 근력 인정 회수', EXPECT_WEEK.strengthDays, r && r.counts.strengthDays);
add('서버 인정 유산소 일수', EXPECT_WEEK.cardioDays, r && r.counts.cardioDays);
add('서버 칼로리 평균·목표', [EXPECT_WEEK.avgKcal, EXPECT_WEEK.kcalTarget], r && [r.counts.avgKcal, r.counts.kcalTarget]);
const days = ['2027-01-11', '2027-01-12', '2027-01-13'];
const homeWorkouts = c => c[0].map((n, i) => home(days[i], n));
for (const c of HOME_CASES) {
  const byDate = {}; homeWorkouts(c).forEach(w => { byDate[w.date] = gas.wsHomeValidSetsForEntry_(w); });
  add(`서버 홈트 단계 [${c[0].join('+')}세트]`, c[1], gas.wsHomeWeek_(byDate, {}).tier);
}

// ⑲ 2026-12-30 유산소 150분 기준(12/28 시작 주부터). 손계산: 점수 = min(합,150)/150×20
//   40분×4=160 → 20 · 30분×3=90 → 12 · 75분×2=150 → 20 · 38.07분 → 5.076=5.1 · 시간 빈 3km → 30분 → 4
//   같은 날 40+35=75분 → 10 · 29분(미인정)은 0 · 2026-12-21 주의 40분×2는 옛 기준 2/3×20=13.3
const cardioRow = (date, durationMin, distanceKm = 0) => ({ date, name: '사이클', part: '유산소', calories: 0, durationMin, distanceKm });
const CARDIO_CASES = [
  ['40분×4', '2026-12-28', [cardioRow('2026-12-28', 40), cardioRow('2026-12-29', 40), cardioRow('2026-12-30', 40), cardioRow('2026-12-31', 40)], 20, 160],
  ['30분×3', '2026-12-28', [cardioRow('2026-12-28', 30), cardioRow('2026-12-29', 30), cardioRow('2026-12-30', 30)], 12, 90],
  ['75분×2', '2026-12-28', [cardioRow('2026-12-28', 75), cardioRow('2026-12-29', 75)], 20, 150],
  ['38.07분 1건', '2026-12-28', [cardioRow('2026-12-30', 38.07)], 5.1, 38.1],
  ['시간 빈 3km', '2026-12-28', [cardioRow('2026-12-28', '', 3)], 4, 30],
  ['같은 날 둘 + 미인정', '2026-12-28', [cardioRow('2026-12-28', 40), cardioRow('2026-12-28', 35), cardioRow('2026-12-29', 29)], 10, 75],
  ['옛 주 40분×2', '2026-12-21', [cardioRow('2026-12-21', 40), cardioRow('2026-12-22', 40)], 13.3, null],
];
for (const [name, ws, list, pts, min] of CARDIO_CASES) {
  const x = gas.computeWeeklyScore_(ws, list, [{ date: ws, calories: 2000, protein: 150 }], '2027-01-20');
  add(`유산소 점수 ${name}`, [pts, min], x && [x.parts.cardio, x.counts.cardioMin]);
}
const appMin = await withApp('index.html', page => page.evaluate(cases => cases.map(([, ws, list]) => {
  state.workouts = list; const f = flexWeekStats_(list, getWeekDates(ws));
  return f.byMin ? Math.round(f.cardioMin * 10) / 10 : null;
}), CARDIO_CASES));
CARDIO_CASES.forEach((c, i) => add(`앱 유산소 분 합 = 서버 (${c[0]})`, c[4], appMin[i]));

// ② 앱(같은 데이터)
const app = await withApp('index.html', page => page.evaluate(({ W, cases, days }) => {
  const mk = (date, n) => ({ date, name: '맨몸 스쿼트', part: '하체', place: 'home', calories: 0, exercises: [{ name: '맨몸 스쿼트', sets: Array.from({ length: n }, () => ({ reps: 12, rir: 2 })) }] });
  const dates = getWeekDates('2027-01-04');
  state.workouts = W;
  const f = flexWeekStats_(W, dates);
  const tiers = cases.map(c => { const ws = c[0].map((n, i) => mk(days[i], n)); return homeWeekInfo_(ws, days, new Set()).tier; });
  return { strength: f.strength, cardioQ: f.cardioQ, tiers };
}, { W, cases: HOME_CASES, days }));
add('앱 근력 인정 회수 = 서버', r && r.counts.strengthDays, app.strength);
add('앱 인정 유산소 일수 = 서버', r && r.counts.cardioDays, app.cardioQ);
HOME_CASES.forEach((c, i) => add(`앱 홈트 단계 [${c[0].join('+')}세트]`, c[1], app.tiers[i]));

// ③ 동기화 병합(2026-12-04, 앱3종 2차점검 B-1·B-2) — 앱에서 고친 값이 시트 옛 값으로 되돌아가지 않는지. 가짜 예시 값.
/* 기대(규칙):
   a) 직전 동기화 시작(01-10 09:00) 뒤에 고친 걸음수 9000, 시트는 시각 없이 5000 → 이 기기 9000(아직 못 올린 수정)
   b) 직전 동기화 전(01-09)에 고친 9000, 시트는 시각 없는 5000 → 시트 5000(예전 규칙 그대로: 시트에서 직접 고친 값 존중)
   c) 양쪽 시각 있음, 시트(채팅 업로드 01-12)가 더 최신 → 시트 1700
   d) 양쪽 시각 있음, 이 기기가 더 최신 → 이 기기 2100
   e) 기준 시각을 모르면(첫 동기화) 시각 없는 시트 값 → 시트 5000
   f) 날짜는 오래됐지만 방금 고친 기록은 보내기 대상, 오래 전에 고친 오래된 기록은 아님 → [true, false] */
const merge = await withApp('index.html', page => page.evaluate(() => {
  const P = '2027-01-10T09:00:00.000Z';
  const run = (since, local, server) => { syncPendingSince_ = since; return mergeByDate_([local], [server], {})[0]; };
  const a = run(P, { date: '2027-01-05', steps: 9000, updatedAt: '2027-01-10T10:00:00.000Z' }, { date: '2027-01-05', steps: 5000 }).steps;
  const b = run(P, { date: '2027-01-05', steps: 9000, updatedAt: '2027-01-09T10:00:00.000Z' }, { date: '2027-01-05', steps: 5000 }).steps;
  const c = run(P, { date: '2027-01-05', calories: 2100, updatedAt: '2027-01-10T10:00:00.000Z' }, { date: '2027-01-05', calories: 1700, updatedAt: '2027-01-12T00:00:00.000Z' }).calories;
  const d = run(P, { date: '2027-01-05', calories: 2100, updatedAt: '2027-01-12T10:00:00.000Z' }, { date: '2027-01-05', calories: 1700, updatedAt: '2027-01-12T00:00:00.000Z' }).calories;
  const e = run('', { date: '2027-01-05', steps: 9000, updatedAt: '2027-01-10T10:00:00.000Z' }, { date: '2027-01-05', steps: 5000 }).steps;
  const old = { date: '2020-01-01', steps: 1 };
  const f = [ recentWindow_([Object.assign({}, old, { updatedAt: new Date().toISOString() })], 'steps').length === 1,
              recentWindow_([Object.assign({}, old, { updatedAt: '2020-01-02T00:00:00.000Z' })], 'steps').length === 1 ];
  return { a, b, c, d, e, f };
}));
add('병합 a) 동기화 뒤 고친 걸음수 유지', 9000, merge.a);
add('병합 b) 동기화 전 고친 값은 시트 값', 5000, merge.b);
add('병합 c) 시트가 더 최신이면 시트', 1700, merge.c);
add('병합 d) 이 기기가 더 최신이면 이 기기', 2100, merge.d);
add('병합 e) 기준 시각 모르면 예전 규칙(시트)', 5000, merge.e);
add('보내기 f) 최근에 고친 오래된 기록만 포함', [true, false], merge.f);
// 서버: 채팅 업로드 기록에 수정 시각 채우기(이미 있으면 그대로)
const stampData = { steps: [{ date: '2027-01-05', steps: 5000 }], meals: [{ date: '2027-01-05', calories: 1700, updatedAt: '2027-01-01T00:00:00.000Z' }] };
const stamped = gas.stampIncomingUpdatedAt_(stampData, '2027-01-12T00:00:00.000Z');
add('서버 채팅 업로드 수정 시각 채움(빈 것만)', [1, '2027-01-12T00:00:00.000Z', '2027-01-01T00:00:00.000Z'], [stamped, stampData.steps[0].updatedAt, stampData.meals[0].updatedAt]);
// 서버: 채팅 업로드 필수 칸 확인(2026-12-05c) — 틀린 파일은 시트에 반영하기 전에 멈추고 이유를 알림
add('서버 인박스 필수 칸 확인', [0, 0, 3, 1, 1],
  [gas.validateInboxData_({ meals: [{ date: '2027-01-05', calories: 1700 }], steps: [{ date: '2027-01-05', steps: 5000 }] }).length,
   gas.validateInboxData_({ aiAnalysis: '분석 글만' }).length,
   gas.validateInboxData_({ inbody: [{ date: '2027-01-05' }], workouts: [{ date: '01/05', name: '' }] }).length,
   gas.validateInboxData_({ foo: 1 }).length, gas.validateInboxData_([]).length]);

// ④ 인바디 입력창 저장 규칙(2026-12-05-f) — 입력창 값이 기존 유형을 이김 / 입력창에 없던 키는 기존 값 유지 / 빈 칸은 null.
//    (캡처 읽기 검사는 2026-12-05-g 기능 삭제로 뺌 — 인바디는 Claude 채팅으로 기록)
const ibSave = await withApp('index.html', page => page.evaluate(() => {
  const old = { date: '2027-01-08', bodyType: 'C', bmi: 26.1, balance: { upper: '균형' } };
  return [ibFormExtrasToRec_({ bodyType: 'I', bmi: '' }, {}, old), ibFormExtrasToRec_({}, {}, old)].map(x => [x.bodyType, x.bmi, x.balance && x.balance.upper]);
}));
add('인바디 저장: 유형 바꾸기·빈 칸 null·없는 키는 유지', [['I', null, '균형'], ['C', 26.1, '균형']], ibSave);

// ⑥ 워치 자동 수신(2026-12-08a) — 가짜 예시 본문. 손계산:
//  걸음: 서울 자정 시작 하루 합계 8000만 저장, 오후 1시 시작(첫 전송의 잘린 날) 1건은 건너뜀
//  걷기 08:00~08:10, 1분 심박 100·104 | 105·110·121 | 122·130·139 | 140 | 160 → 105미만 2·체중조절 3·유산소 3·무산소 1·최대 1
//  수면 06:30에 끝, 7.5시간: 얕은 200·깊은 100·렘 100·깸 50분 → 잔 시간 400분, 시작 전날 23:00, 수면 중 03:00 최저 52
//  칼로리(calc.py exercise_kcal로 같은 입력을 돌린 값): 걷기 70kg×MET3.8×1h=266 vs 이력 5.0×60=300 → 266 / 근력 70×6.0×0.75h=315 / 근거 없음 null / 이력 3.1×90=279 < MET 399 → 279
//  비교표: 걸음 7600 vs 8000 → +400·+5.3%, 운동 걷기 짝(시간 −2분·거리 −0.05km·심박 +2), PT 하체 '기존만', 근력 운동 '하루 뒤' 'HC만', 경과 2일 → 0.3주
const hcHr = [100, 104, 105, 110, 121, 122, 130, 139, 140, 160].map((b, i) => ({ time: `2027-01-05T08:0${i}:00+09:00`, avg: b, min: b - 2, max: b + 2, bpm: b }))
  .concat([{ time: '2027-01-05T03:00:00+09:00', avg: 55, min: 52, max: 58, bpm: 55 }]);
const hcBody = {
  steps: [{ count: 8000, start_time: '2027-01-05T00:00:00+09:00', end_time: '2027-01-06T00:00:00+09:00', metadata: { data_origin: 'fake.app' } },
          { count: 500, start_time: '2027-01-04T13:00:00+09:00', end_time: '2027-01-05T00:00:00+09:00' }],
  exercise: [{ type: '79', start_time: '2027-01-05T08:00:00+09:00', end_time: '2027-01-05T08:10:00+09:00', duration_seconds: 600, distance_meters: 850,
               avg_heart_rate_bpm: 110, max_heart_rate_bpm: 125, metadata: { id: 'ex1', data_origin: 'fake.app' } }],
  heart_rate: hcHr,
  sleep: [{ session_end_time: '2027-01-05T06:30:00+09:00', duration_seconds: 27000, metadata: { id: 'sl1' },
            stages: [['4', 12000], ['5', 6000], ['6', 6000], ['1', 3000]].map(([stage, duration_seconds]) => ({ stage, duration_seconds })) }],
  deleted: [{ type: 'exercise', id: 'old1' }],
};
const hp = gas.hcParse_(hcBody, '2027-01-05T09:00:00+09:00');
add('워치: 하루 걸음만 저장·잘린 날 건너뜀', [[['2027-01-05', 8000, 'fake.app']], 1], [hp.steps.map(r => [r.date, r.steps, r.source]), hp.skippedSteps]);
const hw = hp.workouts[0];
add('워치: 운동 행', ['2027-01-05', '걷기', 'cardio', 10, 0.85, 110, 'ex1', '2027-01-05T08:00:00+09:00'], [hw.date, hw.name, hw.kind, hw.durationMin, hw.distanceKm, hw.avgHR, hw.hcId, hw.start]);
const hz = gas.hcZones_(hp.hr, Date.parse(hw.start), Date.parse(hw.end));
add('워치: 심박 구간(분)', [2, 3, 3, 1, 1, 0], ['105미만', '체중조절', '유산소', '무산소', '최대', '심박없음'].map(k => hz[k]));
const hs = hp.sleep[0];
add('워치: 수면 단계·최저심박', ['2027-01-05', 400, 200, 100, 100, 50, '2027-01-04T23:00:00+09:00', 52],
  [hs.date, hs.sleepMin, hs.lightMin, hs.deepMin, hs.remMin, hs.awakeMin, hs.start, gas.hcMinHr_(hp.hr, Date.parse(hs.start), Date.parse(hs.end))]);
add('워치: 지운 기록 목록', [{ type: 'exercise', id: 'old1' }], hp.deleted);
add('워치: 운동 칼로리 = calc.py', [266, 315, null, 279], [
  gas.hcKcal_({ weightKg: 70, minutes: 60, met: gas.hcWalkMet_(5), histPerMin: [4.0, 5.0] }).kcal,
  gas.hcKcal_({ weightKg: 70, minutes: 45, met: [3.5, 6.0] }).kcal,
  gas.hcKcal_({ weightKg: 70, minutes: 30, met: null }).kcal,
  gas.hcKcal_({ weightKg: 70, minutes: 90, met: gas.hcWalkMet_(null), histPerMin: [2.5, 3.1] }).kcal]);
add('워치: 걷기 MET(속도 모름·시속 5km·6.5km)', [[2.8, 3.8], [3.8, 3.8], null], [gas.hcWalkMet_(null), gas.hcWalkMet_(5), gas.hcWalkMet_(6.5)]);
const hcmp = gas.hcCompare_({ '2027-01-05': 7600 }, { '2027-01-05': 8000 },
  [{ date: '2027-01-05', name: '걷기', kind: 'cardio', durationMin: 12, distanceKm: 0.9, avgHR: 108 }, { date: '2027-01-05', name: 'PT 하체', kind: 'strength', durationMin: 50 }],
  [{ date: '2027-01-05', name: '걷기', kind: 'cardio', durationMin: 10, distanceKm: 0.85, avgHR: 110 }, { date: '2027-01-06', name: '근력 운동', kind: 'strength', durationMin: 40 }],
  '2027-01-05', '2027-01-06', '2027-01-07');
add('워치 비교표: 걸음', [['2027-01-05', 7600, 8000, 400, 5.3], ['2027-01-06', '기존 미기록', 'HC 미수신', '', '']], hcmp.steps);
add('워치 비교표: 운동 짝', [['2027-01-05', '걷기', '걷기', -2, -0.05, 2, ''], ['2027-01-05', 'PT 하체', '', '', '', '', '기존만'], ['2027-01-06', '', '근력 운동', '', '', '', 'HC만']], hcmp.workouts);
add('워치 비교표: 요약', [0.3, 1, 5.3, 5.3, 1, 1, 1, -2, -0.05, 2], hcmp.summary.slice(1).map(r => r[1]));
// 2026-12-08b 첫 수신 검토: 보낸 시각 01-07 21:55 → 48시간 창 시작 01-05 21:55. 01-05 '자정 시작' 줄은 창 앞이라 잘린 날 → 건너뜀, 01-06·01-07은 저장
//  운동 번호 0 = 삼성 '기구 운동' → 근력 / 다시 계산: 받은 시각이 01-07 21:55 이후인 줄만 지움
const hcCut = gas.hcParse_({ timestamp: '2027-01-07T21:55:01+09:00', steps: [
  { count: 3000, start_time: '2027-01-05T00:00:00+09:00', end_time: '2027-01-06T00:00:00+09:00' },
  { count: 12000, start_time: '2027-01-06T00:00:00+09:00', end_time: '2027-01-07T00:00:00+09:00' },
  { count: 9000, start_time: '2027-01-07T00:00:00+09:00', end_time: '2027-01-07T21:54:59+09:00' }],
  exercise: [{ type: '0', start_time: '2027-01-06T11:00:00+09:00', end_time: '2027-01-06T12:00:00+09:00', duration_seconds: 3600, metadata: { id: 'ex0' } }] }, '2027-01-07T21:55:03+09:00');
add('워치: 48시간 창 앞 잘린 첫날 건너뜀·번호 0은 근력', [[['2027-01-06', 12000], ['2027-01-07', 9000]], 1, '기구 운동', 'strength'],
  [hcCut.steps.map(r => [r.date, r.steps]), hcCut.skippedSteps, hcCut.workouts[0].name, hcCut.workouts[0].kind]);
add('워치: 다시 계산 때 남길 걸음 줄(받은 시각 없는 줄은 남김)', ['2027-01-04', '2027-01-06'], gas.hcStepsKeep_([{ date: '2027-01-04', receivedAt: '2027-01-06T08:00:00+09:00' },
  { date: '2027-01-05', receivedAt: '2027-01-07T21:55:03+09:00' }, { date: '2027-01-06', receivedAt: '' }], Date.parse('2027-01-07T21:55:02+09:00')).map(r => r.date));
// 2026-12-08c: 운동 기록에 심박이 없으면 1분 심박으로 — 위 걷기 08:00~08:10의 분 평균 100…160 합 1231 → 평균 123, 분 최고(평균+2) 최대 162, 10분
add('워치: 운동 평균·최고 심박(1분 심박으로)', [123, 162, 10], (h => [h.avg, h.max, h.minutes])(gas.hcHrStats_(hp.hr, Date.parse(hw.start), Date.parse(hw.end))));
add('워치: 심박 없는 시간은 null', null, gas.hcHrStats_(hp.hr, Date.parse('2027-01-05T12:00:00+09:00'), Date.parse('2027-01-05T12:10:00+09:00')));
// 2026-12-08d: 정리하지 않는 종류는 HC_Other에 저장 — 기초대사 77.8 W × 86400 ÷ 4184 = 1606.58 kcal/일(6,721,920 ÷ 4184 = 1606.577), 거리 4877 m → 4.88 km,
//  고유번호 없는 거리는 창 앞이어도 저장(2026-12-08e — 같은 날은 큰 값 유지), 모르는 종류는 이름=종류·첫 숫자 칸
const hcOt = gas.hcParseOther_({ steps: [], basal_metabolic_rate: [{ watts: 77.8, time: '2027-01-06T08:00:00+09:00', metadata: { id: 'b1' } }],
  distance: [{ meters: 4877, start_time: '2027-01-06T00:00:00+09:00', end_time: '2027-01-07T00:00:00+09:00' }, { meters: 900, start_time: '2027-01-05T00:00:00+09:00', end_time: '2027-01-06T00:00:00+09:00' }],
  new_kind: [{ level: 3, time: '2027-01-06T09:00:00+09:00' }] }, '2027-01-07T22:00:00+09:00', Date.parse('2027-01-05T21:55:00+09:00'));
add('워치: 그 밖의 종류 저장(HC_Other)', [['기초대사', 1606.58, 'kcal/일', 'b1'], ['거리', 4.88, 'km', 'distance|2027-01-06T00:00:00+09:00'], ['거리', 0.9, 'km', 'distance|2027-01-05T00:00:00+09:00'], ['new_kind', 3, 'level', 'new_kind|2027-01-06T09:00:00+09:00']],
  hcOt.map(r => [r.name, r.value, r.unit, r.hcId]));
add('워치: 날짜 합계는 큰 값 유지·고유번호 있는 줄은 새 값', [{ value: 4.88, detail: 'full', end: 'e1' }, {}],
  [gas.hcKeep_({ value: 4.88, detail: 'full', end: 'e1' }, { hcId: 'distance|2027-01-06T00:00:00+09:00', value: 0.4, detail: 'part', end: 'e0' }),
   gas.hcKeep_({ value: 70.5 }, { hcId: 'w1', value: 70.1 })]);
// 2026-12-08f/g 걸음 먼저 전환: HC 걸음 → Steps 레코드. km은 안 보냄(시트 값 유지) — 단 시트 km(1.2)이 그날 HC 거리(1.2)와 같으면 잘못 적힌 것이라 null,
//  시트 km(8.05)이 HC 거리와 다르면(정희님이 넣은 하루 거리) 그대로, 걸음 빈칸 날은 안 만듦
add('워치 걸음 → Steps 레코드', [{ date: '2027-01-06', steps: 12000, updatedAt: 'T', km: null }, { date: '2027-01-07', steps: 9001, updatedAt: 'T' }],
  gas.hcStepsRecords_([{ date: '2027-01-06', steps: '12000' }, { date: '2027-01-07', steps: 9000.6 }, { date: '2027-01-08', steps: '' }],
    [{ date: '2027-01-06', value: 1.2 }, { date: '2027-01-07', value: '3.456' }], [{ date: '2027-01-06', km: 1.2 }, { date: '2027-01-07', km: 8.05 }], 'T'));
// 2026-12-09 걸음 = 삼성 헬스 하루 기록: 해상도 '전체'(원시 기록). 보낸 시각 01-07 21:55 → 창 시작 01-05 21:55.
//  01-06: 삼성 헬스 하루 기록 5000(자정~23:59:59.999, 창 앞에서 시작해도 하루 전체 값이라 저장) + 폰 1분 기록 30·0분 기록 30(건너뜀) + '일일' 합계 8000(순위 낮음) → 5000
//  01-07: 다른 앱 하루 기록 700 → 700 / 건너뜀 = 1분 1 + 0분 1 = 2 (일일 합계 8000은 저장 후보였다가 순위에서 밀린 것이라 건너뜀 수에 안 듦)
//  이미 삼성 헬스 값이 있는 날에 '일일' 합계가 오면 기존 값 유지, 같은 순위면 새 값
const hcSh = gas.hcParse_({ timestamp: '2027-01-07T21:55:01+09:00', steps: [
  { count: 8000, start_time: '2027-01-06T00:00:00+09:00', end_time: '2027-01-07T00:00:00+09:00' },
  { count: 30, start_time: '2027-01-06T08:38:35+09:00', end_time: '2027-01-06T08:39:35+09:00', metadata: { data_origin: 'fake.phone' } },
  { count: 30, start_time: '2027-01-06T08:38:35+09:00', end_time: '2027-01-06T08:38:51+09:00', metadata: { data_origin: 'fake.phone' } },
  { count: 5000, start_time: '2027-01-06T00:00:00+09:00', end_time: '2027-01-06T23:59:59.999+09:00', metadata: { data_origin: 'com.sec.android.app.shealth' } },
  { count: 700, start_time: '2027-01-07T00:00:00+09:00', end_time: '2027-01-07T23:59:59.999+09:00', metadata: { data_origin: 'fake.app' } }] }, '2027-01-07T21:55:03+09:00');
add('워치 걸음: 삼성 헬스 하루 기록 우선·1분 기록 건너뜀', [[['2027-01-06', 5000, 'com.sec.android.app.shealth'], ['2027-01-07', 700, 'fake.app']], 2],
  [hcSh.steps.map(r => [r.date, r.steps, r.source]), hcSh.skippedSteps]);
add('워치 걸음: 삼성 헬스 값 있는 날은 일일 합계로 안 덮음', [{ steps: 5000, source: 'com.sec.android.app.shealth' }, {}],
  [gas.hcKeep_({ steps: 5000, source: 'com.sec.android.app.shealth' }, { date: '2027-01-06', steps: 8000, source: 'healthconnect' }),
   gas.hcKeep_({ steps: 5000, source: 'com.sec.android.app.shealth' }, { date: '2027-01-06', steps: 5200, source: 'com.sec.android.app.shealth' })]);

// ⑤ 식단 '내 음식' 빠른 추가(2026-12-05-e) — 가짜 예시. 손계산:
//  빈 날: 달걀 1(150/12/1) + 쉐이크 ½(350/28/29 → 175/14/14.5) + 즐겨찾기 바나나(100/1/25) = 425kcal·27g·40.5g, 구성 3줄
//  합계만 있던 날(800/50/90): '이전 입력 합계' 800 + 닭가슴살 ×2(300/26/8) = 1100·76·98, 구성 2줄
//  합계(999)≠구성(500)인 날: 차이를 지키려고 더하기만 → 999+100 = 1099
//  빈 날에서 쉐이크 ½ 빼기 → 425−175 = 250kcal·13g, 구성 2줄
const mq = await withApp('index.html', page => page.evaluate(() => {
  window.confirm = () => true;
  state.meals = [
    { date: '2027-01-01', calories: 500, protein: 40, carbs: 30, items: [{ name: '달걀', kcal: 150, protein: 12, carbs: 1 }, { name: '쉐이크', kcal: 350, protein: 28, carbs: 29 }] },
    { date: '2027-01-02', calories: 150, protein: 13, carbs: 4, items: [{ name: '닭가슴살', kcal: 150, protein: 13, carbs: 4 }] },
    { date: '2027-01-03', calories: 800, protein: 50, carbs: 90 },
    { date: '2027-01-04', calories: 999, protein: 50, carbs: 90, items: [{ name: '라면', kcal: 500, protein: 10, carbs: 80 }] },
  ];
  state.favorites = [{ id: 'fav_t', name: '바나나', calories: 100, protein: 1, carbs: 25 }];
  const F = n => { const f = mqFoods_().find(x => x.name === n); return Object.assign({ name: n }, f.base); };
  const pick = d => { const m = state.meals.find(x => x.date === d); return [m.calories, m.protein, m.carbs, (m.items || []).length]; };
  mqAddItem_('2027-01-05', F('달걀'), 1); mqAddItem_('2027-01-05', F('쉐이크'), 0.5); quickAddFavorite('fav_t', '2027-01-05');
  const a = pick('2027-01-05');
  mqAddItem_('2027-01-03', F('닭가슴살'), 2); const b = pick('2027-01-03');
  mqAddItem_('2027-01-04', F('바나나'), 1); const c = pick('2027-01-04');
  mqRemoveItem_('2027-01-05', 1); const d = pick('2027-01-05');
  return { a, b, c, d };
}));
add('식단 빠른 추가: 빈 날 3번 더하기', [425, 27, 40.5, 3], mq.a);
add('식단 빠른 추가: 합계만 있던 날 보존', [1100, 76, 98, 2], mq.b);
add('식단 빠른 추가: 합계≠구성인 날은 더하기만', [1099, 50 + 1, 90 + 25, 2], mq.c);
add('식단 빠른 추가: 한 줄 빼기', [250, 13, 26, 2], mq.d);

// ⑦ 워치 데이터 활용 3종(Code.gs 2026-12-09c / 앱 2026-12-09-a) — 가짜 예시. 손계산:
//  밤 합치기: 1/2 밤 = A(23:00~07:00, 450분) vs 같은 시각 시작 B(23:00~03:00, 220분)+C(03:30~07:10, 240분) → 겹치지 않는 조합 최대 460, 최저 심박 = 조각 중 최소 50
//            1/3 밤 = 저녁 21:40 조각 45분(끝+6시간이 1/3이라 같은 밤) + 23:10~06:30 400분 = 445, 심박 54 / 14시 낮잠 제외 / 50분짜리 밤은 60분 미만이라 제외
const T = (d, h) => d + 'T' + h + ':00+09:00';
const sleepRows = [
  { start: T('2027-01-01', '23:00'), end: T('2027-01-02', '07:00'), sleepMin: 450, minHR: 52 },
  { start: T('2027-01-01', '23:00'), end: T('2027-01-02', '03:00'), sleepMin: 220, minHR: 50 },
  { start: T('2027-01-02', '03:30'), end: T('2027-01-02', '07:10'), sleepMin: 240, minHR: 55 },
  { start: T('2027-01-02', '21:40'), end: T('2027-01-02', '22:30'), sleepMin: 45, minHR: '' },
  { start: T('2027-01-02', '23:10'), end: T('2027-01-03', '06:30'), sleepMin: 400, minHR: 54 },
  { start: T('2027-01-03', '14:00'), end: T('2027-01-03', '15:00'), sleepMin: 60, minHR: 48 },
  { start: T('2027-01-04', '05:00'), end: T('2027-01-04', '05:50'), sleepMin: 50, minHR: 51 },
];
add('밤별 수면 합치기(겹침·저녁 조각·낮잠·짧은 밤)', [['2027-01-02', 460, 50], ['2027-01-03', 445, 54]],
  JSON.parse(JSON.stringify(gas.insSleepNights_(sleepRows).map(n => [n.d, n.min, n.hr]))));
//  실제 소비 칼로리(기준일 3/1 → 기간 2/1~2/28): 식단 2/10 질병일 제외, 2/11은 두 줄(1,200+1,000) → 27일, (26×2,000+2,200)/27 = 2,007.4
//  인바디 1/20~2/21 체중 70·체지방 14, 2/22~3/1 체지방 13.6(2/25는 제외 확정이라 체지방 20이어도 무시) → 처음 7번 평균(1/26~2/1) 체지방 14·제지방 56, 끝(2/22~3/1, 2/25 뺌) 13.6·56.4
//  쌓인 양 = (−0.4×9,400 + 0.4×1,800)/28 = −108.6/일 → 2,007.4 + 108.6 = 2,116 → 10 단위 2,120, 목표 2,050보다 +70, 창 안 인바디 29−1 = 28회
//  몸 에너지가 그대로인 경우(체지방 −0.18·제지방 +0.94: −1,692+1,692 = 0) → 흔들림 0, 2,007.4 → 2,010(범위 2,010~2,010)
const dayList = (a, b) => { const o = []; for (let t = Date.parse(a + 'T00:00:00Z'); t <= Date.parse(b + 'T00:00:00Z'); t += 86400000) o.push(new Date(t).toISOString().slice(0, 10)); return o; };
const enMeals = dayList('2027-02-01', '2027-02-28').map(d => ({ date: d, calories: d === '2027-02-11' ? 1200 : (d === '2027-02-10' ? 500 : 2000), specialDayType: d === '2027-02-10' ? 'illness' : '' }))
  .concat([{ date: '2027-02-11', calories: 1000, specialDayType: '' }]);
const enIb = (f2, w2) => dayList('2027-01-20', '2027-03-01').map(d => d === '2027-02-25' ? { date: d, weight: 70, muscle: 30, fat: 20, exclude: 'TRUE' }
  : (d >= '2027-02-22' ? { date: d, weight: w2, muscle: 30, fat: f2 } : { date: d, weight: 70, muscle: 30, fat: 14 }));
const en1 = gas.insEnergy_(enIb(13.6, 70), enMeals, [], '2027-03-01');
add('실제 소비 칼로리: 식단 일수·평균·인바디 수', [27, 2007, 28], [en1.mealDays, en1.intake, en1.ibCount]);
add('실제 소비 칼로리: 몸 변화·쌓인 양·결과·목표 차이', [-0.4, 0.4, -109, 2120, 70], [en1.dFat, en1.dLean, en1.storePerDay, en1.tdee, en1.diff]);
const en2 = gas.insEnergy_(enIb(13.82, 70.76), enMeals, [], '2027-03-01');
add('실제 소비 칼로리: 몸 에너지 그대로면 섭취와 같고 범위 0', [2010, 2010, 2010, 0], [en2.tdee, en2.lo, en2.hi, en2.half]);
const en3 = gas.insEnergy_(enIb(13.6, 70), enMeals.filter(m => m.date >= '2027-02-10'), [], '2027-03-01');
add('실제 소비 칼로리: 식단 20일 미만이면 계산 보류(2/10 질병일 빼고 18일)', [false, true], [en3.ok, /식단 기록 18일/.test(en3.reason)]);
//  효과 분석: 1/4(월)~3/14 인바디 매일, 골격근 주 평균 30.0 → 짝수 주(잠 8시간) 다음 주 +0.3, 홀수 주(6시간 40분) 다음 주 +0 / 체지방률 그대로
//  기준일 3/15 → 1/4~3/1 9주. 잠 상위 floor(9/2)=4주 = 1/4·1/18·2/1·2/15(동점은 날짜순) → 다음 주 골격근 +0.3 vs 나머지 5주 (0.3+0×4)/5 = +0.06 → 차이 0.24 ≥ 0.1 → '더 좋았음'
//  나머지 잠 평균 (8+6.667×4)/5 = 6.9시간 / 술자리: 첫 주 '회식'(1/5)·'alcohol'(1/7) = 2일('기술·수술'은 술 아님) / 섭취는 매주 같아 나눌 수 없음
const wwIb = dayList('2027-01-04', '2027-03-14').map((d, i) => { const w = Math.floor(i / 7); return { date: d, weight: 70, fat: 14, fatPct: 20, muscle: 30 + 0.3 * Math.ceil(w / 2) }; });
const wwMeals = dayList('2027-01-04', '2027-03-14').map(d => ({ date: d, calories: 2000, protein: 100, note: d === '2027-01-05' ? '회식 삼겹살' : (d === '2027-01-06' ? '수술 후 기술 공부' : ''), specialDayType: d === '2027-01-07' ? 'alcohol' : '' }));
const wwNights = dayList('2027-01-04', '2027-03-14').map((d, i) => ({ d, min: Math.floor(i / 7) % 2 ? 400 : 480, hr: null }));
const ww = JSON.parse(JSON.stringify(gas.insWhatWorked_(wwIb, wwMeals, [], [], wwNights, '2027-03-15')));
const wwSleep = ww.items.find(i => i.key === 'sleepH');
add('효과 분석: 주 수·잠 나누기(좋은 주 4 vs 5)', [9, 4, 8, 5, 6.9, 0.3, 0.06], [ww.weeks, wwSleep.good.n, wwSleep.good.value, wwSleep.rest.n, wwSleep.rest.value, wwSleep.good.dSmm, wwSleep.rest.dSmm]);
add('효과 분석: 문장(경향까지만)', '잠을 많이 잔 주에 다음 주 골격근 변화가 더 좋았음, 체지방률은 비슷(경향)', wwSleep.text);
add('효과 분석: 첫 주 술자리 날 수(메모·특별한 날)', 2, ww.rows[0][ww.cols.indexOf('drink')]);
add('효과 분석: 8주 미만·같은 값 처리', ['collecting', 'flat'], [ww.items.find(i => i.key === 'minHR').status, ww.items.find(i => i.key === 'kcal').status]);
//  근력 추천(앱): 1/1~1/20 밤 20개(7시간·55) → 기준 420분·55. 오늘(1/21) 400분(≥378)·57(≤58)·어제·오늘 근력 없음·이번 주 1회 → 표시
const sh = await withApp('index.html', page => page.evaluate(() => {
  const base = []; for (let i = 1; i <= 20; i++) base.push(['2027-01-' + String(i).padStart(2, '0'), 420, 55]);
  const t = '2027-01-21';
  const run = (last, sd, wk, b) => strengthHint_((b || base).concat([last]), t, sd, wk).show;
  return [run([t, 400, 57], [], 1), run([t, 400, 59], [], 1), run([t, 370, 57], [], 1), run([t, 400, 57], ['2027-01-20'], 1),
    run([t, 400, 57], [], 2), run([t, 400, 57], ['2027-01-19'], 1), run([t, 400, 57], [], 1, base.slice(7))];
}));
add('근력 추천 조건(맞음·심박·잠·어제 근력·주 2회·그제 근력·밤 13개)', [true, false, false, false, false, true, false], sh);

// ⑧ 시트 쓰기 차례 지키기(Code.gs 2026-12-09d) — 가짜 잠금·가짜 저장 함수. 실제 시트·서버에 닿지 않는다.
//  배경: 잠금 없이 두 실행이 겹치면 upsertSheet_가 읽어 둔 행 번호로 써서 새 행 하나가 사라지거나 다른 날 행을 덮었다(가짜 시트로 재현, 2026-12-09).
//  기대(규칙): a) 잠금을 못 얻으면 저장 함수를 한 번도 부르지 않고 {ok:false, busy:true} — 앱은 이 응답을 실패로 보고 저장 대기를 유지한 채 재시도
//             b) 잠금을 얻으면 저장 1번·잠금 해제 1번·{ok:true}   c) 저장 중 오류가 나도 잠금은 풀림(다음 실행이 막히지 않게)
//             d) 채팅 ?push도 잠금을 못 얻으면 쓰지 않고 busy   e) 대기 시간은 5초(앱 저장 요청 시간 예산 최소 8초 안)
const lockRun = (canLock, saveFn, call) => {
  const log = { saves: 0, releases: 0, waits: [] };
  const out = (t) => ({ setMimeType: () => ({ text: t }) });
  const g = loadGas('gas/Code.gs', {
    LockService: { getScriptLock: () => ({ tryLock: ms => { log.waits.push(ms); return canLock; }, releaseLock: () => { log.releases++; } }) },
    ContentService: { createTextOutput: out, MimeType: { JSON: 'json' } },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({}) },
    PropertiesService: { getScriptProperties: () => ({ setProperty() {}, getProperty: () => null }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    Utilities: { base64Decode: s => s, newBlob: b => ({ getDataAsString: () => b }) },
  });
  g.applyIncoming_ = () => { log.saves++; return saveFn(); };
  let res, err = null;
  try { res = call(g); } catch (e) { err = String(e.message || e); }
  const body = res && res.text ? JSON.parse(res.text) : null;
  return { log, body, err };
};
const postE = { parameter: {}, postData: { contents: JSON.stringify({ steps: [{ date: '2027-01-05', steps: 5000 }] }) } };
const lkA = lockRun(false, () => ({ scoresSkipped: true }), g => g.doPost(postE));
const lkB = lockRun(true, () => ({ scoresSkipped: true }), g => g.doPost(postE));
const lkC = lockRun(true, () => { throw new Error('가짜 저장 오류'); }, g => g.doPost(postE));
const lkD = lockRun(false, () => ({}), g => g.doGet({ parameter: { light: '1', push: JSON.stringify({ meals: [{ date: '2027-01-05', calories: 1700 }] }) } }));
add('쓰기 잠금 a) 못 얻으면 안 쓰고 busy', [0, false, true], [lkA.log.saves, lkA.body && lkA.body.ok, lkA.body && lkA.body.busy]);
add('쓰기 잠금 b) 얻으면 저장 1번·해제 1번·ok', [1, 1, true], [lkB.log.saves, lkB.log.releases, lkB.body && lkB.body.ok]);
add('쓰기 잠금 c) 저장 중 오류여도 잠금 해제', [1, 1, true], [lkC.log.saves, lkC.log.releases, /가짜 저장 오류/.test(lkC.err || '')]);
add('쓰기 잠금 d) 채팅 ?push도 못 얻으면 안 쓰고 busy', [0, true], [lkD.log.saves, lkD.body && lkD.body.busy]);
add('쓰기 잠금 e) 대기 5초', [5000], lkB.log.waits);

// ⑨ 2026-12-11-a: 월 점검일 = 매월 20일이 계속 이어짐(예전 표는 2027-03-20에서 끝남) · 점검 기간 20~22일 · 계획선은 끝난 뒤 마지막 점 유지
const chk = await withApp('index.html', page => page.evaluate(() => {
  const n = nextCheckInfo_('2027-03-21'), p = planAt_('2027-06-01'), last = PLAN_POINTS_[PLAN_POINTS_.length - 1];
  return [n && n.date, n && n.days, inCheckWindow_('2027-05-22'), inCheckWindow_('2027-05-23'), CHECK_DATES_[0], p.muscle === last[1] && p.fat === last[2]];
}));
add('월 점검일 계속(3/21 → 4/20 · 30일 · 5/22 점검 기간 · 5/23 아님 · 첫 날 · 계획선 끝 유지)', ['2027-04-20', 30, true, false, '2026-11-20', true], chk);

// ⑩ 2026-12-21: 단백질 기준은 날짜로 나눈다 — 주 시작일이 2026-12-21 미만이면 확정·잠정 상관없이 옛 기준(하한 120g), 이상이면 하한 140g.
//    손계산: 주 7일 모두 2,000kcal, 단백질은 시험하는 하루만 바꿈(나머지 100g). 하한을 넘는 날은 그 하루뿐 → 1/5×20 = 4, 못 넘으면 0.
//    12/20(일, 옛 주 마지막 날): 119 ✗ · 120 ✓ · 139 ✓ · 140 ✓  /  12/21(월, 새 주 첫 날): 119 ✗ · 139 ✗ · 140 ✓. 12/14 주는 오늘이 12/20이라 '잠정'이어도 옛 기준.
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const wk7 = (start, idx, v) => dayList(start, addDays(start, 6)).map((d, i) => ({ date: d, calories: 2000, protein: i === idx ? v : 100 })); // idx번째 날만 단백질 v
const prot = (start, idx, v, today) => { const x = gas.computeWeeklyScore_(start, [], wk7(start, idx, v), today); return x && [x.parts.protein, x.counts.proteinDays, x.status]; };
add('단백질 12/20(옛 주) 119g → 못 넘음', [0, 0, '잠정'], prot('2026-12-14', 6, 119, '2026-12-20'));
add('단백질 12/20(옛 주) 120g → 넘음(옛 하한 120)', [4, 1, '잠정'], prot('2026-12-14', 6, 120, '2026-12-20'));
add('단백질 12/20(옛 주) 139g → 넘음(잠정이어도 옛 기준)', [4, 1, '잠정'], prot('2026-12-14', 6, 139, '2026-12-20'));
add('단백질 12/20(옛 주) 140g → 넘음', [4, 1, '확정'], prot('2026-12-14', 6, 140, '2026-12-28'));
add('단백질 12/21(새 주 첫날 단독) 139g → 못 넘음', [0, 0], (a => a && a.slice(0, 2))(prot('2026-12-21', 0, 139, '2026-12-30')));
add('단백질 12/21(새 주) 140g → 넘음', [4, 1], (a => a && a.slice(0, 2))(prot('2026-12-21', 0, 140, '2026-12-30')));
const wkOld = gas.computeWeeklyScore_('2026-12-14', [], wk7('2026-12-14', 6, 125).map(m => (m.date === '2026-12-20' ? m : { ...m, protein: 121 })), '2026-12-28');
add('단백질 옛 주 121·125g ×7일 → 7일 모두 넘어 5일 상한 만점 20', [20, 7], wkOld && [wkOld.parts.protein, wkOld.counts.proteinDays]);
const rules = await withApp('index.html', page => page.evaluate(() => ['2026-12-20', '2026-12-21', '2027-01-04', '2026-09-28'].map(d => { const r = proteinRuleFor_(d); return [r.low, r.targetLow, r.targetHigh]; })));
const srv = ['2026-12-20', '2026-12-21', '2027-01-04', '2026-09-28'].map(d => { const r = gas.proteinRuleFor_(d); return [r.low, r.targetLow, r.targetHigh]; });
add('단백질 기준 함수 서버 (12/20 옛 · 12/21 새 · 1/4 새 · 9/28 옛)', [[120, 130, 160], [140, 140, 160], [140, 140, 160], [120, 130, 160]], srv);
add('단백질 기준 함수 앱 = 서버', srv, rules);

// ⑪ 2026-12-21-b 전체 점검 수정 (전부 가짜 예시)
// 체지방률 추세: 14일 연속 측정, 하루 0.1%p씩 → 주당 0.7%p. 오르면 +, 내리면 -. (7번 평균의 처음 6점은 누적 평균이라 기울기가 작아 20일치를 넣고 마지막 14점만 씀)
const ibSeq = step => Array.from({ length: 20 }, (_, i) => ({ date: addDays('2027-03-01', i), weight: 70, muscle: 32, fat: 14, fatPct: Math.round((20 + step * i) * 100) / 100 }));
const up = gas.computeGoalDriftAlertServer_(ibSeq(0.1));
add('추세 서버: 오르면 주당 +0.7', 0.7, up && up.weeklyDeltaPct, 0.001);
add('추세 서버: 내리면 경보 없음', null, gas.computeGoalDriftAlertServer_(ibSeq(-0.1)));
const trend = await withApp('index.html', page => page.evaluate(({ a, b }) => [a, b].map(rows => { state.inbody = rows; const x = computeGoalDriftInsight(); return x && x.detail.match(/주당 ([+-]?[0-9.]+)%p/)[1]; }), { a: ibSeq(0.1), b: ibSeq(-0.1) }));
add('추세 앱 문구: 오름 +0.7 / 내림 -0.7', ['+0.70', '-0.70'], trend);
// 섭취 판정: 지난 월~일 중 3일 = 1,800(보통) · 2,800(음주, 포함) · 1,000(질병, 제외) · 1,900 → (1800+2800+1900)/3 = 2,167
const nut = await withApp('index.html', page => page.evaluate(() => {
  const mon = isoWeekKey(todayISO()), lastMon = pullAddDays_(mon, -7);
  const meals = [[0, 1800, null], [1, 2800, 'alcohol'], [2, 1000, 'illness'], [3, 1900, 'none']].map(([i, calories, t]) => ({ date: pullAddDays_(lastMon, i), calories, protein: 150, specialDayType: t }));
  state.meals = meals; state.workouts = [];
  const ib = [{ date: lastMon, weight: 70, bmr: 1600 }];
  const r = computeNutritionInsightV2_(ib, meals.filter(m => m.date < mon)); // 이번 주 기록 없음 → 지난주
  return r && [/지난주 3일 평균 2167kcal/.test(r.detail.replace(/,/g, '')), /질병일 1일 제외/.test(r.detail)];
}));
add('섭취 판정: 음주일 포함·질병일 제외 주 평균', [true, true], nut);
// 칼로리 하한: 최근 10일 모두 1,000kcal(밴드 1,900~2,200) → '범위 안' 0% → '이탈 빈도 높음', '준수 양호' 아님 · 체중 정체 항목 없음
const low = await withApp('index.html', page => page.evaluate(() => {
  const t = todayISO(); state.workouts = [];
  const meals = Array.from({ length: 10 }, (_, i) => ({ date: pullAddDays_(t, -1 - i), calories: 1000, protein: 150 }));
  const ib = [0, 1, 2].map(i => ({ date: pullAddDays_(t, i - 3), weight: 70, muscle: 32, fat: 14, fatPct: 20, bmr: 1600 }));
  state.inbody = ib; state.meals = meals;
  const r = computeStrengthsAndImprovements(ib, [], meals);
  return [r.strengths.some(x => x.title.startsWith('칼로리')), r.improvements.some(x => x.title.startsWith('칼로리')), r.improvements.some(x => x.title.startsWith('체중'))];
}));
add('칼로리 하한: 덜 먹은 날은 범위 안 아님 · 체중 정체 항목 없음', [false, true, false], low);
// 골격근: 마지막 7번 평균으로 (시작 33, 이후 7번이 32·32·32·32·32·32·29 → 평균 31.57)
const mus = await withApp('index.html', page => page.evaluate(() => {
  const rows = [33, 32, 32, 32, 32, 32, 32, 29].map((muscle, i) => ({ date: '2027-03-0' + (i + 1), weight: 70, muscle, fat: 14, fatPct: 20 }));
  state.inbody = rows; state.workouts = [];
  return Math.round(computeMuscleAssessment(rows[0], rows[7]).muscleLoss * 100) / 100;
}));
add('골격근 손실 = 시작값 − 최근 7번 평균(33 − 31.57)', 1.43, mus);

// 워치 끊김: 30분마다 확인, 12시간 초과 시 알림 1번, 다시 들어오면 1번
const prop = { HC_COMPARE_START: '2027-03-01' }, sent = [];
const gw = loadGas('gas/Code.gs', {
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in prop ? prop[k] : null), setProperty: (k, v) => { prop[k] = String(v); }, deleteProperty: k => { delete prop[k]; } }) },
});
gw.sendTelegramMessage_ = t => sent.push(t);
gw.hcPartialSave_ = () => {};
const tms = iso => Date.parse(iso);
const recv = iso => { prop.HC_STAT = JSON.stringify({ lastRecv: iso }); };
recv('2027-03-10T08:00:00+09:00');
const seq = ['2027-03-10T19:00:00+09:00', '2027-03-10T21:00:00+09:00', '2027-03-10T21:30:00+09:00', '2027-03-11T09:00:00+09:00'].map(x => gw.hcStaleCheck_({}, tms(x)));
recv('2027-03-11T09:10:00+09:00');
seq.push(...['2027-03-11T09:30:00+09:00', '2027-03-11T10:00:00+09:00'].map(x => gw.hcStaleCheck_({}, tms(x))));
add('워치 끊김·복구: 알림 각 1번', [[null, 'alert', null, null, 'recover', null], 2], [seq, sent.length]);
delete prop.HC_COMPARE_START; recv('2027-03-01T00:00:00+09:00');
add('워치: 받은 적 없으면 검사 안 함', null, gw.hcStaleCheck_({}, tms('2027-03-20T00:00:00+09:00')));
add('집계 중단 = 그날 21시 전에 멈춘 지난 날만', { '2027-03-10': 3000 }, gas.hcPartialSteps_([
  { date: '2027-03-10', steps: 3000, source: 'com.sec.android.app.shealth', receivedAt: '2027-03-10T14:00:00+09:00' },
  { date: '2027-03-09', steps: 9000, source: 'com.sec.android.app.shealth', receivedAt: '2027-03-10T06:00:00+09:00' },
  { date: '2027-03-11', steps: 500, source: 'com.sec.android.app.shealth', receivedAt: '2027-03-11T08:00:00+09:00' },
], '2027-03-11'));

// 아침 9시 알림: 근력 공백 5일째 1번만, 다음 날 반복 없음 · 정체·칼로리·단백질 알림 없음
const msgs = [], pr2 = {};
let todayFake = '';
const gm = loadGas('gas/Code.gs', {
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in pr2 ? pr2[k] : null), setProperty: (k, v) => { pr2[k] = String(v); } }) },
  SpreadsheetApp: { getActiveSpreadsheet: () => ({}) },
  Session: { getScriptTimeZone: () => 'Asia/Seoul' },
  Utilities: { formatDate: () => todayFake },
});
gm.sendTelegramMessage_ = t => msgs.push(t);
gm.finalizeYesterdayDailyScore_ = () => {}; gm.applyGoalsOverride_ = () => {};
gm.readSheet_ = (ss, def) => def === gm.SHEETS_ref.inbody ? [{ date: todayFake, weight: 70, muscle: 32, fat: 14 }] : def === gm.SHEETS_ref.workouts ? [{ date: '2027-03-05', name: '스쿼트', part: '하체', exercises: [] }] : [{ date: todayFake, calories: 900, protein: 10 }];
vm.runInContext('var SHEETS_ref = SHEETS;', gm);
['2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12'].forEach(d => { todayFake = d; gm.checkDailyReminders(); });
add('근력 공백 알림 5일째 1번만 · 그 밖의 알림 없음', [1, true], [msgs.length, /저항운동이 5일째/.test(msgs[0] || '')]);

// ⑫ 인바디 제외: 채팅이 '+09:00'으로 적은 제외(1시간 전)도 "확인" 한 번에 안내가 사라지고, 새 제외가 생기면 다시 뜬다
const exA = await withApp('index.html', page => page.evaluate(() => {
  const kst = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 19) + '+09:00';
  const row = (date, at) => ({ date, weight: 70, muscle: 32, fat: 14, fatPct: 20, exclude: true, excludeReason: '가짜 예시', excludeAt: at });
  const shown = () => renderExclusionPanel().includes('exAckConfirm()');
  localStorage.removeItem(EX_ACK_KEY_); state.meals = []; state.workouts = [];
  state.inbody = [row('2027-01-04', kst(Date.now() - 3600000))];
  const out = [shown()]; exAckConfirm(); out.push(shown());
  state.inbody.push(row('2027-01-05', new Date(Date.now() + 1000).toISOString())); out.push(shown());
  exAckConfirm(); out.push(shown());
  // 되돌리기(방금, Z) vs 시트의 옛 제외(1시간 전, +09:00) → 되돌리기가 남는다
  const m = mergeInbodyByDate_([{ date: '2027-01-04', weight: 70, exclude: null, excludeReason: null, excludeAt: new Date().toISOString() }], [row('2027-01-04', kst(Date.now() - 3600000))], {});
  return [out, m[0].exclude];
}));
add('제외 안내: 확인하면 사라지고 새 제외 때만 다시 뜸 · 앱 병합에서 되돌리기 유지', [[true, false, true, false], null], exA);
const gx = loadGas('gas/Code.gs');
gx.readSheet_ = () => [{ date: '2027-01-04', exclude: true, excludeReason: '가짜 예시', excludeAt: '2027-01-04T07:42:30+09:00' }];
const exS = at => gx.normalizeIncomingInbody_({}, [{ date: '2027-01-04', exclude: null, excludeReason: null, excludeAt: at }])[0].exclude;
add('서버: 제외보다 늦은 되돌리기는 반영, 이른 것은 무시', [null, true], [exS('2027-01-04T05:00:00.000Z'), exS('2027-01-03T20:00:00.000Z')]);

// ⑭ 2026-12-27-c 걸음 거리·칼로리 추정(가짜 예시). 14일 모두 10,000보에 7.0km·350kcal, 그중 하루만 9.0km → 중앙값은 7.0/350.
//    손계산: 5,000보 → 3.5km·175kcal. 실측 값이 있는 칸은 그대로. 실측 13일이면 추정 안 함.
const stepsA = await withApp('index.html', page => page.evaluate(() => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ date: '2027-01-' + String(i + 1).padStart(2, '0'), steps: 10000, km: i === 0 ? 9 : 7, kcal: 350 }));
  const txt = v => v.replace(/<[^>]+>/g, '');
  const show = (rec, rows) => { const r = stepDistKcal_(rec, stepRates_(rows)); return [txt(r.km), txt(r.kcal)]; };
  return [show({ steps: 5000 }, rows), show({ steps: 5000, km: 4, kcal: 200 }, rows), show({ steps: 5000 }, rows.slice(1))];
}));
add('걸음 거리·칼로리 추정: 빈 칸만 ≈, 실측 14일 미만이면 —', [['≈3.5km', '≈175kcal'], ['4km', '200kcal'], ['—', '—']], stepsA);

// ⑮ 2026-12-27a 워치 유산소 자동 등록(가짜 예시). 체중 70kg. 손계산:
//  골프 90분 = 3.5×70×1.5 = 367.5 → 368(워치 adoptedKcal 700은 안 씀) / 걷기 60분 5km(5.0km/h) 등록 / 걷기 40분 2km(3.0km/h, 분당 75보) 속도 미달
//  / 걷기 40분 2.5km(3.8km/h)·4,400보(분당 110) 등록 / 걷기 20분 1.5km 짧음 / 근력 60분 안 함 / 러닝머신 45분 3.02km(4.0km/h)는 시트의 3.00km와 차이 0.02 → 있음
//  같은 3.00km 시트 줄은 워치 기록 하나에만 짝 → 두 번째 3.05km 러닝머신은 새로 적음. 시트에 5.00km가 있는 앱 삭제 표시 이름은 ' (2)'.
const wRow = (id, hcType, kind, start, durationMin, distanceKm, steps, adoptedKcal) => ({ hcId: id, hcType, kind, date: '2027-01-05', start: `2027-01-05T${start}:00+09:00`, durationMin, distanceKm, steps, adoptedKcal, avgHR: 100 });
const hwRows = [wRow('g', '32', 'golf', '08:00', 90, '', '', 700), wRow('w1', '79', 'cardio', '10:00', 60, 5, 6000, 250), wRow('slow', '79', 'cardio', '11:00', 40, 2, 3000, 100),
  wRow('cad', '79', 'cardio', '12:00', 40, 2.5, 4400, 130), wRow('short', '79', 'cardio', '13:00', 20, 1.5, 2500, 60), wRow('st', '0', 'strength', '14:00', 60, '', '', 300),
  wRow('t1', '57', 'cardio', '15:00', 45, 3.02, 4000, 150), wRow('t2', '57', 'cardio', '18:00', 45, 3.05, 4100, 151)];
const exW = [{ date: '2027-01-05', name: '러닝머신 3.00km', part: '유산소', durationMin: 45, distanceKm: 3 }];
const del = { 'k:2027-01-05|걷기 5.00km': '2027-01-05T00:00:00Z' };
const ap = gas.hcAutoPlan_(hwRows, exW, {}, () => 70, del, '2027-01-05T12:00:00Z');
add('자동 등록: 대상·이름·칼로리', [['골프 연습', 368, null], ['걷기 5.00km (2)', 250, null], ['걷기 2.50km', 130, null], ['러닝머신 3.05km', 151, 4100]],
  ap.inserts.map(r => [r.name, r.calories, r.treadmillSteps]));
add('자동 등록: note에 hcId·구분 유산소', [true, '유산소'], [ap.inserts[1].note.indexOf('hcId w1') !== -1, ap.inserts[1].part]);
const ap2 = gas.hcAutoPlan_(hwRows, exW.concat(ap.inserts), ap.claims, () => 70, del, '2027-01-05T13:00:00Z');
add('자동 등록: 다시 받아도 0건(앱에서 지운 것도 다시 안 만듦)', [0, 0], [ap2.inserts.length, gas.hcAutoPlan_(hwRows, [], ap.claims, () => 70, del, 'x').inserts.length]);
add('자동 등록: 거리 없으면 시간 차 7분 이내만 같은 운동', [true, false], [gas.hcSameSession_({ durationMin: 90 }, { durationMin: 97 }), gas.hcSameSession_({ durationMin: 90 }, { durationMin: 98 })]);

// 나중에 올린 캡처(다른 이름, 3.00 ↔ 3.02km)는 자동 등록 줄의 이름을 바꿔 덮고, 옛 이름은 삭제 표시 — 가짜 시트
const adG = loadGas('gas/Code.gs', { Utilities: { formatDate: d => d.toISOString().slice(0, 10) }, Session: { getScriptTimeZone: () => 'Asia/Seoul' },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => JSON.stringify({ t1: ['2027-01-05', '러닝머신 3.02km'] }), setProperty: (k, v) => { adReg = v; } }) } });
let adReg = '', adName = '', adDel = '';
adG.getOrCreateSheet_ = () => ({ getDataRange: () => ({ getValues: () => [['date', 'name', 'part', 'calories', 'note', 'distanceKm', 'durationMin', 'avgHR', 'treadmillSteps'],
  ['2027-01-05', '러닝머신 3.02km', '유산소', 150, '워치 자동 등록 · 15:00 시작 · hcId t1', 3.02, 45, 100, 4000]] }), getRange: () => ({ setValue: v => { adName = v; } }) });
adG.getMeta_ = () => ''; adG.setMeta_ = (ss, k, v) => { adDel = v; };
const adOut = adG.hcAdoptAuto_({}, [{ date: '2027-01-05', name: '인클라인 트레드밀 3.00km', part: '유산소', calories: 181, distanceKm: 3 }]);
add('자동 등록 뒤 캡처: 같은 줄 이름 바꿈·빠진 칸은 워치 값·옛 이름 삭제 표시',
  ['인클라인 트레드밀 3.00km', 181, 4000, true, true],
  [adName, adOut[0].calories, adOut[0].treadmillSteps, adDel.indexOf('k:2027-01-05|러닝머신 3.02km') !== -1, adReg.indexOf('인클라인') !== -1]);

// ⑯ 2026-12-27-f 보조 자극(가짜 예시). 미는 종목→삼두, 당기는 종목→이두. 레그 프레스·플라이·오버헤드·슬로우 스쿼트는 아님.
const assist = await withApp('index.html', page => page.evaluate(() => {
  const ex = (name, part) => ({ name, part, sets: [{ weight: 10, reps: 10 }] });
  const day = (date, list, extra) => Object.assign({ date, name: '근력', part: '상체', exercises: list }, extra || {});
  const pick = (ws, asOf) => computeBodyPartRecovery(ws, asOf).filter(x => x.part === '삼두' || x.part === '이두').map(x => [x.part, x.daysElapsed, x.assist]);
  state.workouts = [];
  const a = pick([day('2027-01-05', [ex('랫 풀 다운', '등'), ex('바벨 플랫 벤치 프레스', '가슴')])], '2027-01-05');
  const b = pick([day('2027-01-05', [ex('머신 레그 프레스', '하체'), ex('머신 리버스 플라이', '어깨'), ex('오버헤드 프레스', '어깨'), ex('슬로우 스쿼트', '하체')])], '2027-01-05');
  const c = pick([day('2027-01-05', [ex('케이블 트라이셉 푸시다운', '삼두'), ex('푸시업', '가슴')])], '2027-01-05');
  state.workouts = [day('2027-01-07', [ex('친업', '등')], { part: '보조운동' })];
  const d = pick(statWorkouts_(), '2027-01-07');
  return [a, b, c, d];
}));
add('보조 자극: 벤치·랫 풀 다운 → 삼두·이두 오늘(보조) / 제외 종목 / 직접 자극 우선 / 보조운동 턱걸이 → 이두',
  [[['이두', 0, true], ['삼두', 0, true]], [['이두', null, false], ['삼두', null, false]], [['이두', null, false], ['삼두', 0, false]], [['이두', 0, true], ['삼두', null, false]]], assist);

// ⑰ 2026-12-27c aiAnalysis 없는 업로드(가짜 예시): 세 시트에 반영되고 텔레그램 0건. 옛 형식(분석 글에 새 수치, 인바디 기록 없음)이 와도 0건.
const upSheets = [], upMsgs = [];
const gu = loadGas('gas/Code.gs', { Utilities: { formatDate: () => '2027-01-05' }, Session: { getScriptTimeZone: () => 'Asia/Seoul' } });
Object.assign(gu, { sendTelegramMessage_: t => upMsgs.push(t), metaCacheLoad_: () => {}, getMeta_: () => '', setMeta_: () => {}, readSheet_: () => [],
  upsertSheet_: (ss, def, rows) => { if (rows) upSheets.push(rows.length); return rows || []; }, normalizeIncomingInbody_: (ss, r) => r, normalizeIncomingMeals_: (ss, r) => r,
  hcAdoptAuto_: (ss, r) => r, applyWorkoutRenames_: () => {}, archiveReportBeforeOverwrite_: () => {}, refreshDailyScoresForPayload_: () => {},
  propGet_: () => null, propSet_: () => {}, propsFlush_: () => {}, overBudget_: () => false });
const upData = { inbody: [{ date: '2027-01-05', weight: 70, muscle: 32, fat: 14 }], meals: [{ date: '2027-01-05', calories: 1700, protein: 150 }],
  workouts: [{ date: '2027-01-05', name: '스쿼트', part: '하체' }] };
const upValid = gu.validateInboxData_(upData).length;
gu.applyIncoming_({}, upData);
gu.applyIncoming_({}, { aiAnalysis: '체중 71.0kg 골격근량 33.0kg', aiAnalysisDate: '2027-01-06' });
add('aiAnalysis 없는 업로드 정상 반영 · 분석 관련 알림 0건', [0, [1, 1, 1], 0], [upValid, upSheets, upMsgs.length]);

// ⑱ 2026-12-28a 일시정지한 걷기(12/28 사례 모양의 예시): 워치 82.2분·3.749km·4,228보(2.7km/h·분당 51보).
//  폰이 11:09:44부터 1분에 114보씩 37분(4,218보, ±10% 안) → 걸은 시간 37분+앞 4초 없음 = 37.0분, 6.1km/h → 등록.
//  12/27 러닝머신 모양: 40.2분·4km·워치 713보(걸음당 5.6m) + 폰 757보/8분 → 추정 안 씀, 전체 시간 6.0km/h로 등록.
const phone = 'com.android.healthconnect.phone.fake';
const mins = (from, n, c) => Array.from({ length: n }, (_, i) => { const a = Date.parse(from) + i * 60000; return { count: c, start_time: new Date(a).toISOString(), end_time: new Date(a + 60000).toISOString(), metadata: { data_origin: phone } }; });
const pp = gas.hcParse_({ timestamp: '2027-01-05T13:00:00+09:00', steps: mins('2027-01-05T11:09:44+09:00', 37, 114).concat(mins('2027-01-05T15:00:00+09:00', 8, 95)) }, 'x');
const paused = { hcId: 'p1', hcType: '79', kind: 'cardio', date: '2027-01-05', start: '2027-01-05T11:09:40+09:00', end: '2027-01-05T12:31:53+09:00', durationMin: 82.2, distanceKm: 3.749, steps: 4228, avgHR: 103, adoptedKcal: 273 };
const mill = { hcId: 'm1', hcType: '57', kind: 'cardio', date: '2027-01-05', start: '2027-01-05T14:50:00+09:00', end: '2027-01-05T15:30:12+09:00', durationMin: 40.2, distanceKm: 4, steps: 713, avgHR: 124, adoptedKcal: 228 };
add('폰 걸음: 하루 걸음엔 안 넣고 따로 모음', [0, 45], [pp.steps.length, Object.keys(pp.stepMin['2027-01-05']).length]);
const am = gas.hcActiveMin_(paused, pp.stepMin);
add('걸은 시간 추정: 일시정지 걷기 37분 / 러닝머신(보폭 이상)·폰 기록 없음은 안 씀', [37, null, null], [am, gas.hcActiveMin_(mill, pp.stepMin), gas.hcActiveMin_(paused, {})]);
const pl = gas.hcAutoPlan_([Object.assign({}, paused, { activeMin: am }), mill], [], {}, () => 70, {}, 'x');
add('일시정지 걷기·러닝머신 등록(시간 = 걸은 시간)', [['걷기 3.75km', 37], ['러닝머신 4.00km', 40.2]], pl.inserts.map(r => [r.name, r.durationMin]));
const manual = [{ date: '2027-01-05', name: '걷기 3.74km', part: '유산소', distanceKm: 3.74, durationMin: 38.07, note: '수동 · hcId p1' }];
const run = (ex, act) => { const r = gas.hcAutoPlan_([Object.assign({}, paused, act ? { activeMin: am } : {})], ex, {}, () => 70, {}, 'x'); return [r.inserts.length, r.holds.length]; };
add('수동 등록한 건(note에 hcId)은 중복·보류 없음 / 추정 못 하면 등록 않고 보류', [[0, 0], [0, 0], [0, 1]], [run(manual, true), run(manual, false), run([], false)]);
const holdProp = {};
const hg = loadGas('gas/Code.gs', { PropertiesService: { getScriptProperties: () => ({ getProperty: k => holdProp[k] || null, setProperty: (k, v) => { holdProp[k] = v; } }) } });
hg.dsDateMinus_ = () => '2026-12-22';
add('판정 보류 알림은 1번', [1, 0], [hg.hcAutoHoldNew_([paused], '2027-01-05').length, hg.hcAutoHoldNew_([paused], '2027-01-05').length]);

// ⑳ 2026-12-30-b 종목 없는 근력 기록(앱): 1/4 하체 벤치 없는 A 다음 1/6 벤치프레스 → 차례 B. 1/8 '근력운동' 한 줄(종목 없음)+걷기
//  → 요일 판정 '둘다', 마지막 근력 1/8, 차례는 종목이 있는 1/6 기준 B 그대로, 부위 추정 없음. 유산소만 한 날 '유산소'.
const generic = await withApp('index.html', page => page.evaluate(() => {
  const W = [
    { date: '2027-01-06', name: '바벨 벤치프레스', part: '가슴', durationMin: 50, exercises: [{ name: '바벨 벤치프레스', part: '가슴', sets: [] }] },
    { date: '2027-01-08', name: '근력운동', part: '근력', durationMin: 60 },
    { date: '2027-01-08', name: '걷기 3.5km', part: '유산소', durationMin: 40, distanceKm: 3.5 },
    { date: '2027-01-09', name: '걷기 3.5km', part: '유산소', durationMin: 40, distanceKm: 3.5 },
  ];
  const nx = nextFlexSession_(W);
  return [classifyDayType(W, '2027-01-08').type, classifyDayType(W, '2027-01-09').type, nx.lastS, nx.key, inferPartsForEntry(W[1]).length];
}));
add('종목 없는 근력: 요일 판정·유산소만·마지막 근력·A/B 차례·부위 추정 없음', ['둘다', '유산소', '2027-01-08', 'B', 0], generic);

// ㉑ 2026-12-31-c 버그 총점검(앱 저장·동기화). 전부 가짜 예시, 서버는 페이지 안의 가짜 시트(운동은 날짜|이름, 나머지는 날짜로 줄을 찾음).
const fix = await withApp('index.html', page => page.evaluate(async () => {
  window.confirm = () => true; const alerts = []; window.alert = m => { alerts.push(String(m)); };
  const D = n => { const d = new Date(); d.setDate(d.getDate() - n); return toLocalISO(d); }, d0 = D(0), d1 = D(1);
  const wait = ms => new Promise(r => setTimeout(r, ms)), CATS = ['inbody', 'workouts', 'meals', 'steps', 'waist', 'sideEffects'];
  const srv = {};
  const reset = () => { CATS.forEach(k => { srv[k] = []; state[k] = []; }); srv.deletedIds = {}; state.deletedIds = {}; [LS_KEYS.pushSizeMeta, LS_KEYS.lastPushHash].forEach(k => localStorage.removeItem(k)); };
  window.fetch = async (u, o) => {
    if (!(o && o.method === 'POST')) return new Response(JSON.stringify({ ok: true, ...srv, deletedIds: JSON.stringify(srv.deletedIds) }));
    const b = JSON.parse(o.body), old = srv.deletedIds.workouts || {};
    CATS.forEach(c => (b[c] || []).forEach(r => { const f = c === 'workouts' ? 'name' : null, i = srv[c].findIndex(x => x.date === r.date && (!f || x[f] === r[f])), v = { ...r }; delete v.id; if (i >= 0) srv[c][i] = v; else srv[c].push(v); }));
    Object.keys((b.deletedIds || {}).workouts || {}).forEach(k => { if (k.startsWith('k:') && !old[k]) srv.workouts = srv.workouts.filter(w => `k:${w.date}|${w.name}` !== k); });
    srv.deletedIds = b.deletedIds; return new Response('{"ok":true}');
  };
  localStorage.setItem(LS_KEYS.cloudurl, 'http://golden.local/api/x');
  const sync = async () => { await cloudSync(true, { light: true }); clearTimeout(saveSyncTimer_); await wait(4); };
  const save = (kind, form) => { openModal(kind); Object.assign(modalState.form, form); saveRecord(); };
  const out = {};
  const now = Date.now(), kst = new Date(now - 3600000 + 9 * 3600000).toISOString().replace('Z', '+09:00');
  out.tz = mergeByDate_([{ date: d0, calories: 1900, updatedAt: new Date(now).toISOString() }], [{ date: d0, calories: 1500, updatedAt: kst }], {})[0].calories;
  reset(); save('meal', { date: d0, calories: '1500', protein: '100' }); await sync(); deleteMealEntry(d0); await sync(); await sync(); const gone = state.meals.length;
  save('meal', { date: d0, calories: '1800', protein: '120' }); await sync(); out.readd = [gone, state.meals.length, srv.meals[0].calories, Object.keys(srv.deletedIds.meals).length];
  reset(); save('workout', { date: d0, name: '걷기 3km', part: '유산소' }); await sync(); editWorkoutById(state.workouts[0].id); modalState.form.name = '걷기 3.5km'; saveRecord(); await sync(); await sync();
  out.rename = [state.workouts.map(w => w.name), srv.workouts.map(w => w.name)];
  reset(); save('meal', { date: d1, calories: '1500', protein: '100' }); state.meals[0].items = [{ name: '예시', kcal: 1500 }]; await sync(); editMealByDate(d1); modalState.form.date = d0; saveRecord(); await sync();
  out.move = [state.meals.map(m => m.date === d0), state.meals[0].items.length, trashActive_().some(x => x.cat === 'meals' && x.rec.date === d1)];
  reset(); save('meal', { date: d0, calories: '1500', protein: '100' }); await sync(); const snap = snapshotForBackup_(), snapJ = JSON.parse(JSON.stringify(snap));
  editMealByDate(d0); modalState.form.calories = '999'; saveRecord(); await sync(); applyBackupSnapshot_(snapJ); await sync(); out.restore = [state.meals[0].calories, srv.meals[0].calories];
  reset(); save('workout', { date: d0, name: '예시 운동' }); editWorkoutById(state.workouts[0].id); setKind('workout'); modalState.form.name = '다른 운동'; saveRecord(); out.kind = state.workouts.map(w => w.name);
  reset(); alerts.length = 0; save('meal', { date: '2026-1-5', calories: '2,100', protein: '100' }); const a1 = [state.meals[0].date, state.meals[0].calories];
  save('meal', { date: '2026-02-30', calories: '1' }); save('meal', { date: d0, calories: '천오백' }); closeModal(); out.input = [a1, state.meals.length, alerts.length];
  out.load = ['null', '{"a":1}', '[1', '[2]'].map(v => { localStorage.setItem('zz', v); return loadArr('zz', []); }); out.kept = localStorage.getItem('zz__broken');
  out.dirty = [['waist', deleteWaistEntry], ['steps', deleteStepEntry]].map(([k, f]) => { saveSyncPending_ = false; state[k] = [{ date: d0, [k]: 80 }]; f(d0); clearTimeout(saveSyncTimer_); return saveSyncPending_; });
  saveSyncPending_ = false; window.dispatchEvent(new Event('online')); clearTimeout(saveSyncTimer_); out.online = saveSyncPending_;
  state.tab = 'dashboard'; render(); renderDay_ = d1; dayTurnRender_(); out.day = renderDay_ === d0;
  state.inbody = [{ date: d0, weight: 70, updatedAt: 'x' }]; startEditCell('inbody', d0, 'weight'); cancelEditCell(); saveEditCell('inbody', d0, 'weight', '99'); const e1 = state.inbody[0].weight;
  startEditCell('inbody', d0, 'weight'); saveEditCell('inbody', d0, 'weight', '70'); const e2 = state.inbody[0].updatedAt; startEditCell('inbody', d0, 'weight'); saveEditCell('inbody', d0, 'weight', '71'); clearTimeout(saveSyncTimer_); out.cell = [e1, e2, state.inbody[0].weight];
  return out;
}));
add('동기화: 채팅(+09:00) 1시간 뒤 앱에서 고친 값이 이김', 1900, fix.tz);
add('동기화: 지운 식단은 안 돌아오고, 같은 날 다시 넣은 식단은 안 사라짐', [0, 1, 1800, 0], fix.readd);
add('동기화: 운동 이름을 고쳐도 옛 이름 줄이 돌아오지 않음(앱·시트)', [['걷기 3.5km'], ['걷기 3.5km']], fix.rename);
add('수정 창에서 식단 날짜를 바꾸면 옮겨짐(구성 유지·옛 기록은 보관함)', [[true], 1, true], fix.move);
add('백업 복원이 다음 동기화 뒤에도 유지됨', [1500, 1500], fix.restore);
add('수정하다 종류를 바꾸면 새 기록(고치던 운동을 덮지 않음)', ['예시 운동', '다른 운동'], fix.kind);
add('입력: 2026-1-5·2,100 바로잡고, 없는 날짜·글자 숫자는 저장 안 함', [['2026-01-05', 2100], 1, 2], fix.input);
add('깨진 저장값은 빈 목록으로 열고 원래 글은 남김', [[[], [], [], [2]], '[1'], [fix.load, fix.kept]);
add('허리·걸음 삭제도 바로 동기화 예약 / 인터넷 복귀 때 못 보낸 저장 재개 / 자정 넘기면 다시 그림', [[true, true], true, true], [fix.dirty, fix.online, fix.day]);
add('표 칸: Esc 취소는 저장 안 함 / 안 고치면 수정 시각 그대로 / 고치면 저장', [70, 'x', 71], fix.cell);

// ㉒ 2026-12-31-d 버그 총점검(서버). 가짜 시트·속성·드라이브·텔레그램 위에서 Code.gs를 통째로 돌린다(전부 가짜 예시).
const fakeServer = () => {
  const f = { sheets: {}, props: { TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_CHAT_ID: '1' }, msgs: [], locks: 0, maxLocks: 0, lockFree: true, unlockedWrites: 0, watchLock: false, inbox: [], done: [], moveFails: 0, onLock: null, backup: [] };
  const wrote = () => { if (f.watchLock && !f.locks) f.unlockedWrites++; };
  const mk = name => {
    const s = { v: [] }, pad = (r, c) => { while (s.v.length < r) s.v.push([]); s.v.forEach(x => { while (x.length < c) x.push(''); }); };
    const width = () => Math.max(1, ...s.v.map(r => r.length));
    return Object.assign(s, {
      getName: () => name, getLastRow: () => s.v.length, getLastColumn: () => s.v.length ? width() : 0, getMaxRows: () => 1000, insertRowsAfter() {}, setFrozenRows() {},
      getDataRange: () => s.getRange(1, 1, Math.max(1, s.v.length), width()),
      appendRow: r => { wrote(); s.v.push(r.slice()); }, deleteRow: n => { wrote(); s.v.splice(n - 1, 1); }, clearContents: () => { wrote(); s.v = []; },
      getRange: (r, c, nr = 1, nc = 1) => ({
        getValues: () => { pad(r + nr - 1, c + nc - 1); return s.v.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)); },
        getValue: () => (s.v[r - 1] || [])[c - 1], setNumberFormat() {},
        setValue: x => { wrote(); pad(r, c); s.v[r - 1][c - 1] = x; }, setValues: m => { wrote(); pad(r + m.length - 1, c + m[0].length - 1); m.forEach((x, i) => x.forEach((y, j) => { s.v[r - 1 + i][c - 1 + j] = y; })); },
        clearContent: () => { wrote(); for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (s.v[r - 1 + i]) s.v[r - 1 + i][c - 1 + j] = ''; while (s.v.length && s.v[s.v.length - 1].every(x => x === '')) s.v.pop(); },
      }) });
  };
  const ss = { getSheetByName: n => f.sheets[n] || null, insertSheet: n => (f.sheets[n] = mk(n)), getSheets: () => Object.values(f.sheets), getId: () => 'ss' };
  const iter = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  const file = (name, text, box) => { const x = { name, text, trashed: false, getId: () => 'id-' + name, getName: () => name, getDateCreated: () => new Date(), getLastUpdated: () => new Date(1e12), getBlob: () => ({ getDataAsString: () => text }), setDescription() {}, setTrashed: t => { x.trashed = t; },
    moveTo: () => { if (f.moveFails > 0) { f.moveFails--; throw new Error('Service error: Drive'); } box.splice(box.indexOf(x), 1); f.done.push(name); } }; return x; };
  const inboxFolder = { getFiles: () => iter(f.inbox.slice()), getFoldersByName: () => iter([{}]), isTrashed: () => false };
  const bk = { isTrashed: () => false, getId: () => 'bk', getFiles: () => iter(f.backup.filter(x => !x.trashed)), getFilesByName: n => iter(f.backup.filter(x => !x.trashed && x.name === n)),
    createFile: (n, t) => { f.creates = (f.creates || 0) + 1; if (f.createFails) throw new Error('Service error: Drive'); const x = file(n, t, f.backup); f.backup.push(x); return x; } };
  const props = { getProperty: k => (k in f.props ? f.props[k] : null), setProperty: (k, v) => { f.props[k] = String(v); }, setProperties: o => { Object.keys(o).forEach(k => { f.props[k] = String(o[k]); }); }, deleteProperty: k => { delete f.props[k]; }, getProperties: () => ({ ...f.props }) };
  const kst = (d, z, p) => { const t = new Date(d.getTime() + 9 * 3600000).toISOString(); return p === 'yyyy-MM-dd' ? t.slice(0, 10) : p === 'H' ? String(Number(t.slice(11, 13))) : t.slice(0, 19) + (/XXX/.test(p) ? '+09:00' : ''); };
  f.run = () => { // 실행 하나 = 전역 캐시가 빈 새 서버(실제 Apps Script와 같음)
    const g = loadGas('gas/Code.gs', {
      SpreadsheetApp: { getActiveSpreadsheet: () => ss }, PropertiesService: { getScriptProperties: () => props }, CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
      LockService: { getScriptLock: () => ({ tryLock: () => { if (!f.lockFree) return false; f.locks++; if (f.onLock) { const h = f.onLock; f.onLock = null; h(); } return true; }, releaseLock: () => { f.locks--; } }) },
      Session: { getScriptTimeZone: () => 'Asia/Seoul' }, ContentService: { createTextOutput: t => ({ setMimeType: () => ({ text: t }) }), MimeType: { JSON: 'json' } },
      Utilities: { formatDate: kst, sleep() {}, getUuid: () => 'u', newBlob: b => ({ getDataAsString: () => b, getBytes: () => [] }), base64Decode: s => s },
      DriveApp: { getFolderById: id => (id === 'bk' ? bk : inboxFolder), getFileById: () => ({ getParents: () => iter([]) }) }, ScriptApp: { getProjectTriggers: () => [] },
      UrlFetchApp: { fetch: (u, o) => { f.msgs.push(JSON.parse(o.payload).text); } } });
    return g;
  };
  f.ss = ss; f.put = (name, obj) => f.inbox.push(file(name, typeof obj === 'string' ? obj : JSON.stringify(obj), f.inbox));
  f.post = b => JSON.parse(f.run().doPost({ parameter: {}, postData: { contents: JSON.stringify(b) } }).text);
  f.rows = n => { const s = f.sheets[n]; if (!s) return []; const [h, ...r] = s.v; return r.map(x => Object.fromEntries(h.map((k, i) => [k, x[i] === undefined ? '' : x[i]]))); };
  f.day = n => kst(new Date(Date.now() - n * 86400000), '', 'yyyy-MM-dd');
  return f;
};
const sv = {};
{ // 체중만 잰 날
  const f = fakeServer(), g = f.run(), ib = [];
  for (let i = 15; i >= 1; i--) ib.push({ date: f.day(i), weight: 70, muscle: 32, fat: 14, fatPct: 20 });
  g.applyIncoming_(f.ss, { inbody: ib });
  f.put('a.json', { inbody: [{ date: f.day(0), weight: 70.5 }] }); f.run().processInbox_(f.ss); f.run().sendEveningDigest();
  g.applyIncoming_(f.ss, { inbody: [{ date: f.day(0), weight: 70.5 }] });
  f.put('b.json', { inbody: [{ date: f.day(-1), weight: 70, muscle: 32.4, fat: 13.8, fatPct: 19.7 }] }); f.run().processInbox_(f.ss);
  sv.weightOnly = [f.msgs.length, f.msgs.some(m => /undefined|null|NaN/.test(m)), /골격근 32\.4kg \(\+0\.4\)/.test(f.msgs[2] || ''), /체중 70kg \(-0\.5\)/.test(f.msgs[2] || '')];
}
{ // 인박스: 옮기기 실패
  const f = fakeServer(); f.moveFails = 2; f.put('m.json', { meals: [{ date: f.day(0), calories: 1700, protein: 150 }] });
  for (let i = 0; i < 4; i++) f.run().processInbox_(f.ss);
  sv.move = [f.msgs.filter(m => /식단 등록/.test(m)).length, f.done.length, f.rows('Meals').length];
}
{ // 특수문자·알림 오류
  const f = fakeServer(); f.put('x<1>&.json', { workouts: [{ date: f.day(0), name: '벤치 <5x5> & 로우', part: '근력', exercises: [{ name: '벤치 <A>', part: '가슴', sets: [{ weight: 50, reps: 5 }] }] }], meals: [{ date: f.day(0), calories: 1700 }] });
  f.put('bad<.json', '{'); f.run().processInbox_(f.ss);
  sv.html = [f.msgs.length, f.msgs.filter(m => /<(?!\/?b>)|&(?!amp;|lt;|gt;)/.test(m)).length];
}
{ // 날짜 검사
  const g = loadGas('gas/Code.gs'); sv.dates = ['2027-01-05', '2027-01-05T08:00:00', '2027-13-45', '2027-02-30', '2028-02-29'].map(d => g.validateInboxData_({ steps: [{ date: d, steps: 1 }] }).length);
}
{ // 점수 재계산이 시간 초과·오류로 밀린 날
  const f = fakeServer(), d = f.day(5), meal = c => ({ meals: [{ date: d, calories: c, protein: 150 }] });
  const g = f.run(); g.applyIncoming_(f.ss, { inbody: [{ date: f.day(9), weight: 70, muscle: 32, fat: 14, fatPct: 20, bmr: 1580 }] }); g.applyIncoming_(f.ss, { meals: [{ date: d, calories: 900, protein: 20 }] }); const before = f.rows('DailyScore').find(r => r.date === d).score;
  const g2 = f.run(); g2.overBudget_ = () => true; g2.applyIncoming_(f.ss, meal(2050));
  f.run().applyIncoming_(f.ss, {}, { fromApp: true }); const after = f.rows('DailyScore').find(r => r.date === d).score;
  sv.score = [before, after];
}
{ // 걸음: 같은 값 재전송·앱에서 지운 걸음
  const f = fakeServer(), d = f.day(1);
  const g = f.run(); g.hcWriteAll_(g.hcRead_(f.ss, vm.runInContext('HC_SHEETS_', g).steps), vm.runInContext('HC_SHEETS_', g).steps, [{ date: d, steps: 8000, source: 'com.sec.android.app.shealth' }]);
  g.hcWriteSteps_(f.ss, [d]); f.sheets.Steps.v[1][f.sheets.Steps.v[0].indexOf('updatedAt')] = 'old';
  f.run().hcWriteSteps_(f.ss, [d]); sv.steps = [f.rows('Steps')[0].steps, f.rows('Steps')[0].updatedAt];
}
{ // 두 기기 동시 저장: 늦게 도착한 옛 값
  const f = fakeServer(), d = f.day(0), T = m => new Date(Date.now() - m * 60000).toISOString();
  f.post({ meals: [{ date: d, calories: 1500, updatedAt: T(60) }] }); f.post({ meals: [{ date: d, calories: 1900, updatedAt: T(5) }], workouts: [{ date: d, name: '걷기', part: '유산소', durationMin: 40, updatedAt: T(5) }] });
  f.post({ meals: [{ date: d, calories: 1500, updatedAt: T(60) }], workouts: [{ date: d, name: '걷기', part: '유산소', durationMin: 30, updatedAt: T(50) }, { date: d, name: '새 운동', updatedAt: T(1) }] });
  const mid = [f.rows('Meals')[0].calories, f.rows('Workouts').map(w => w.durationMin || 0)];
  f.post({ meals: [{ date: d, calories: 2000, updatedAt: T(0) }] }); sv.stale = [...mid, f.rows('Meals')[0].calories];
}
{ // 잠금: 저녁 요약·다시 계산·어제 확정이 잠금 안에서 쓰는지
  const f = fakeServer(); f.post({ inbody: [{ date: f.day(9), weight: 70, muscle: 32, fat: 14, fatPct: 20, bmr: 1580 }], meals: [{ date: f.day(1), calories: 1700, protein: 150, note: '크레아틴 5g', updatedAt: 'x' }, { date: f.day(0), calories: 1700, protein: 150 }] });
  Object.keys(f.sheets).filter(n => /Score/.test(n)).forEach(n => { f.sheets[n].v = f.sheets[n].v.slice(0, 1); });
  f.watchLock = true; const r = [];
  for (const k of ['sendEveningDigest', 'handleRecomputeScores_', 'checkDailyReminders']) { f.unlockedWrites = 0; Object.keys(f.sheets).filter(n => /Score/.test(n)).forEach(n => { f.sheets[n].v = f.sheets[n].v.slice(0, 1); }); f.run()[k](); r.push(f.unlockedWrites); }
  sv.lock = [r, f.rows('DailyScore').length > 0, f.msgs.some(m => /주간 점수/.test(m)), f.locks];
}
{ // 잠금을 기다리는 동안 다른 실행이 쓴 줄
  const f = fakeServer(); const g0 = f.run(); g0.applyIncoming_(f.ss, { steps: [{ date: f.day(3), steps: 1 }] });
  const g = f.run(); g.readSheet_(f.ss, vm.runInContext('SHEETS', g).steps); g.readSheetRaw_(f.sheets.Steps, 'Steps');
  f.onLock = () => { f.sheets.Steps.v.push([f.day(2), 2222, '', '', '', '']); };
  g.withWriteLock_(() => g.applyIncoming_(f.ss, { steps: [{ date: f.day(1), steps: 3 }] })); sv.cache = f.rows('Steps').map(r => r.steps);
}
{ // 하루 백업 실패
  const f = fakeServer(); f.props.BODY_BACKUP_FOLDER_ID = 'bk'; const g = f.run(); g.applyIncoming_(f.ss, { steps: [{ date: f.day(1), steps: 3 }] });
  const today = f.day(0); f.backup.push({ name: 'body-backup-' + today + '.json', trashed: false, getName: () => 'body-backup-' + today + '.json', setTrashed(t) { this.trashed = t; } });
  f.createFails = true; try { g.dailyServerBackup_(f.ss, true); } catch {} const kept = !f.backup[0].trashed;
  f.creates = 0; const realUF = g.Utilities.formatDate; for (let i = 0; i < 5; i++) { const h = f.run(); h.Utilities.formatDate = (d, z, p) => p === 'H' ? '5' : realUF(d, z, p); try { h.dailyServerBackup_(f.ss, false); } catch {} }
  const tries = f.creates; f.createFails = false; f.run().dailyServerBackup_(f.ss, true); sv.backup = [kept, tries, f.backup.filter(x => !x.trashed).length];
}
{ // 운동 삭제가 도중에 실패
  const f = fakeServer(), d = f.day(1), del = { deletedIds: { workouts: { ['k:' + d + '|걷기']: new Date().toISOString() } } };
  f.post({ workouts: [{ date: d, name: '걷기', part: '유산소', durationMin: 40 }] });
  const g = f.run(); g.applyWorkoutTombstones_ = () => { throw new Error('Service error'); }; g.applyIncoming_(f.ss, del, { fromApp: true }); const left = f.rows('Workouts').length;
  f.post(del); sv.del = [left, f.rows('Workouts').length, f.rows('DeletedRows').length];
}
const partW = [{ name: '친업', part: '보조운동' }, { name: '근력운동', part: '근력', note: '하체 운동 없음, 어깨 치료 중' }, { name: '홈트', note: '마지막 하체 1/4, 가슴 위주' }, { name: '벤치프레스', part: '가슴' }, { name: '걷기', part: '유산소', note: '등 운동 직후' }];
const partApp = await withApp('index.html', (page) => page.evaluate(ws => ws.map(w => inferPartsForEntry(w)), partW));
add('서버: 체중만 잰 날 알림에 undefined·NaN·null 없음, 다음 날 골격근은 마지막 실측과 비교', [3, false, true, true], sv.weightOnly);
add('서버: 인박스 파일을 못 옮겨도 알림 1번·다시 반영 안 함, 나중에 옮김', [1, 1, 1], sv.move);
add('서버: 이름에 <, &가 있어도 텔레그램 서식이 깨지지 않음', [4, 0], sv.html);
add('서버: 업로드 날짜 확인(시각 붙음·13월·2/30은 막고 윤년 2/29는 통과)', [0, 1, 1, 1, 0], sv.dates);
add('서버: 시간 초과로 밀린 날 점수를 다음 저장 때 계산(먼저 낮음 → 뒤에 높음)', [true, true], [sv.score[0] < 20, sv.score[1] > sv.score[0]]);
add('서버: 같은 걸음을 다시 받으면 수정 시각 그대로(앱에서 지운 걸음이 안 살아남)', [8000, 'old'], sv.steps);
add('서버: 두 기기 동시 저장 — 늦게 온 옛 값은 새 값을 못 덮고, 새 운동·새 수정은 저장', [1900, [40, 0], 2000], sv.stale);
add('서버: 저녁 요약·점수 다시 계산·어제 확정은 잠금 안에서만 씀', [[0, 0, 0], true, true, 0], sv.lock);
add('서버: 잠금을 기다리는 동안 다른 실행이 쓴 줄을 덮지 않음', [1, 2222, 3], sv.cache);
add('서버: 하루 백업 실패 때 오늘 파일 보존·1분마다 되풀이 안 함·성공하면 1개', [true, 1, 1], sv.backup);
add('서버: 운동 삭제가 실패하면 다음 저장 때 다시 지움(지운 줄 백업)', [1, 0, 1], sv.del);
add('운동 부위 추정: 앱 = 서버(보조운동·"하체 없음" 문구 제외)', [[], [], ['가슴'], ['가슴'], []], partApp);
add('운동 부위 추정: 서버 값', partApp, partW.map(w => [...loadGas('gas/Code.gs').inferPartsForEntry_(w)]));

// ㉓ 버그 총점검 3차(2026-12-31-e) — 화면 계산: 빈 값·체중만 잰 날·입력칸에 없는 값
const s23 = await withApp('index.html', (page) => page.evaluate(async () => {
  const out = {}, D = n => { const d = new Date(); d.setDate(d.getDate() - n); return toLocalISO(d); }, main = () => document.querySelector('main').innerText;
  window.confirm = () => true; window.alert = () => {}; window.fetch = async () => new Response('{}');
  const reset = () => { ['inbody', 'workouts', 'meals', 'steps', 'waist', 'sideEffects'].forEach(k => state[k] = []); editingCell = null; };
  const only = { muscle: null, fat: null, fatPct: null, bmr: null };
  const ib = (n, from) => Array.from({ length: n }, (_, i) => ({ date: D(n - 1 - i), weight: 70, muscle: 32, fat: 14, fatPct: 20, bmr: 1580, ...(i >= from ? only : {}) }));
  reset(); state.inbody = ib(20, 11);
  const g = computeFatGoalStatus(sortedInbody()); out.only9 = [g.ma7Last, g.goals.every(x => x.ma7Done === (20 <= x.pct))];
  reset(); state.inbody = ib(3, 0);
  out.first = ['dashboard', 'change', 'goal'].map(t => { setTab(t); return /오류가 발생|NaN|null/.test(main()); });
  reset(); state.meals = [{ date: D(8), calories: 2000, protein: 150 }, { date: D(9), calories: null, protein: null, creatine: 3 }];
  setTab('log'); out.blankMeal = [/null/.test(main() + dayRow(D(9), null, [], state.meals[1], null)), /목표 미달/.test(dayRow(D(9), null, [], state.meals[1], null))];
  reset(); state.workouts = [{ id: 'a', date: D(1), name: '걷기', part: '유산소', durationMin: 40 }]; state.steps = [{ date: D(1), steps: 8000 }, { date: D(2), steps: null }];
  setTab('workout'); out.steps = [/오류가 발생/.test(main()), /8,000/.test(main())];
  out.gym = ['5,000kg', '5000', 5000, '', '0kg'].map(volume => isGymDay_({ part: '하체', volume }));
  reset(); state.inbody = ib(3, 9); const cell = (f, v) => { editingCell = { table: 'inbody', date: D(0), field: f }; saveEditCell('inbody', D(0), f, v); return state.inbody[2][f]; };
  out.cell = [cell('weight', ''), cell('weight', '-5'), cell('weight', '70.4'), cell('muscle', '')];
  reset(); state.workouts = [{ id: 'a', date: D(1), name: '랫풀다운', part: '등', volume: '900kg', exercises: [{ name: '랫풀다운', part: '등', sets: 3, reps: 10, weight: 30, rir: 2 }] }];
  editWorkoutById('a'); modalState.form.note = 'x'; saveRecord(); out.flat = state.workouts[0].exercises[0].rir;
  modalState.workoutJsonText = JSON.stringify({ date: D(2), name: '스쿼트', part: '하체', exercises: [{ name: '스쿼트', sets: [{ weight: 60, reps: 10 }] }] });
  const old = document.getElementById('workout-json-input'); if (old) old.remove(); importWorkoutJSON(); out.json = (state.workouts[1].exercises || []).length;
  return out;
}));
add('화면: 체중만 9번 이어 재도 체지방률 7번 평균은 마지막 실측 평균(0%·목표 달성으로 안 읽힘)', [20, true], s23.only9);
add('화면: 체중만 있는 새 기기에서도 홈·변화·목표가 열림', [false, false, false], s23.first);
add('화면: 크레아틴만 적은 날에 null·목표 미달이 안 붙음', [false, false], s23.blankMeal);
add('화면: 걸음 칸이 빈 줄이 있어도 운동 화면이 열림', [false, true], s23.steps);
add('근력일: 볼륨 "5,000kg"도 서버와 같이 근력으로 셈', [true, true, true, false, false], s23.gym);
add('표 직접 수정: 체중 비우기·0 이하는 저장 안 함, 다른 칸 비우기는 됨', [70, 70, 70.4, null], s23.cell);
add('운동 수정·붙여넣기: 입력칸에 없는 값(rir)·세트 기록 유지', [2, 1], [s23.flat, s23.json]);

// ㉔ 2026-12-31-f 잠·심박 그래프, 매달리기 초시계, 창 움직임·저장 ✓. 전부 가짜 예시.
const s24 = await withApp('index.html', page => page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), n = q => document.querySelectorAll(q).length, out = {};
  const rows = sleepRows_([['2027-01-05', 300, 52], ['2027-01-01', 420, 50], ['2027-01-02', 480, null], ['2027-01-04', 360, 54], ['깨진 줄'], null]);
  out.rows = [rows.map(r => r.min), rows.map(r => r.minMA), rows.map(r => r.hrMA)];
  out.empty = [sleepRows_(null).length, /NaN|undefined|Infinity/.test(sleepCards_()), sleepDur_(419.6), sleepDur_(400)];
  out.slot = [[{ sec: 30 }, { sec: '' }], [{ sec: 30 }], Array(6).fill({ sec: 9 })].map(hangSlot_);
  state.workouts = []; state.tab = 'workout'; render();
  auxSheet_(); auxSet_(0, 'reps', '7'); hangTimerOpen_(); hangTimerStop_(); const early = [!!hangTimer_, auxDraft_.hangs[0].sec];
  hangTimer_.start = Date.now() - 41500; hangTimerStop_(); hangTimerOpen_(); history.back(); await wait(150);
  out.timer = [early, auxDraft_.hangs.map(h => h.sec), auxDraft_.sets[0].reps, n('.hang-timer'), n('.ux-sheet')];
  auxSave_(); clearTimeout(saveSyncTimer_); out.saved = [auxDaily_()[0].hangs, n('.save-note'), n('.ux-sheet')]; await wait(400); out.gone = n('.ux-out');
  openModal('meal'); const moving = document.querySelector('.modal').getAnimations().length; setKind('workout'); out.modal = [moving, document.querySelector('.modal').getAnimations().length];
  closeModal(); const closing = [n('.modal-backdrop'), n('.modal-out')]; openModal('meal'); out.reopen = [closing, n('.modal-backdrop'), n('.modal-out')]; closeModal(); await wait(400); out.left = n('.modal-out');
  document.querySelectorAll('.save-note').forEach(x => x.remove()); const real = Storage.prototype.setItem; window.alert = () => {};
  Storage.prototype.setItem = () => { throw new Error('가득 참'); }; openModal('meal'); modalState.form.calories = '1500'; saveRecord(); clearTimeout(saveSyncTimer_); Storage.prototype.setItem = real; out.full = n('.save-note');
  return out;
}));
add('잠 그래프: 빈 밤은 빈칸, 7일 평균은 3밤 이상일 때만(심박 따로)', [[420, 480, null, 360, 300], [null, null, null, 420, 390], [null, null, null, null, 52]], s24.rows);
add('잠 그래프: 기록이 없어도 열림 / 7시간·6시간 40분 표기', [0, false, '7시간', '6시간 40분'], s24.empty);
add('초시계: 첫 빈 칸 → 새 칸 → 다 찼으면 없음', [1, 1, -1], s24.slot);
add('초시계: 준비 중 누르면 무시, 41.5초 → 41초, 뒤로 가기는 초시계만 닫고 적던 값 유지', [[true, ''], [41, ''], '7', 0, 1], s24.timer);
add('초시계로 적은 초가 저장되고 ✓ 표시, 창은 내려간 뒤 사라짐', [[[41], 1, 0], 0], [s24.saved, s24.gone]);
add('입력 창: 열 때만 움직이고 종류를 바꿀 땐 그대로, 닫자마자 다시 열어도 하나', [[1, 0], [[0, 1], 1, 0], 0], [s24.modal, s24.reopen, s24.left]);
add('저장공간이 가득 차 저장 못 하면 ✓를 띄우지 않음', 0, s24.full);

// ㉕ 앱에서 지운 식단·인바디·걸음은 서버 점수에서도 뺌(Code.gs 2027-01-01a, 정희님 결정). 시트 줄은 그대로.
{
  const f = fakeServer(), T = m => new Date(Date.now() - m * 60000).toISOString(), d = f.day(8), e = f.day(9);
  const score = x => { const r = f.rows('DailyScore').find(r => r.date === x); return r ? r.score : null; };
  const week = x => { const g = f.run(), r = f.rows('WeeklyScore').find(r => r.date === g.wsWeekStart_(x)); return r ? [r.recordDays, r.avgKcal] : null; };
  const ib = (n, o) => ({ date: f.day(n), weight: 70, muscle: 32, fat: 14, fatPct: 20, bmr: 1580, updatedAt: T(100), ...o });
  f.post({ inbody: [ib(20), ib(10, { fat: 34 })], meals: [d, e].map(x => ({ date: x, calories: 2000, protein: 150, creatine: 6, updatedAt: T(100) })), deletedIds: {} });
  const s0 = score(d), w0 = week(d);
  const live = k => f.run().readLive_(f.ss, k).length;
  f.post({ deletedIds: { meals: { [d]: T(50) } } });
  const del = [s0 !== null, score(d), score(e) !== null, w0[0] - (week(d) ? week(d)[0] : 0), f.rows('Meals').length, live('meals')];
  f.post({ meals: [{ date: d, calories: 1800, protein: 150, updatedAt: T(10).replace(/Z$/, '+00:00') }], deletedIds: { meals: { [d]: T(50) } } });
  const back = [score(d) !== null, week(d)[0] === w0[0], live('meals')];
  add('서버: 앱에서 지운 식단은 하루·주간 점수에서 빠지고 시트 줄은 남음', [true, null, true, 1, 2, 1], del);
  add('서버: 지운 날짜에 다시 저장한 식단은 다시 셈', [true, true, 2], back);
  // 인바디: 지운 측정의 기초대사가 뒤 날짜 목표에서 빠짐
  const target = () => { const x = f.rows('DailyScore').find(r => r.date === e).detail; return (typeof x === 'string' ? JSON.parse(x) : x).calTarget; };
  const t0 = JSON.stringify(target()); f.post({ deletedIds: { inbody: { [f.day(10)]: T(5) } } }); const t1 = JSON.stringify(target());
  const h = fakeServer(); h.post({ inbody: [ib(20)], meals: [{ date: e, calories: 2000, protein: 150, updatedAt: T(100) }] });
  const clean = h.rows('DailyScore').find(r => r.date === e), cx = typeof clean.detail === 'string' ? JSON.parse(clean.detail) : clean.detail;
  add('서버: 지운 인바디의 기초대사는 뒤 날짜 점수에서도 빠짐(없던 것과 같음)', [true, JSON.stringify(cx.calTarget), 2], [t0 !== t1, t1, f.rows('InBody').length]);
  // 걸음, 예전에 이미 지워 둔 표시
  f.post({ steps: [{ date: d, steps: 5000, updatedAt: T(100) }], deletedIds: { steps: { [d]: T(5) } } });
  const k = fakeServer(); k.post({ inbody: [ib(20)], meals: [{ date: d, calories: 2000, protein: 150, updatedAt: T(100) }] });
  k.run().setMeta_(k.ss, 'deletedIds', JSON.stringify({ meals: { [d]: T(50) } })); const had = k.rows('DailyScore').some(r => r.date === d);
  const slow = k.run(); slow.overBudget_ = () => true; slow.applyIncoming_(k.ss, { deletedIds: { meals: { [d]: T(50) } } }, { fromApp: true });
  k.post({ deletedIds: { meals: { [d]: T(50) } } });
  add('서버: 지운 걸음은 월 계산에서 빠짐 / 예전에 지워 둔 날짜도 (시간 초과로 밀려도) 한 번 다시 계산', [1, 0, true, false], [f.rows('Steps').length, live('steps'), had, k.rows('DailyScore').some(r => r.date === d)]);
}

// ㉖ 주간 칼로리 목표의 운동 가산: 서버도 앱처럼 보조운동을 뺌(Code.gs 2027-01-01b, 정희님 결정)
{
  const ws = [{ date: '2027-01-04', name: '골프', part: '유산소', calories: 2000 }, { date: '2027-01-06', name: '하체', part: '하체', calories: '650' }, { date: '2027-01-07', name: '턱걸이', part: ' 보조운동', calories: 700 }, { date: '2027-01-11', name: '다음 주', part: '유산소', calories: 900 }];
  const pick = k => [k.eat, k.add, k.mid, k.low, k.high];
  const app = await withApp('index.html', (page) => page.evaluate(ws => { state.workouts = ws; const k = kcalWeekTarget_('2027-01-08'); return [k.eat, k.add, k.mid, k.low, k.high]; }, ws));
  const g = loadGas('gas/Code.gs'), none = ws.filter(w => !/보조/.test(w.part));
  const meals = ['2027-01-04', '2027-01-05'].map(date => ({ date, calories: 2250, protein: 150 }));
  const wk = a => { const r = g.computeWeeklyScore_('2027-01-04', a, meals, '2027-01-12'); return [r.score, r.parts.calories, r.counts.kcalTarget]; };
  // 손계산: 2,000 + 650 = 2,650 → (2,650 − 2,300) × 0.6 ÷ 7 = 30 → 2,080(1,930~2,230)
  add('주간 칼로리 목표: 보조운동 700kcal은 가산에서 빠짐(서버)', [2650, 30, 2080, 1930, 2230], pick(g.kcalWeekTargetFrom_(ws, '2027-01-08')));
  add('주간 칼로리 목표: 앱 = 서버 / 보조운동이 있어도 주간 점수의 칼로리·목표가 없을 때와 같음', [[2650, 30, 2080, 1930, 2230], wk(none)], [app, wk(ws)]);
}

// ㉗ 실제 기록 대조에서 나온 4건(앱 2027-01-01-c / Code.gs 2027-01-01c, 정희님 결정)
{
  // 근력 공백: 6일 전 종목 있는 근력, 2일 전 종목 없는 '근력운동' 69분 → 안내 없음. 보조운동·유산소만 있으면 6일째
  const mk = f => [{ date: f.day(6), name: '벤치프레스', part: '가슴', durationMin: 50 }, { date: f.day(1), name: '친업', part: '보조운동', durationMin: 40 }, { date: f.day(1), name: '걷기', part: '유산소', durationMin: 40 }];
  const gym = f => ({ date: f.day(2), name: '근력운동', part: '근력', durationMin: 69 });
  const srv = extra => { const f = fakeServer(); f.post({ workouts: mk(f).concat(extra ? [gym(f)] : []) }); f.msgs.length = 0; f.run().checkDailyReminders(); return f.msgs.filter(m => /저항운동이 6일째/.test(m)).length; };
  const f0 = fakeServer();
  const app = await withApp('index.html', (page) => page.evaluate(([a, b]) => [a, a.concat([b])].map(ws => { state.workouts = ws; return checkReminders().filter(r => /저항운동이 6일째/.test(r.title)).length; }), [mk(f0), gym(f0)]));
  add('근력 공백 안내: 종목 없는 근력운동도 셈, 보조운동·유산소는 안 셈(앱 = 서버)', [[1, 0], [1, 0]], [app, [srv(false), srv(true)]]);
  // 비교표: 3.74km·38분 기록은 12분·0.87km가 아니라 쉬었다 걸은 82분·3.75km와 짝. 거리가 다르면 예전처럼 시간으로
  const c = (d, km, n) => ({ date: '2027-01-05', name: n, kind: 'cardio', durationMin: d, distanceKm: km, avgHR: 100 });
  const cmp = (ex, hc) => gas.hcCompare_({}, {}, ex, hc, '2027-01-05', '2027-01-05', '2027-01-06').workouts.map(r => r.slice(1, 5));
  add('워치 비교표: 거리가 같은 운동을 먼저 짝지음, 거리가 다르면 시간으로', [[['가', '긴', 44, 0.01], ['', '짧은', '', '']], [['가', '짧은', 2, 1]]],
    [cmp([c(38, 3.74, '가')], [c(12, 0.87, '짧은'), c(82, 3.75, '긴')]), cmp([c(10, 2, '가')], [c(12, 3, '짧은')])]);
  // 하루 거리: 이틀 전 거리가 시작 시각만 밀려 여러 번 와도 한 줄, 큰 값 유지. 시각 하나짜리·고유번호 줄은 그대로
  const f = fakeServer(), dist = (s, m) => ({ timestamp: '2027-01-07T00:30:00+09:00', distance: [{ meters: m, start_time: s, end_time: '2027-01-06T00:00:00+09:00' }] });
  [['2027-01-05T00:00:00+09:00', 2200], ['2027-01-05T00:04:01+09:00', 2200], ['2027-01-05T21:12:40+09:00', 780]].forEach(([s, m]) => f.run().hcApply_(f.ss, dist(s, m), '2027-01-07T00:30:00+09:00'));
  add('워치: 잘린 날 거리가 여러 번 와도 날짜당 한 줄', [['distance|2027-01-05T00:00:00+09:00', '2027-01-05T00:00:00+09:00', 2.2]], f.rows('HC_Other').map(r => [r.hcId, r.time, r.value]));
  // 한 번만 정리: 겹친 줄 3 → 1, 체중 줄 유지, 빠진 하루 점수가 생기고, 두 번째 실행은 아무것도 안 씀
  const g = fakeServer(), old = (t, v) => ['2027-01-05', 'distance', '거리', t, '2027-01-06T00:00:00+09:00', v, 'km', '{}', 'distance|' + t, '', ''];
  g.post({ inbody: [{ date: '2026-12-20', weight: 70, muscle: 32, fat: 14, fatPct: 20, bmr: 1580 }], meals: [{ date: '2026-12-22', calories: 2000, protein: 150 }] });
  g.run().hcApply_(g.ss, { weight: [{ kilograms: 70, time: '2027-01-05T07:00:00+09:00', metadata: { id: 'w1' } }] }, '');
  g.sheets.HC_Other.v.push(old('2027-01-05T00:04:01+09:00', 2.2), old('2027-01-05T00:00:00+09:00', 2.2), old('2027-01-05T21:12:40+09:00', 0.78));
  g.sheets.DailyScore.v = g.sheets.DailyScore.v.slice(0, 1); g.props.HC_COMPARE_DATE = 'x';
  g.watchLock = true; g.run().fixOnce0101_(g.ss); const r1 = [g.rows('HC_Other').map(r => r.hcId), g.rows('DailyScore').map(r => r.date), 'HC_COMPARE_DATE' in g.props, g.unlockedWrites];
  const l = g.sheets.HC_Other.v.length; g.sheets.HC_Other.v.push(old('2027-01-05T00:09:00+09:00', 2.2)); g.run().fixOnce0101_(g.ss);
  add('서버 1번 정리: 겹친 거리 줄·빠진 하루 점수(잠금 안에서, 두 번째부터는 안 함)', [[['distance|2027-01-05T00:00:00+09:00', 'w1'], ['2026-12-22'], false, 0], 1], [[r1[0].slice().sort(), ...r1.slice(1)], g.sheets.HC_Other.v.length - l]);
}

// ㉘ 운동 이름 바꾸기 뒤 중복 행(Code.gs 2027-01-01d). 실제 doPost·processInbox_ + 앱의 실제 병합 함수, 가짜 예시
{
  const OLD = '근력운동', NEW = '등,가슴 기구 운동', f = fakeServer(), d = f.day(2), T = m => new Date(Date.now() - m * 60000).toISOString();
  const names = () => f.rows('Workouts').map(w => w.name);
  const marks = () => JSON.parse(f.rows('Meta').find(r => r.key === 'deletedIds')?.value || '{}').workouts || {};
  const old = { id: 'w1', date: d, name: OLD, part: '근력', durationMin: 60, updatedAt: T(60) };
  f.post({ workouts: [old], deletedIds: { workouts: {} } });
  f.put('r.json', { workouts: [{ date: d, name: NEW, renameFrom: OLD, part: '근력', durationMin: 60 }] }); f.run().processInbox_(f.ss);
  const renamed = [names(), Object.keys(marks())];
  // 이름 바꾸기 전에 받아 둔 앱이 옛 기록을 그대로 보냄(삭제 표시 없음)
  f.post({ workouts: [old], deletedIds: { workouts: {} } });
  const stale = [names(), Object.keys(marks())];
  // 그다음 정상 동기화: 앱이 받아서 병합한 뒤 보냄
  const got = JSON.parse(f.run().doGet({ parameter: {} }).text);
  const app = await withApp('index.html', (page) => page.evaluate(([local, g]) => {
    const del = JSON.parse(g.deletedIds).workouts;
    const merged = mergeWorkoutsByDate_(local, g.workouts, del, 'name');
    return { workouts: merged, deletedIds: { workouts: del } };
  }, [[old], got]));
  f.post(app);
  add('이름 바꾸기: 옛 이름에 삭제 표시, 옛 기록을 가진 앱이 동기화해도 한 줄', [[[NEW], ['k:' + d + '|' + OLD]], [[NEW], ['k:' + d + '|' + OLD]], [NEW], [NEW]],
    [renamed, stale, app.workouts.map(w => w.name), names()]);
  // 삭제 → 다시 저장(표시 풀림) → 다시 삭제(줄 지워짐)
  const k = 'k:' + d + '|' + NEW, rec = t => ({ id: 'w2', date: d, name: NEW, part: '근력', durationMin: 60, updatedAt: t });
  f.post({ deletedIds: { workouts: { [k]: T(-1) } } }); const a = names(); // T(-n) = 지금부터 n분 뒤
  f.post({ workouts: [rec(T(-2))], deletedIds: { workouts: {} } }); const b = [names(), k in marks()];
  f.post({ deletedIds: { workouts: { [k]: T(30) } } }); const c = names(); // 다른 기기의 옛 표시: 다시 저장한 줄은 남음
  f.post({ deletedIds: { workouts: { [k]: T(-3) } } });
  add('삭제 표시: 다시 저장하면 풀리고, 옛 표시는 새 줄을 안 지우고, 새로 지우면 지워짐', [[], [[NEW], false], [NEW], []], [a, b, c, names()]);
}

report(results);
