/**
 * 바디리컴포지션 계산 기준값 테스트(N1, 2026-12-03). 공개 저장소라 데이터는 전부 가짜 예시(2027-01 주).
 * 기댓값은 손계산(아래 주석). 점수 공식이 바뀌어 기댓값이 달라지면, 손계산을 다시 한 뒤 이 파일의 기댓값도 같이 고친다.
 * 지키는 것: ① 서버 computeWeeklyScore_ 주간 점수 ② 홈트 운동일·단계(2026-11-30 규칙) 서버·앱 일치
 *            ④ 인바디 앱 캡처 읽기(숫자·날짜·유형 뽑기와 검산, 2026-12-05-c / 나머지 항목·저장 규칙 2026-12-05-f)
 *            ⑤ 식단 '내 음식' 빠른 추가: 구성 항목 더하기·하루 합계 다시 계산·빼기(2026-12-05-e)
 *            ③ 같은 주에 대해 앱(flexWeekStats_)과 서버의 근력·인정 유산소 횟수 일치(반복되던 "앱·서버 점수 다름" 재발 방지)
 */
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
   유산소: 인클라인 40분 ✓, 사이클 30분 ✓, 걷기 30분·1.5km(3km/h<4.0) ✗ ⇒ 2회 → 2/3×20 = 13.33 → 13.3
   단백질: 120g 이상 4일(130·125·140·120) → 4/5×20 = 16
   기록: 6일 → 6/6×10 = 10
   칼로리: 운동 합계 800+900+700+300+150+150 = 3,000 → 가산 round((3000−2300)×0.6/7) = 60 → 목표 2,110(1,960~2,260)
           평균 (1800+1900+1800+1900+1850+1850)/6 = 1,850 → 부족 110 → 20×(1−110/300) = 12.67 → 12.7
   합계 22.5+13.3+16+10+12.7 = 74.5 */
const EXPECT_WEEK = { score: 74.5, parts: { strength: 22.5, cardio: 13.3, protein: 16, record: 10, calories: 12.7 }, strengthDays: 1.5, cardioDays: 2, avgKcal: 1850, kcalTarget: 2110 };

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

// ④ 인바디 앱 캡처 읽기(2026-12-05-c) — 글자 읽기 결과(가짜 예시, 실제 잡음 모양: 단위 kg가 숫자로 붙음·띄어쓰기 깨짐)에서
//    숫자·날짜·유형을 바르게 뽑는지, 검산이 오독을 잡는지.
/* 손계산: 체지방률 20.1÷80.2×100 = 25.06 ≈ 25.1 ✓ / 기초대사량 370+21.6×(80.2−20.1)=1668.2 ≈ 1668 ✓
   직전(01-08) 80.0·33.9·20.0 → 제지방 비율 33.9/60.0=0.5650, 지금 34.0/60.1=0.5657(차이 0.0007 ≤ 0.008) ✓
   오독 1: 기초대사 1608 → |1668.2−1608|=60 > 4 ⇒ bmr 경고 / 오독 2: 골격근 37.0 → +3.1kg·비율 0.616 ⇒ muscle 경고 2개
   (2026-12-05-f) 근육량 56.8 → 80.2−20.1−56.8 = 3.3(2~5 안) ✓ / BMI: 직전 80.0kg·26.1 → 키² 3.0651 → 80.2÷3.0651 = 26.17 ≈ 26.2 ✓
   오독 3: BMI 27.5 → 1.33 차이 > 0.2 ⇒ bmi 경고 / 오독 4: 근육량 60.0 → 0.1(2 미만) ⇒ muscleMass 경고
   나머지 항목이 없는 옛 캡처(위쪽만) → 점수·BMI·복부지방률·내장지방·다리근육·근육량·체형좌표·신체균형 3칸을 확인할 칸으로(바로 등록 안 함) */
