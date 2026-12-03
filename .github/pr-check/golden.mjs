/**
 * 바디리컴포지션 계산 기준값 테스트(N1, 2026-12-03). 공개 저장소라 데이터는 전부 가짜 예시(2027-01 주).
 * 기댓값은 손계산(아래 주석). 점수 공식이 바뀌어 기댓값이 달라지면, 손계산을 다시 한 뒤 이 파일의 기댓값도 같이 고친다.
 * 지키는 것: ① 서버 computeWeeklyScore_ 주간 점수 ② 홈트 운동일·단계(2026-11-30 규칙) 서버·앱 일치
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

report(results);