const OCR_TXT = ['< 27.01.09( 토 )07:12 때', '인 바 디 점수 _ 80', '골 격 근 ' + "'" + ' 지 방 분석', '체중', '80.218 - ㅡ =', '+0.2 표 준 이하',
  '골 격 근 량', '34.018 ㅡ 62', '체 지 방 량', '20.18 222', '표 준 체중 일 반 형 (| 자 )', '체 지 방 률', '25.1% >>==', '기 초 대사량', '16681', '+4'].join('\n');
const OCR_TXT_FULL = OCR_TXT + '\n' + ['BMI', '26.2 kg/m2', '복 부 지방 률', '0.92', '내장 지방 레벨', '9Lv', '0', '다리 근육 레벨', '6 Lv', '-1',
  '체 형 좌표', '경도 비만', '상체 좌우', '균형', '하체 좌우', '약간 불균형', '상체 하체', '균형', '체 성분 분석', '근육량', '56.8kg', '+0.3'].join('\n');
const ocr = await withApp('index.html', page => page.evaluate(([T, TF]) => {
  const r = ibOcrParse_(TF, '2027-01-09');
  const prev = { date: '2027-01-08', weight: 80.0, muscle: 33.9, fat: 20.0, bmi: 26.1 };
  const fields = x => ibOcrCheck_(x, prev, false).map(i => i.f);
  // 저장 규칙: 입력창 값이 기존 유형을 이김(예전엔 못 바꿨음) / 입력창에 없던 키는 기존 값 유지 / 빈 칸은 null
  const old = { date: '2027-01-08', bodyType: 'C', bmi: 26.1, balance: { upper: '균형' } };
  const save = [ibFormExtrasToRec_({ bodyType: 'I', bmi: '' }, {}, old), ibFormExtrasToRec_({}, {}, old)].map(x => [x.bodyType, x.bmi, x.balance && x.balance.upper]);
  return { r, ok: fields(r), bmrBad: fields(Object.assign({}, r, { bmr: 1608 })), musBad: fields(Object.assign({}, r, { muscle: 37.0 })),
           bmiBad: fields(Object.assign({}, r, { bmi: 27.5 })), mmBad: fields(Object.assign({}, r, { muscleMass: 60.0 })),
           topOnly: fields(ibOcrParse_(T, '2027-01-09')), save,
           noDate: ibOcrParse_(T.replace('27.01.09', '27.19.09'), '2027-01-09').date, future: ibOcrParse_(T, '2027-01-08').date };
}, [OCR_TXT, OCR_TXT_FULL]));
add('캡처 읽기: 날짜·숫자 6칸·유형·나머지 항목', { date: '2027-01-09', weight: 80.2, muscle: 34.0, fat: 20.1, fatPct: 25.1, bmr: 1668, bodyType: 'I',
  inbodyScore: 80, bmi: 26.2, whr: 0.92, visceral: 9, legLevel: 6, muscleMass: 56.8, bodyShape: '경도비만', balance: { upper: '균형', lower: '약간 불균형', upDown: '균형' } }, ocr.r);
add('캡처 읽기: BMI 오독은 막음', ['bmi'], ocr.bmiBad);
add('캡처 읽기: 근육량 오독은 막음', ['muscleMass'], ocr.mmBad);
add('캡처 읽기: 위쪽만 읽힌 캡처는 나머지 칸 확인', ['bmi', 'whr', 'visceral', 'legLevel', 'muscleMass', 'bodyShape', 'balUpper', 'balLower', 'balUpDown'], ocr.topOnly);
add('인바디 저장: 유형 바꾸기·빈 칸 null·없는 키는 유지', [['I', null, '균형'], ['C', 26.1, '균형']], ocr.save);
add('캡처 읽기: 검산 모두 맞음(바로 등록)', [], ocr.ok);
add('캡처 읽기: 기초대사 오독은 막음', ['bmr'], ocr.bmrBad);
add('캡처 읽기: 골격근 오독은 막음', ['muscle', 'muscle'], ocr.musBad);
add('캡처 읽기: 날짜 이상·미래면 비움', [null, null], [ocr.noDate, ocr.future]);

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

report(results);
