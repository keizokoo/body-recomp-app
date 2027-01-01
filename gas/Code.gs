/**
 * 바디 리컴포지션 앱 - 클라우드 동기화 백엔드
 *
 * [2026-11-30 수정] 홈트 운동일 인정 조건 강화(정희님 확정): 기존 wsHomeWeek_의 "서로 다른 2일 이상"을
 *    "그날 유효 세트가 WS_HOME_DAY_MIN_SETS_(3) 이상인 날이 2일 이상"으로 바꿈 — 하루에 몰아서 채우고
 *    다른 날 1세트만 해도 2일로 인정되던 허점 차단. 유효 세트 정의(5회↑·RIR 0~4)·단계 값(6세트=0.5회,
 *    12세트=1회)·홈트 상한 1회·전체 상한 2회·PT·헬스장 기존 규칙은 그대로. 앱 index.html 2026-11-30-a·
 *    스킬 calc.py와 짝. 최근 8주 실제 기록(Google 시트 Workouts) 점검 결과 이번 변경으로 점수가 내려가는
 *    주는 없음(11/16~22주 홈트 6세트·0.5회 그대로).
 * [2026-11-22e 수정] WeeklyScore 시트의 weekEnd가 대시보드에 하루 전(예: 11/22주인데 "~11/21")으로
 *    보이던 원인 확인·수정(점수 계산·시트 구조 변경 없음). weekEnd는 서버에서 항상 "yyyy-MM-dd" 문자열로
 *    만들지만, 시트에 쓰면 날짜 칼럼으로 자동 인식돼 Date로 저장되고, 다음에 읽을 때 그 Date를 그대로
 *    JSON으로 보내면 UTC로 변환되며 전날 15:00(한국 시간 자정의 UTC 환산)이 돼 앱이 날짜 앞 10글자만
 *    자르면 하루 전으로 보였다. rowsToObjects_가 "date" 칼럼만 Date→문자열로 되돌리던 것을 "weekEnd"도
 *    같이 되돌리게 일반화(DATE_ONLY_COLS_). 앱 index.html 2026-11-22-d와 짝.
 * [2026-11-22c 수정] 주간 근력 점수: 홈트(맨몸·밴드·턱걸이 등)만 새 기준(유효 세트 + 운동일 + 단계 인정)으로
 *    판정, PT·헬스장은 기존 규칙 그대로(과거 점수 안 바뀜 — 세트별 RIR을 쓴 적이 없어서). 바뀐 곳:
 *    SHEETS.workouts.cols에 place(home/gym/pt, 선택값) 추가 · wsIsHomeTierEntry_·wsEntryHasAnyRir_ 신설(홈트
 *    판정: place 명시값 우선, 없으면 세트별 RIR 실제 기록 여부로 판단) · wsPullValidSet_/wsPullValidSets_/
 *    wsPullWeek_ → wsHomeValidSet_/wsHomeValidSetsForEntry_/wsHomeWeek_로 일반화(턱걸이류 이름 제한 삭제,
 *    매달리기는 reps 미기록으로 자동 제외) · 단계안(정희님 확정 2026-11-22): 유효 세트 6개↑·운동일 2일↑=근력
 *    +0.5회, 12개↑=+1회(그 외 0, 홈트 상한 1회·전체 상한 2회는 기존과 동일) · wsIsStrength_는 홈트로 판정된
 *    기록을 "근력일"(기존 하루 1회 규칙)에서 제외해 이중 집계를 막음 · 같은 날 PT·헬스장이 있으면 그 날은
 *    홈트 운동일에서 빠짐(PT만 인정) · computeWeeklyScore_·weeklyScoreRecord_·formatWeeklyScoreBlock_·
 *    WEEKLY_SCORE_VERSION_(옛 주 자동 재계산, 세트별 RIR 없는 과거 주는 숫자 그대로). 앱 index.html
 *    2026-11-22-c·스킬 calc.py와 짝.
 * [2026-11-22 추가] 채팅 분석용 읽기 전용 조회 2종 추가(쓰기·인박스 처리·점수 재계산 없음, 점수 공식·시트 구조 변경 없음).
 *    ①?brief=1&date=YYYY-MM-DD — 인바디 최근 45일(exclude 등 숫자 위주 필드만)·식단·운동 최근 14일(note·items·exercises 제외)·
 *    주간점수 최근 4주 전체를 작은 JSON으로 반환(meta.bytes로 응답 크기 동봉) — 채팅 분석 때 시트 읽기량을 줄이는 용도 — handleBrief_
 *    ②?reports=1 — Drive "바디리컴포지션 리포트" 폴더의 최근 30개 레포트 파일을 날짜별로 묶어 최신 수정본 먼저 반환
 *    (폴더 접근 실패 시 빈 목록 + 사유) — handleReports_. 기존 ReportHistory 시트(aiAnalysis/comprehensiveReport 텍스트 덮어쓰기 이력)와는
 *    목적·내용이 달라 겹치지 않음(그대로 둠).
 *
 * [2026-11-21b 수정] "aiAnalysis-인바디 불일치 감지" 오탐 개선(앱 변경 없음, checkAiAnalysisInbodyGap_만 수정).
 *    실사고(2026-11-21): 인바디를 측정하지 않은 날 분석 글만 올렸는데도 경고가 발송됨 — 분석 글 안 수치가
 *    전부 직전 날짜 값을 인용한 것이었음. 이제 분석 글에서 라벨 붙은 수치(체중/골격근량/체지방량/체지방률,
 *    "인바디 D/D/Dkg" 표기 포함)만 추출해, ①수치가 하나도 없으면(식단·운동만 쓴 날) 경고 안 함
 *    ②추출 수치가 최근 14일 기존 기록과 오차 범위 안으로 맞으면(=과거 값 인용) 경고 안 함
 *    ③그 외(새 수치 + 그날 구조화 인바디 없음)만 경고. 같은 날 중복 경고 방지(aiGapAlertedDate)는
 *    기존 그대로(2026-11-03 추가). 값 자동보정은 하지 않음(기존 원칙 유지). 알림 문구도 쉬운 말로 교체.
 *    점수 공식·시트 구조·다른 알림은 변경 없음.
 * [2026-11-15 수정] 유산소 인정 판정 보강(앱 2026-11-15-a와 짝): ①걷기 속도 조건 — 2026-11-16 이후 걷기·산책·러닝머신은 평균속도 4.0km/h 이상 또는 분당 100보 이상
 *    (인클라인·골프·사이클은 제외, 속도 칸이 없으면 인정 유지) ②cardioCreditInfo_가 미인정 사유를 돌려줌 ③채팅 업로드 알림에 유산소 빈 칸·기준 미달 경고 한 줄.
 *    2026-11-15 이전 주의 점수는 바뀌지 않는다(주간 점수 버전 그대로).
 * [2026-11-14 수정] 정리(앱 2026-11-14-a와 짝, 동작·점수 공식·시트 구조·응답 필드 변경 없음): 쓰이지 않는 함수 2개(옛 하루 점수 구간 계산·하루 점수 블록 문구) 삭제,
 *    이 머리말의 2026-11-03 이전 변경 기록을 걷어냄(전체 기록은 GitHub 저장소 이력에 있음). 서버 코드는 저장소 gas/Code.gs가 원본이며 main 병합 시 자동 배포된다.
 *
 * [2026-11-11b 수정] 추가 속도 개선(2026-11-11 배포 후 실측: 시트 하나 읽는 데 0.3~1.3초 — 데이터 양보다 시트 API 호출 횟수가 시간을 좌우함. 앱 2026-11-11-a와 짝, 점수 공식·시트 구조·응답 필드는 그대로).
 *    ①시트 헤더 확인(getLastColumn+헤더 읽기 2회)을 배포 버전당 한 번만 하고 캐시(CacheService)로 건너뜀 — getOrCreateSheet_ (시트당 호출 약 7→3회)
 *    ②앱이 보낸 본문(POST)은 컬렉션별로 직전에 처리한 본문과 지문이 같으면 그 시트를 읽지도 쓰지도 않음(채팅 업로드·?push 경로는 그대로 항상 처리) — applyIncoming_
 *    ③스크립트 속성은 한 번에 읽고 모아서 한 번에 저장(propGet_/propSet_/propsFlush_), 인박스가 비었으면 processed 폴더 조회 생략 — processInbox_
 *    ④점수 재계산을 건너뛴 저장이면 응답에서 점수 시트 2개 읽기를 생략(앱은 점수가 없으면 기존 값 유지)
 *
 * [2026-11-11 수정] 동기화 속도 개선(앱 2026-11-10-c와 호환, 앱 수정 없음. 점수 공식·시트 구조·응답 필드는 그대로, 응답에 codeVersion·단계별 시간만 추가).
 *    ①한 번의 요청 안에서 같은 시트를 여러 번 읽던 것을 읽기 캐시로 한 번만 읽음(쓰기 직후엔 해당 시트 캐시를 비움) — readSheet_/upsertSheet_
 *    ②날짜·주별 점수를 날짜마다 시트를 읽고 쓰던 것을 한 번에 묶어 저장하고, updatedAt만 다른 행은 다시 쓰지 않음 — refreshDailyScoresForDates_/refreshWeeklyScoresForDates_
 *    ③바뀐 기록이 없고 오늘 이미 점수를 계산했다면(스크립트 속성 scoresRefreshedDay) 점수 재계산을 건너뜀 — applyIncoming_
 *    ④PR 검사는 이미 검사한 운동(날짜|이름|세트 내용 서명 같음, 속성 prSeen)을 건너뜀 — checkAndNotifyExercisePRs_
 *    ⑤전체 조회의 리포트 이력은 시트 전체가 아니라 끝쪽 60행만 읽어 최근 30건을 만듦(앱이 받는 내용 동일), ?days=N 조회는 날짜 열로 대상 행을 먼저 찾아 그 구간만 읽음
 *    ⑥전체 조회 응답의 stageMs에 시트별 누적 소요시간(r-시트이름)을 추가(앱 동기화 배지에 그대로 표시됨. 값은 요청 시작 후 누적 초). 끄려면 STAGE_DETAIL_ = false
 *
 * [2026-11-10 수정] 전체 조회(앱 열기·지금 동기화)가 22초 넘게 걸려 시간 초과되던 문제 개선(앱 2026-11-10-b와 짝, 점수 계산·시트 구조는 그대로).
 *    ①전체 조회에서 인박스를 처리하다 시간이 오래 걸리면(요청 시작 후 9초 경과) 남은 파일은 1분 트리거에 맡기고 먼저 응답 ②드라이브 일시 오류 재시도(2초·4초 대기)는
 *    전체 조회 중에는 하지 않음(트리거가 이미 재시도) ③트리거 점검(ScriptApp.getProjectTriggers)은 6시간에 한 번만 ④가벼운 조회(light)는 앱이 쓰지 않는 ReportHistory를
 *    읽지 않음 ⑤응답에 단계별 소요시간 stageMs를 담고 스크립트 속성 lastGetStages에도 남김(원인 추적용). 파라미터 없는 옛 동작·응답 필드는 그대로.
 *
 * [2026-11-09c 수정] 동기화 속도 개선(앱 index.html 2026-11-09-l과 짝, 점수 계산·시트 구조는 그대로). ①upsertSheet_: 시트를 레코드마다 다시 읽던 것을 한 번만 읽고, 값이 그대로인 행은 쓰지 않고, 새 행은 한 번에 붙임
 *    ②applyIncoming_: 앱이 매번 보내는 최근 14일 전체가 아니라 실제로 바뀐 기록의 날짜 + 오늘만 점수 재계산 ③Meta 읽기 캐시(키마다 시트 전체를 다시 읽던 것)·값이 같으면 쓰지 않음
 *    ④doGet ?light=1(인박스 확인·트리거 점검 생략)·?days=N(최근 N일만) 지원, 응답에 serverMs(서버 소요 ms) 추가. 파라미터가 없으면 예전과 똑같이 동작.
 *
 * [2026-11-09b 수정] 주간 점수 근력 — 턱걸이 인정 규칙 개정(정희님 확정 2026-11-09): 옛 "주 100회" 규칙 폐지. 월~일에 턱걸이(풀업·친업, 밴드 보조 포함)를 '유효 세트'(정상 가동범위 반복 5회 이상 + 세트 종료 RIR 0~4 입력,
 *    시도 횟수가 있으면 정상 반복 이하가 아니어야 함)로 한 날이 2일 이상이고 유효 세트 합계가 6세트 이상이면 근력 +1(최대 1). 실제 근력일이 이미 2회면 더하지 않음(점수 상한 2회). 매달리기·RIR 없는 옛 기록은 불인정.
 *    앱 내부 주간 활동 점수일 뿐 전신 근력운동 1회와 생리학적으로 같다는 뜻이 아님. 바꾼 곳: wsPullValidSet_·wsPullWeek_ 신설(wsPullReps_ 삭제)·computeWeeklyScore_·formatWeeklyScoreBlock_·WEEKLY_SCORE_VERSION_(옛 주 점수 자동 재계산). 앱 index.html 2026-11-09-e와 짝.
 *
 * [2026-11-07d 수정] 앱에서 운동을 삭제하면 서버가 Workouts 시트의 같은 날짜·이름 행도 지운다(applyWorkoutTombstones_). 기존엔 삭제 표시(deletedIds)만 Meta에 저장하고
 *    시트 행은 남겨서, 앱 화면은 맞는데 저녁 요약·주간 점수·운동 칼로리 합계는 삭제한 운동까지 세던 문제(2026-11-07 등 PT 중복 행)를 고침.
 *    안전장치: ①이번 동기화에서 새로 추가된 운동 삭제 표시('k:날짜|이름')만 대상 ②날짜·이름이 정확히 같은 행만 ③한 번에 5행 초과면 지우지 않고 로그만 ④지운 행은 DeletedRows 시트에 백업
 *    ⑤식단·인바디·걸음수·허리둘레는 건드리지 않음 ⑥실패해도 동기화 자체는 정상. 지운 날짜는 하루·주간 점수를 즉시 다시 계산한다. 앱 index.html은 변경 없음.
 *
 * [2026-11-07c 수정] 운동 가산 A안(정희님 확정, 계수 0.6): 칼로리 주 목표 = 2,050 + max(0, 그 주 운동 합계 − 2,300)×0.6÷7, 밴드 ±150. 주간 점수 칼로리 항목·텔레그램·경고가 같은 목표를 쓴다. WeeklyScore 시트에 exerciseKcal·kcalTarget 열 추가(버전 2026-11-07c, 다음 저장 때 자동 재계산).
 *
 * [2026-11-07b 수정] 기준 전면 개정(정희님 지시, 앱 index.html 2026-11-07-b와 짝):
 *    ①칼로리 목표 = 주 평균 고정 2,050kcal(밴드 1,900~2,200) — 기초대사×1.5−550·운동 보정 폐지(computeCalorieTarget_가 인자를 무시하고 고정값 반환)
 *      근거: 6/29~11/2 주간 인바디 변화(체지방×7,700+제지방×1,800kcal/kg)와 식단 평균으로 구한 유지 칼로리 4주 창 9개가 2,117~2,254(평균 약 2,190), 지방 −0.14kg/주 ≈ 하루 −150kcal.
 *    ②탄수 등급(A/B/C) 목표·알림 삭제 ③단백질 기본 140~170→130~160g(설정 저장값은 rule='2026-11-07'인 것만 반영)
 *    ④유산소 인정 = part '유산소' AND (30분 이상 OR 3km 이상), 평균심박 조건 폐지(dsIsQualifyingCardio_·wsIsCardio_ 같은 기준) ⑤주간 점수 칼로리 밴드 1,900~2,200, 버전 2026-11-07b(시트 행 자동 재계산).
 *    DailyScore(옛 하루 점수) 계산식은 그대로 두되 유산소 기준만 위와 같게 맞춤.
 *
 * [2026-11-07 수정] 하루 점수 → 주간 점수(100점, 월~일). WeeklyScore 시트 신설, 저녁 텔레그램은 하루 점수 대신 주간 점수 블록, doGet/doPost 응답에 weeklyScores 추가.
 *    근력: PT·기록 없는 세션도 30분 이상이면 1회(볼륨·종목 불필요) 주 2회 만점 30점 / 유산소: 20분 이상 지속 주 3회 만점 20점(심박 조건 없음) / 단백질: 120g 이상 주 5일 만점 20점 /
 *    기록: 주 6일 만점 10점 / 칼로리: 주 평균(오늘 진행 중인 날 제외) 1,950~2,200 만점 20점(밖으로 300kcal에서 0). 탄수·기초대사·운동 보정은 쓰지 않음.
 *    DailyScore 계산·시트는 그대로 둠(허브 요약 등 기존 읽기용). 바꾼 곳: SHEETS.weeklyScore, 주간 점수 함수 묶음(wsXxx_), refreshDailyScoresForDates_ 끝, 저녁 요약 블록, doGet/doPost 응답.
 *
 * 설치 방법
 * 1) 새 Google Sheet를 만든다 (예: "바디리컴포지션 동기화")
 * 2) 상단 메뉴 확장 프로그램 > Apps Script 클릭
 * 3) 기본 코드를 지우고 이 파일 전체를 붙여넣기
 * 4) 저장(Ctrl+S) 후 우측 상단 "배포 > 새 배포"
 * 5) 유형: 웹 앱 선택
 *    - 실행 계정: 나
 *    - 액세스 권한: 전체(모든 사용자, Google 계정 없어도 됨) ← 중요
 * 6) 배포 후 나오는 "웹 앱 URL"을 (a) 앱 설정 탭 > 클라우드 동기화에 붙여넣고, (b) 이 채팅에도 한 번 공유해주세요.
 *    URL을 채팅에 공유해주시면, 이후 인바디/식단/운동 사진을 분석할 때 제가 그 자리에서 시트에 바로 반영할 수 있습니다.
 * 7) 처음 배포 시 권한 승인 화면이 뜨면 "고급 > 안전하지 않음으로 이동 > 허용" 진행
 *
 * 이미 이전 버전으로 배포했다면: 코드만 이 내용으로 덮어쓴 뒤
 * "배포 > 배포 관리 > 연필 아이콘 > 버전: 새 버전 > 배포" 로 갱신하면 URL은 그대로 유지됩니다.
 *
 * (2026-07-17 ~ 2026-11-03 변경 기록은 GitHub 저장소 이력 참고)
 *
 * ## 텔레그램 연동 설정 (최초 1회만)
 * 1) 텔레그램 앱에서 @BotFather 검색 > /newbot > 안내에 따라 봇 이름 설정
 *    > 완료되면 Bot Token이 발급됨(예: 123456:ABC-...)
 * 2) 방금 만든 봇을 검색해서 아무 메시지나 한 번 보내기(예: "안녕")
 * 3) 브라우저에서 https://api.telegram.org/bot<위토큰>/getUpdates 접속
 *    > 응답 JSON 안의 "chat":{"id": ...} 의 숫자가 Chat ID
 * 4) Apps Script 편집기 좌측 톱니바퀴(프로젝트 설정) > 스크립트 속성 > "스크립트 속성 추가"
 *    - TELEGRAM_BOT_TOKEN = (1에서 받은 토큰)
 *    - TELEGRAM_CHAT_ID = (3에서 확인한 숫자)
 * 5) 코드 저장 후 "배포 > 배포 관리 > 연필 아이콘 > 새 버전 > 배포"로 갱신
 * 6) [2026-09-18 수정] 예전엔 여기서 "Apps Script 편집기 > 시계 아이콘(트리거) > 트리거 추가"를
 *    사람이 직접 눌러 sendEveningDigest/checkDailyReminders를 등록해야 했지만, 이제는 그럴 필요
 *    없습니다 — 배포 후 앱을 한 번 열거나(=doGet 호출) "지금 동기화"를 한 번만 눌러도
 *    ensureTriggersInstalled_()가 자동으로 3개 트리거(checkInboxTrigger 1분마다,
 *    sendEveningDigest 매일 저녁9시대, checkDailyReminders 매일 오전9시대)를 전부 등록합니다.
 *    이미 등록돼 있으면 중복 생성하지 않고 건너뜁니다(getProjectTriggers()로 핸들러명 기준 확인).
 *    ⚠️ 단, 이 기능은 스크립트가 트리거를 직접 만들 수 있는 권한(script.scriptapp)을 새로
 *    요구하므로, 이번 코드로 새 버전을 배포한 뒤 앱을 처음 열 때 Google 권한 승인 화면이 다시
 *    뜰 수 있습니다 — "고급 > 안전하지 않음으로 이동 > 허용"으로 한 번만 승인해주면 됩니다
 *    (파일 상단 "설치 방법" 7번과 동일한 절차).
 *
 * 동작 방식: Claude가 "body-recomp-inbox"라는 Drive 폴더에 JSON 파일을 올려두면,
 * 앱이 열려서 이 스크립트(doGet)가 호출될 때마다 그 폴더를 확인해 자동으로 시트에 반영하고,
 * 처리된 파일은 같은 폴더 안의 "processed" 하위 폴더로 옮깁니다.
 *
 * 시트가 비어있어도 자동으로 InBody / Workouts / Meals / Steps / Waist / Meta 탭을 만들어줍니다.
 */








// [2026-09-19 추가, 머니트레일 벤치마킹] inbody/workouts/meals/waist에 updatedAt(클라이언트가
// 저장 시각을 ISO 문자열로 기록)을 추가 — 필드(레코드) 단위 타임스탬프 우선 병합용. 기존 시트도
// getOrCreateSheet_가 헤더 끝에 자동으로 컬럼을 보강해주므로 별도 마이그레이션 작업 불필요.
// 기존 행은 이 값이 빈 문자열(=null)이라, 클라이언트 병합 로직은 양쪽 다 값이 있을 때만
// 타임스탬프를 비교하고 없으면 기존처럼 "서버 값 신뢰"로 안전하게 폴백한다.
const CODE_VERSION_ = '2027-01-01d'; // [2027-01-01d] 채팅으로 운동 이름을 바꾸면 옛 이름에 삭제 표시를 남기고, 삭제 표시는 덮지 않고 합쳐 저장, 앱이 다시 보낸 옛 기록은 저장 안 함(두 줄이 되던 문제). 점수 공식·시트 구조·앱 변경 없음
// 이전: const CODE_VERSION_ = '2027-01-01c'; // [2027-01-01c] 실제 기록 대조에서 나온 4건(정희님 결정, 앱 2027-01-01-c와 짝): 근력 공백 알림이 종목 없는 근력 기록도 셈, 워치 비교표는 거리 0.15km 이내를 먼저 짝지음, HC_Other 하루 거리는 날짜당 한 줄(겹친 줄 정리 1번), 빠진 하루 점수 5일 다시 계산 1번. 점수 공식·시트 구조 변경 없음
// 이전: const CODE_VERSION_ = '2027-01-01b'; // [2027-01-01b] 주간 칼로리 목표의 운동 가산에서 보조운동을 뺌(정희님 결정, 앱 kcalWeekTarget_와 같게, 앱 2027-01-01-b와 짝). 가산 공식·기준은 그대로
// 이전: const CODE_VERSION_ = '2027-01-01a'; // [2027-01-01a] 앱에서 지운 식단·인바디·걸음을 점수·월 점검 계산에서 뺌(정희님 결정, 앱 2027-01-01-a와 짝): 시트 줄은 그대로 두고 계산할 때만 거름(readLive_). 이미 지워 둔 날짜는 첫 저장 때 한 번 다시 계산. 점수 공식·시트 구조 변경 없음
// 이전: const CODE_VERSION_ = '2026-12-31a'; // [2026-12-31a] 버그 총점검(서버, 앱 2026-12-31-d와 짝): 늦게 온 옛 값이 새 값을 덮지 않음, 체중만 잰 날 알림, 인박스 반복 반영·알림, 밀린 점수 날짜, 특수문자 알림, 날짜 확인, 걸음 재전송 시각, 점수·다시 계산 쓰기 잠금, 백업 재시도. 점수 공식·시트 구조 변경 없음
// 이전: const CODE_VERSION_ = '2026-12-30a'; // [2026-12-30a] 주간 유산소 점수: 12/28 시작 주부터 인정 시간 합 150분 만점(앱 2026-12-30-a와 짝), WeeklyScore에 cardioMin 열
// 이전: const CODE_VERSION_ = '2026-12-28a'; // [2026-12-28a] 워치 걷기 일시정지: 폰 1분 걸음 기록으로 걸은 시간을 추정해 판정·시간·칼로리에 씀, 3km 이상인데 속도 미달이면 '판정 보류' 텔레그램 1번(앱 2026-12-28-a와 짝)
// 이전: const CODE_VERSION_ = '2026-12-27c'; // [2026-12-27c] 분석 글 속 수치로 보내던 '인바디 수치 확인 필요' 알림 삭제(앱 2026-12-27-m과 짝)
// 이전: const CODE_VERSION_ = '2026-12-27b'; // [2026-12-27b] Claude 분석 갱신 누락 알림·자동 요약 삭제(앱 2026-12-27-k와 짝)
// 이전: const CODE_VERSION_ = '2026-12-27a'; // [2026-12-27a] 워치 유산소 자동 등록: 12/27부터 HC_Workouts의 인정 유산소·골프를 Workouts에 바로 적고 텔레그램 한 줄(hcRegisterCardio_), 나중에 올린 채팅 기록은 같은 줄을 덮음(hcAdoptAuto_). 앱 2026-12-27-d와 짝.
// 이전: const CODE_VERSION_ = '2026-12-26a'; // [2026-12-26a] 분석 누락 시 경고 대신 '[자동 요약]'을 aiAnalysis에 저장(저장 실패 때만 경고, 앱 2026-12-26-a와 짝).
// 이전: const CODE_VERSION_ = '2026-12-23a'; // [2026-12-23a] 인바디 제외 결정 시각(excludeAt)을 글자가 아닌 실제 시각으로 비교(앱 2026-12-23-a와 짝): 채팅이 적은 한국 시각(+09:00)이 9시간 미래로 읽혀 앱의 '되돌리기'가 무시되던 문제.
// 이전: const CODE_VERSION_ = '2026-12-21b'; // [2026-12-21b] 전체 점검 수정(앱 2026-12-21-b와 짝): 워치 수신 끊김 알림(12시간, 30분마다 확인)·응답 watch(마지막 수신·집계 중단 날짜), 체지방률 추세 부호·날짜 간격·목표 17%, 아침 9시 알림은 공백 알림만(공백마다 1번)
// 이전: const CODE_VERSION_ = '2026-12-21a'; // [2026-12-21a] 단백질 목표 140~160g·점수 하한 140g(앱 2026-12-21-a와 짝): proteinRuleFor_(date) 날짜 기준 함수 — weekStart·날짜가 2026-12-21 미만이면 옛 기준(하한 120g) 그대로라 과거 점수 불변. WEEKLY_SCORE_VERSION_ 2026-12-21. 텔레그램 단백질 문구도 날짜별.
// 이전: const CODE_VERSION_ = '2026-12-09d'; // [2026-12-09d] 시트 쓰기 차례 지키기(앱 변경 없음, 앱 2026-12-09-a와 짝): 앱 저장(doPost)·?push도 인박스·워치와 같은 스크립트 잠금(withWriteLock_, 5초) — 못 얻으면 쓰지 않고 busy로 답해 앱이 자동 재시도. 두 실행이 겹치면 새 행이 사라지거나 다른 날 행을 덮던 문제(기준값 테스트 ⑦로 재현)
// 이전: const CODE_VERSION_ = '2026-12-09c'; // [2026-12-09c] 워치 데이터 활용 3종(앱 2026-12-09-a와 짝): Meta monthlyEnergy(실제 소비 칼로리, 28일·9,400/1,800·범위 ±2배 흔들림)·whatWorked(좋은 주 절반 vs 나머지, 8주부터)·sleepNights(겹친 수면 조각 합친 밤별 요약) — 매월 20일 10시 이후 자동, ?monthlyCalc=1 지금 계산, doGet insights로 앱에 전달. 점수·기존 탭 변경 없음
// 이전: const CODE_VERSION_ = '2026-12-09b'; // [2026-12-09b] 걸음 자동 기록 다시 켬(HC_WRITE_STEPS_=true): Steps 시트에 삼성 헬스 하루 기록(화면 숫자)만 씀, 겹친 '일일' 합계는 안 씀. 앱 변경 없음(앱 2026-12-08-d와 짝).
// 이전: const CODE_VERSION_ = '2026-12-09a'; // [2026-12-09a] 하루 걸음 = 삼성 헬스 '하루 기록'(화면 숫자와 같음): 해상도 '전체'의 원시 기록 중 자정 시작 하루 기록만 쓰고 1분 기록(폰 자체 걸음과 겹침)은 건너뜀, 같은 날은 삼성 헬스 우선. Steps 자동 기록은 계속 멈춤(HC_WRITE_STEPS_=false). 앱 변경 없음(앱 2026-12-08-d와 짝).
// 이전: const CODE_VERSION_ = '2026-12-08h'; // [2026-12-08h] 걸음 자동 기록 멈춤(HC_WRITE_STEPS_=false): 헬스 커넥트 하루 걸음이 삼성 헬스 화면보다 훨씬 커서 원인 확인 전까지 Steps에 안 씀. 앱 변경 없음(앱 2026-12-08-d와 짝).
// 이전: const CODE_VERSION_ = '2026-12-08g'; // [2026-12-08g] 걸음 자동 기록에서 km 빼기: 헬스 커넥트 거리는 운동 기록 거리만이라 하루 거리가 아님 — 08f가 적은 km(12/7)은 다음 전송 때 지움. 앱 변경 없음(앱 2026-12-08-d와 짝).
// 이전: const CODE_VERSION_ = '2026-12-08f'; // [2026-12-08f] 걸음 먼저 전환(정희님 "가"): 워치 하루 걸음·거리(km)를 기존 Steps 시트에 updatedAt과 함께 자동 기록(kcal·floors 유지, 잘린 날 제외). 운동·수면·점수는 4주 비교 그대로. 앱 변경 없음(앱 2026-12-08-d와 짝).
// 이전: const CODE_VERSION_ = '2026-12-08e'; // [2026-12-08e] HC_Other 날짜 합계(거리)를 건너뛰지 않고 같은 날 큰 값 유지(첫 전송의 거리 11/15~12/5가 빠졌던 것). 앱 변경 없음(앱 2026-12-08-d와 짝). 기존 시트·점수 변경 없음.
// 이전: const CODE_VERSION_ = '2026-12-08d'; // [2026-12-08d] 정희님 "주는 데이터 저장 같이": 총 칼로리·체중·체지방·기초대사·산소 포화도·거리 등 정리하지 않던 종류를 새 탭 HC_Other에 저장(앞으로 켜는 종류도 자동, 저장만 — 비교·점수엔 안 씀). 앱 2026-12-08-d 짝. 기존 Steps·Workouts·InBody·점수 변경 없음.
// 이전: const CODE_VERSION_ = '2026-12-08c'; // [2026-12-08c] 운동 평균·최고 심박을 1분 심박으로 채움(헬스 커넥트 운동 기록엔 심박이 안 옴), HC_HR에 분 최고 추가. 앱 변경 없음(앱 2026-12-08-c와 짝). 기존 Steps·Workouts·점수 변경 없음.
// 이전: const CODE_VERSION_ = '2026-12-08b'; // [2026-12-08b] 첫 수신 검토 반영(앱 2026-12-08-c 짝): 운동 번호 0 = 삼성 '기구 운동'(근력)으로, 하루 걸음은 48시간 읽기 창 앞에서 잘린 첫날을 건너뜀. 기존 Steps·Workouts·점수 변경 없음. 전송마다 온 데이터 종류를 HC_STAT last.types에 남김(앱 카드 표시).
// 이전: const CODE_VERSION_ = '2026-12-08a'; // [2026-12-08a] 워치 자동 수신 4주 비교 기록(앱 2026-12-08-a 짝): ?hc=1 전송을 새 탭(HC_Steps·HC_Workouts·Sleep·Vitals·HC_HR·HC_Compare)에만 기록, 원본 Drive 14일 보관. 기존 Steps·Workouts·점수 변경 없음.
// 이전: const CODE_VERSION_ = '2026-12-05c'; // [2026-12-05c] 인박스 처리 실패 알림 정리(앱 2026-12-05-g 짝): 실패 파일은 파일마다 1번만(이유 포함, 매분 반복 안 함), 10분 넘게 남은 파일 1번 알림, 채팅 업로드 필수 칸(날짜 등) 검사. 점수·시트 구조 변경 없음.
// 이전: [2026-12-05b] [2026-12-05b] InBody 시트에 인바디 앱 '상세' 화면 항목 8칸 추가(앱 2026-12-05-f 짝). 보내오지 않은 칸은 시트 값 유지(업데이트 안 된 기기가 지우지 않게). 점수 변경 없음.
// 이전: const CODE_VERSION_ = '2026-12-05a'; // [2026-12-05a] 앱 저장 시각(APP_POST_MS)·하루 백업 날짜를 ?summary=1에 추가(마이라이프 오늘 화면 '세 앱 백업' 줄, 앱3종 2차점검 E-5). 점수·시트 변경 없음.
// 이전: const CODE_VERSION_ = '2026-12-04c'; // [2026-12-04c] 1분 인박스 확인의 실제 실행 시간 기록(앱3종 2차점검 D-2): 하루 합계·평균을 스크립트 속성과 Meta 'inboxRunStat'에 남기고, 하루 45분 넘으면 텔레그램. 주기·점수 변경 없음.
// 이전: const CODE_VERSION_ = '2026-12-04b'; // [2026-12-04b] 하루 1번 시트 전체 백업(앱3종 2차점검 4번 B-3): Drive '바디리컴포지션 서버 백업' 폴더에 날짜별 JSON, 최근 30일(dailyServerBackup_). 기존 시트·점수 변경 없음.
// [이전] 2026-12-04: [2026-12-04] 고친 값이 되돌아가는 문제(앱3종 2차점검 B-1): Steps 시트에 updatedAt 열 추가, 채팅 업로드(인박스·?push)로 들어온 기록에 수정 시각이 없으면 지금 시각을 채워 저장(stampIncomingUpdatedAt_). 점수 공식·다른 시트 구조 변경 없음.
// [2026-11-30] 홈트 운동일 인정: "서로 다른 2일"을 "그날 유효 세트 3세트 이상인 날 2일"로 강화(wsHomeWeek_). 이전: WeeklyScore weekEnd 직렬화 버그 수정 + 홈트 근력 판정 새 기준
// [2026-11-22b] 텔레그램 인바디 메시지 "📊분석요약" 개편(결론/근거1/근거2/안전지표/오늘), 점수 공식·칼로리 밴드·MA7 산식·시트 구조 변경 없음
// [2026-11-22] 채팅 분석용 ?brief=1&date=·?reports=1 읽기 전용 조회 추가, 점수 공식·시트 구조 변경 없음
// [2026-11-21 버전] 텔레그램 일일요약·인바디분석 메시지 개선 2차(표시 구조·문구만 변경, 점수 공식·칼로리 밴드·MA7 산식·시트 구조 변경 없음)
const STAGE_DETAIL_ = true;          // [2026-11-11] true면 전체 조회 stageMs에 시트별 누적 소요시간을 추가(측정 후 false로 바꿔도 됨)
const SHEETS = {
  // [2026-10-13] exclude/excludeReason/excludeAt: 인바디 "제외 확정" — 위 헤더 설명 참고. 기존 시트는 getOrCreateSheet_가 헤더 끝에 자동 보강.
  inbody: {name:'InBody', cols:['date','weight','muscle','fat','fatPct','bmr','updatedAt','exclude','excludeReason','excludeAt','bodyType','inbodyScore','bmi','whr','visceral','legLevel','muscleMass','bodyShape','balance']}, // 2026-12-05b: 인바디 앱 '상세' 화면 나머지 항목(점수·BMI·복부지방률·내장지방·다리근육 레벨·근육량·체형좌표·신체균형{upper,lower,upDown} JSON 1칸). 기존 행은 빈칸 // 2026-10-31: bodyType(인바디 유형 I/C) 추가
  // [2026-09-19 수정, 20선 16번] ptSession(PT 세션 여부, boolean) 컬럼 추가 — getOrCreateSheet_가
  // 헤더 끝에 자동 보강하므로 기존 데이터에는 영향 없음.
  // [2026-11-22 추가] place(선택값: home/gym/pt) — 홈트(맨몸·밴드·턱걸이 등)와 헬스장·PT를 구분하는 필드.
  // 명시적으로 안 적은 기존 기록은 place 없이 그대로 두고(재평가 안 함), 세트별 RIR이 실제로 기록된 경우에만
  // 홈트 유효 세트 규칙을 적용한다(wsIsHomeTierEntry_ 참고). getOrCreateSheet_가 헤더 끝에 자동 보강.
  workouts: {name:'Workouts', cols:['date','name','part','volume','calories','note','treadmillSteps','avgHR','durationMin','distanceKm','specialCondition','ptSession','exercises','updatedAt','place']},
  // [2026-09-25 추가] creatine(g) 컬럼 — 크레아틴 복용 모니터링. getOrCreateSheet_가 기존 Meals 시트 헤더 끝에 자동 보강.
  // [2026-10-16 추가] estimated(TRUE=추정치 포함)·errorPct(추정 오차 ±%) — 식단 메모의 '추정' 단어에 의존하던 표시를 구조화. 기존 시트는 헤더 끝에 자동 보강.
  // [2026-10-18 추가] items(JSON): 식단 구성 항목 [{name,kcal,protein,carbs,src,errorPct}] — 합계 정정용 내역. 합계 열이 점수의 원본이다. 기존 시트는 헤더 끝에 자동 보강.
  meals: {name:'Meals', cols:['date','calories','protein','carbs','note','specialDayType','updatedAt','creatine','estimated','errorPct','items']},
  // [2026-12-04] updatedAt 추가 — 없을 때는 앱이 고친 걸음수가 다음 동기화에서 시트 옛 값으로 되돌아갔다(시각 비교 불가). 기존 시트는 getOrCreateSheet_가 헤더 끝에 자동 보강, 기존 행은 빈칸.
  steps: {name:'Steps', cols:['date','steps','km','kcal','floors','updatedAt']},
  // [2026-09-19 수정, 20선 14번] fasting(아침 공복 측정 여부) 컬럼 추가 — getOrCreateSheet_가
  // 기존 시트 헤더 끝에 자동으로 보강하므로 기존 데이터에는 영향 없음(다른 신규 컬럼과 동일 패턴).
  waist: {name:'Waist', cols:['date','waist','fasting','updatedAt']},
  // [2026-09-18 추가, 6-A] aiAnalysis/comprehensiveReport가 덮어써지기 직전의 값을 보관하는
  // 히스토리 로그. 날짜당 여러 건이 쌓일 수 있어(같은 날 여러 번 갱신) matchField 없이
  // 항상 새 행으로 append만 함 — archiveReportBeforeOverwrite_ 참고.
  reportHistory: {name:'ReportHistory', cols:['date','type','content']},
  // [2026-09-19 추가, 개선안 20선 3번] 부작용 기록이 그동안 로컬(기기)에만 있어서 기기를
  // 분실/초기화하면 영구 유실될 위험이 있었음. id는 시트에 컬럼이 없으므로(다른 기록들과 동일한
  // 이유 — workouts 참고) 클라이언트가 pull 후 ensureWorkoutIds류 방식으로 재부여한다.
  // matchField='symptom'으로 날짜+증상 기준 매칭(workouts가 날짜+종목명으로 매칭하는 것과 동일 패턴).
  sideEffects: {name:'SideEffects', cols:['date','symptom','severity','note','updatedAt']},
  // [2026-10-04 추가] 하루 점수(100점) 저장소 — 날짜당 1행(날짜만 매칭이라 같은 날짜는 덮어씀).
  // 오늘은 status '잠정', 지난 날짜는 '확정'. detail은 항목별 근거 문구 JSON. 앱은 이 시트를 표시만 한다.
  dailyScore: {name:'DailyScore', cols:['date','score','calories','protein','carbs','activity','record','status','estimated','updatedAt','version','detail']},
  // [2026-11-07 추가] 주간 점수(100점) 저장소 — 주(월요일 날짜=date)당 1행. 앱은 표시만 한다.
  weeklyScore: {name:'WeeklyScore', cols:['date','weekEnd','score','strength30','cardio20','protein20','record10','calories20','strengthDays','cardioDays','protein120Days','recordDays','avgKcal','oldDailyAvg','status','updatedAt','version','exerciseKcal','kcalTarget','cardioMin']},
};








// [2026-11-11b] 스크립트 속성: 키마다 getProperty를 부르면 호출당 수십~백 ms가 들므로 한 번에 읽어 두고(propsAll_) 쓸 때는 모아서 한 번에 저장(propsFlush_)한다.
// 이 캐시로 읽고 쓰는 키는 prSeen·scoresRefreshedDay·inFp:* 뿐이다(다른 속성은 예전처럼 직접 읽고 씀).
let PROPS_ = null, PROPS_DIRTY_ = {};
function propsAll_(){
  if(!PROPS_){ try{ PROPS_ = PropertiesService.getScriptProperties().getProperties() || {}; }catch(e){ PROPS_ = {}; } }
  return PROPS_;
}
function propGet_(k){ const p = propsAll_(); return Object.prototype.hasOwnProperty.call(p, k) ? p[k] : null; }
function propSet_(k, v){ const s = String(v); propsAll_()[k] = s; PROPS_DIRTY_[k] = s; }
function propsFlush_(){
  const keys = Object.keys(PROPS_DIRTY_);
  if(!keys.length) return;
  try{ PropertiesService.getScriptProperties().setProperties(PROPS_DIRTY_); }catch(e){ Logger.log('속성 저장 실패(동기화는 정상): ' + e); }
  PROPS_DIRTY_ = {};
}
/** 문자열 지문(서로 다른 해시 2종 + 길이). 같은 본문이면 같은 값, 내용이 달라지면 사실상 항상 달라진다. */
function fingerprint_(s){
  let h1 = 5381, h2 = 0;
  for(let i = 0; i < s.length; i++){ const c = s.charCodeAt(i); h1 = ((h1 * 33) ^ c) >>> 0; h2 = (Math.imul(h2, 31) + c) >>> 0; }
  return h1.toString(36) + '.' + h2.toString(36) + '.' + s.length;
}
// [2026-11-11b] 시트 헤더 확인 캐시: 헤더에 빠진 열을 보강하는 확인(getLastColumn + 헤더 읽기)은 배포 버전(CODE_VERSION_)당 시트별로 한 번만 하면 된다.
let HDR_OK_ = null;
function hdrKey_(){ return 'hdrOK_' + CODE_VERSION_; }
function hdrOkLoad_(){
  if(HDR_OK_) return HDR_OK_;
  HDR_OK_ = {};
  try{ const raw = CacheService.getScriptCache().get(hdrKey_()); if(raw) HDR_OK_ = JSON.parse(raw) || {}; }catch(e){}
  return HDR_OK_;
}
let HDR_DIRTY_ = false;
function hdrOkMark_(name){
  const m = hdrOkLoad_();
  if(m[name]) return;
  m[name] = 1; HDR_DIRTY_ = true; // 저장은 요청 끝에서 한 번에(hdrOkFlush_)
}
function hdrOkFlush_(){
  if(!HDR_DIRTY_) return;
  HDR_DIRTY_ = false;
  try{ CacheService.getScriptCache().put(hdrKey_(), JSON.stringify(hdrOkLoad_()), 21600); }catch(e){}
}
function getOrCreateSheet_(ss, name, headerCols){
  let sh = ss.getSheetByName(name);
  if(!sh){
    sh = ss.insertSheet(name);
    sh.appendRow(headerCols);
    hdrOkMark_(name);
    return sh;
  }
  if(hdrOkLoad_()[name]) return sh; // 이 버전에서 이미 헤더를 확인한 시트
  // 기존 시트에 새로 추가된 컬럼(예: exercises)이 없으면 헤더 끝에 보강
  const lastCol = sh.getLastColumn();
  const existingHeader = lastCol>0 ? sh.getRange(1,1,1,lastCol).getValues()[0] : [];
  const missing = headerCols.filter(c => !existingHeader.includes(c));
  if(missing.length){
    sh.getRange(1, existingHeader.length+1, 1, missing.length).setValues([missing]);
    invalidateSheetCache_(name);
  }
  hdrOkMark_(name);
  return sh;
}
// [2026-11-11] 읽기 캐시: 한 번의 실행(요청) 안에서 같은 시트를 여러 번 통째로 읽던 것을 한 번만 읽는다. 전역 변수는 실행마다 새로 시작하므로 다른 요청에는 영향이 없다.
// 시트를 쓰거나 지우는 곳(upsertSheet_·applyWorkoutRenames_·applyWorkoutTombstones_·backfillMealCreatine_·archiveReportBeforeOverwrite_·헤더 보강)은 invalidateSheetCache_(시트이름)으로 그 시트 캐시를 비운다.
let SHEET_RAW_CACHE_ = {};
let SHEET_OBJ_CACHE_ = {};
function invalidateSheetCache_(name){
  if(name){ delete SHEET_RAW_CACHE_[name]; delete SHEET_OBJ_CACHE_[name]; }
  else { SHEET_RAW_CACHE_ = {}; SHEET_OBJ_CACHE_ = {}; }
}
function readSheetRaw_(sh, name){
  if(SHEET_RAW_CACHE_[name]) return SHEET_RAW_CACHE_[name];
  const v = sh.getDataRange().getValues();
  SHEET_RAW_CACHE_[name] = v;
  return v;
}
function readSheet_(ss, def){
  // 캐시된 배열은 복사해서 돌려준다(호출부가 .sort() 등으로 순서를 바꿔도 캐시가 흔들리지 않게). 행 객체 자체는 공유하지만 호출부는 읽기만 한다(수정은 복사본에서).
  if(SHEET_OBJ_CACHE_[def.name]) return SHEET_OBJ_CACHE_[def.name].slice();
  const sh = getOrCreateSheet_(ss, def.name, def.cols);
  const values = readSheetRaw_(sh, def.name);
  if(values.length < 2) return [];
  const rows = rowsToObjects_(values[0], values.slice(1));
  SHEET_OBJ_CACHE_[def.name] = rows;
  return rows.slice();
}
// [2027-01-01a] 앱에서 지운 식단·인바디·걸음(Meta deletedIds, 키 = 날짜, 값 = 지운 시각)은 시트 줄을 남겨 두고 점수·합계 계산에서만 뺀다.
// 앱 tombBlocks_와 같은 규칙: 기록의 updatedAt이 지운 시각보다 늦으면(다시 저장·채팅으로 다시 올림) 지운 것이 아니다. 앱 전달(doGet)·병합·저장에는 쓰지 않는다.
function rowDeleted_(map, r){
  const del = map && r && map[String(r.date).slice(0, 10)];
  if(!del) return false;
  const ms = v => Date.parse(toIsoStr_(v)) || 0;
  return !(ms(r.updatedAt) > ms(del));
}
function readLive_(ss, key){
  const map = hcDeletedWorkouts_(ss)[key];
  return readSheet_(ss, SHEETS[key]).filter(r => !rowDeleted_(map, r));
}
/** 식단·인바디 삭제 표시가 새로 생기거나 걷힌 날짜(점수를 다시 계산할 날). 처음 한 번은 이미 있던 표시 전부. Meta에 새 목록을 저장하기 전에 부른다. */
function tombScoreDates_(ss, newDeleted){
  let nd = newDeleted; if(typeof nd === 'string'){ try{ nd = JSON.parse(nd); }catch(e){ nd = null; } }
  const old = propGet_('tombScoreInit') ? hcDeletedWorkouts_(ss) : {}, out = {meals: [], inbody: []};
  if(!nd) return out;
  Object.keys(out).forEach(k => {
    const a = old[k] || {}, b = nd[k] || {};
    out[k] = [...new Set(Object.keys(a).concat(Object.keys(b)))].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && a[d] !== b[d]).map(d => ({date: d}));
  });
  return out;
}
/** 식단을 지워 점수를 낼 수 없게 된 날짜의 점수 줄(계산 결과라 언제든 다시 만들어짐)을 뺀다 */
function dropScoreRows_(ss, def, dates){
  if(!dates.length) return;
  const sh = getOrCreateSheet_(ss, def.name, def.cols), values = sh.getDataRange().getValues(), tz = Session.getScriptTimeZone();
  const di = values[0].indexOf('date'); if(di < 0) return;
  for(let i = values.length - 1; i >= 1; i--){
    const v = values[i][di], d = (v instanceof Date) ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v).slice(0, 10);
    if(dates.indexOf(d) >= 0) sh.deleteRow(i + 1);
  }
  invalidateSheetCache_(def.name);
}
/** 헤더 + 데이터 행 → 객체 배열(readSheet_와 같은 규칙: 첫 칸이 비면 건너뜀, JSON 문자열 복원, Date는 yyyy-MM-dd) */
// [2026-11-22-d 수정] "date" 칼럼만 Date→문자열 정규화를 하고 있었는데, WeeklyScore의 "weekEnd"도 같은 증상이 있었다.
// weekEnd는 서버에서 항상 문자열("yyyy-MM-dd")로 만들어 쓰지만(dsDateMinus_), 그 문자열을 셀에 쓰면 시트가
// 날짜 형식 칼럼으로 자동 인식해 Date로 저장하고, 다음에 읽을 때는 스크립트 타임존(Asia/Seoul, UTC+9) 기준
// 자정의 Date 객체로 돌아온다 — 이 Date를 그대로 JSON으로 보내면 JS가 UTC로 직렬화하면서 전날 15:00으로
// 바뀌어, 앱이 날짜 앞 10글자만 잘라 쓰면 하루 전으로 보인다(대시보드 주간 점수 카드가 "~11/21"로 보이던
// 원인). "date"뿐 아니라 날짜만 의미 있는 칼럼은 전부 같은 문제를 겪을 수 있어 DATE_ONLY_COLS_에
// 모아 두고 공통 처리한다(updatedAt처럼 시각까지 의미 있는 ISO 문자열 칼럼은 건드리지 않음).
const DATE_ONLY_COLS_ = ['date', 'weekEnd'];
function rowsToObjects_(header, dataRows){
  return dataRows
    .filter(row => row[0] !== '' && row[0] !== null)
    .map(row => {
      const obj = {};
      header.forEach((h,i) => {
        let v = row[i];
        if(v === '') v = null;
        // JSON으로 저장해둔 필드(예: exercises)는 다시 객체/배열로 복원
        if(v !== null && typeof v === 'string' && (v[0]==='[' || v[0]==='{')){
          try{ v = JSON.parse(v); }catch(e){ /* 파싱 실패 시 원문 유지 */ }
        }
        obj[h] = v;
      });
      // 날짜만 의미 있는 칼럼이 Date 객체로 들어온 경우 YYYY-MM-DD 문자열로 정규화
      DATE_ONLY_COLS_.forEach(col => {
        if(obj[col] instanceof Date){
          obj[col] = Utilities.formatDate(obj[col], Session.getScriptTimeZone(), 'yyyy-MM-dd');
        }
      });
      return obj;
    });
}
/** [2026-11-11] 시트 끝쪽 n행만 읽는다(리포트 이력처럼 위에서부터 쌓이는 시트용). 캐시는 쓰지 않는다. */
function readSheetTail_(ss, def, n){
  const sh = getOrCreateSheet_(ss, def.name, def.cols);
  const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if(lastRow < 2 || lastCol < 1) return [];
  const header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const start = Math.max(2, lastRow - n + 1);
  return rowsToObjects_(header, sh.getRange(start, 1, lastRow - start + 1, lastCol).getValues());
}
/**
 * [2026-11-11] ?days=N 조회용: 날짜 열만 먼저 읽어 cutoff(yyyy-MM-dd) 이후 행이 시작되는 위치를 찾고, 그 위치부터 끝까지만 읽는다.
 * 시트가 날짜순이 아니어도 안전하다(찾은 위치 앞쪽의 더 오래된 행은 읽지 않고, 위치 뒤쪽의 오래된 행은 호출부의 recent_ 필터가 다시 거른다).
 * 날짜 열이 없거나 이미 캐시된 시트면 기존 방식(readSheet_)으로 읽는다.
 */
function readSheetSince_(ss, def, cutoff){
  if(SHEET_OBJ_CACHE_[def.name]) return SHEET_OBJ_CACHE_[def.name].slice();
  const sh = getOrCreateSheet_(ss, def.name, def.cols);
  const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if(lastRow < 2 || lastCol < 1) return [];
  const header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const di = header.indexOf('date');
  if(di < 0) return readSheet_(ss, def);
  const tz = Session.getScriptTimeZone();
  const dates = sh.getRange(2, di + 1, lastRow - 1, 1).getValues();
  let first = -1;
  for(let i = 0; i < dates.length; i++){
    let d = dates[i][0];
    if(d instanceof Date) d = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
    d = (d === null || d === undefined) ? '' : String(d);
    if(d !== '' && d >= cutoff){ first = i; break; }
  }
  if(first < 0) return [];
  const start = first + 2;
  return rowsToObjects_(header, sh.getRange(start, 1, lastRow - start + 1, lastCol).getValues());
}








/**
 * matchField: null/undefined면 "날짜만" 매칭(인바디/걸음수/허리둘레처럼 하루 1건이 정상인 데이터).
 * matchField가 문자열(예: 'name', 'note')이면 "날짜 + 해당 필드값"으로 매칭해서
 * 같은 날짜라도 그 필드값이 다르면 별도 행으로 추가됨(운동/식단처럼 하루 여러 건이 정상인 데이터).
 */
// skipOlder(앱 저장): 시트 줄의 updatedAt이 보내온 것보다 늦으면(다른 기기·채팅이 그 사이 고침) 그 줄은 건드리지 않는다. 한쪽이라도 시각이 없으면 예전처럼 덮어씀.
function upsertSheet_(ss, def, incoming, matchField, keepCols, ignoreCols, skipOlder){
  // [2026-11-09c] 속도 개선: ①시트를 레코드마다 다시 읽지 않고 한 번만 읽어 메모리에서 매칭 ②값이 그대로인 행은 쓰지 않음(앱은 최근 14일을 매번 다시 보냄)
  // ③새 행은 한 번에 붙임. 매칭 규칙·keepCols 규칙은 이전과 같다. 반환: 실제로 바뀌었거나 새로 들어간 레코드 배열(점수 재계산 범위를 줄이는 데 씀).
  const changed = [];
  if(!incoming || !incoming.length) return changed;
  const sh = getOrCreateSheet_(ss, def.name, def.cols);
  const tz = Session.getScriptTimeZone();
  // [2026-11-11] 읽기 캐시 사용(배열만 복사: 아래에서 cur[행] = 새값으로 바꾸거나 push해도 캐시 원본은 그대로). ignoreCols: 이 열만 다르면 '같은 행'으로 보고 쓰지 않음(예: 점수 시트의 updatedAt).
  const cur = readSheetRaw_(sh, def.name).slice();
  const header = cur[0];
  const origLen = cur.length;
  const dateIdx = header.indexOf('date');
  const matchIdx = matchField ? header.indexOf(matchField) : -1;
  const updIdx = skipOlder ? header.indexOf('updatedAt') : -1;
  const sameCell = (a, b) => {
    if(a instanceof Date){
      if(b instanceof Date) return a.getTime() === b.getTime();
      const bs = String(b);
      if(/^\d{4}-\d{2}-\d{2}$/.test(bs)) return Utilities.formatDate(a, tz, 'yyyy-MM-dd') === bs;
      const t = Date.parse(bs);
      return !isNaN(t) && a.getTime() === t;
    }
    if(a === b) return true;
    // 시트에 숫자로 들어 있고 보내온 값이 같은 숫자의 문자열이면 같은 값(시트는 문자열 숫자를 숫자로 저장함). 반대(시트가 문자열, 보낸 값이 숫자)는 예전처럼 다시 써서 숫자로 바로잡는다.
    return typeof a === 'number' && typeof b === 'string' && /^-?\d+(\.\d+)?$/.test(b) && Number(b) === a;
  };
  incoming.forEach(rec => {
    if(!rec || !rec.date) return;
    const rowVals = header.map(h => {
      const v = rec[h];
      if(v === undefined || v === null) return '';
      // 객체/배열(예: exercises)은 셀에 JSON 문자열로 저장
      if(typeof v === 'object') return JSON.stringify(v);
      return v;
    });
    let matchIdxRow = -1;
    for(let i=1;i<cur.length;i++){
      let d = cur[i][dateIdx];
      if(d instanceof Date) d = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
      if(d !== rec.date) continue;
      if(matchField){
        if(cur[i][matchIdx] === (rec[matchField] || '')){ matchIdxRow = i; break; }
      } else {
        matchIdxRow = i; break;
      }
    }
    if(matchIdxRow >= 0){
      if(updIdx >= 0 && Date.parse(toIsoStr_(cur[matchIdxRow][updIdx])) > Date.parse(toIsoStr_(rec.updatedAt))) return; // 2026-12-31-d
      // 2026-10-18: keepCols에 적힌 열은 업로드에 그 키가 아예 없으면(undefined) 시트에 있던 값을 유지(예: 식단 items). null을 명시하면 지움.
      if(keepCols && keepCols.length){
        const prevRow_ = cur[matchIdxRow];
        keepCols.forEach(c => { const ci = header.indexOf(c); if(ci >= 0 && rec[c] === undefined) rowVals[ci] = prevRow_[ci]; });
      }
      const prev = cur[matchIdxRow];
      let same = true;
      for(let c=0;c<header.length;c++){ if(ignoreCols && ignoreCols.indexOf(header[c]) >= 0) continue; if(!sameCell(prev[c], rowVals[c])){ same = false; break; } }
      if(same) return; // 시트와 똑같음 — 쓰지 않음
      if(matchIdxRow < origLen) sh.getRange(matchIdxRow+1, 1, 1, header.length).setValues([rowVals]);
      cur[matchIdxRow] = rowVals; // 이번 묶음 안의 새 행(아직 시트에 안 붙은 것)이면 메모리에서만 갱신, 마지막에 한 번에 붙임
      changed.push(rec);
    } else {
      cur.push(rowVals);
      changed.push(rec);
    }
  });
  if(cur.length > origLen){
    const add = cur.slice(origLen), start = origLen + 1, last = start + add.length - 1;
    if(last > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), last - sh.getMaxRows());
    sh.getRange(start, 1, add.length, header.length).setValues(add);
  }
  if(changed.length) invalidateSheetCache_(def.name); // [2026-11-11] 쓴 시트는 다음 읽기 때 다시 읽는다
  return changed;
}








/**
 * [2026-10-18 추가] 운동 이름 바꾸기. 운동은 "날짜+이름 완전일치"로 매칭돼서 이름만 바꿔 다시 올리면 새 행이 생겨 중복이 됐다.
 * 업로드 레코드에 renameFrom("이전 이름")이 있으면, 같은 날짜에 그 이름 행이 있고 새 이름 행은 없을 때 이름 칸만 새 이름으로 바꾼다 —
 * 이어지는 upsertSheet_가 바뀐 행을 날짜+새 이름으로 찾아 나머지 값을 덮어쓴다. 행을 지우지는 않는다(새 이름 행이 이미 있으면 아무것도 안 함).
 * [2027-01-01d] 실제로 바꿨고 같은 날 옛 이름 행이 더 없으면 옛 이름에 삭제 표시를 남긴다 — 안 남기면 앱에 남은 옛 기록이 다음 동기화 때 다시 올라와 두 줄이 됐다.
 */
function applyWorkoutRenames_(ss, workouts){
  if(!Array.isArray(workouts)) return;
  const renames = workouts.filter(w => w && w.date && w.name && typeof w.renameFrom === 'string' && w.renameFrom.trim() && String(w.renameFrom).trim() !== String(w.name).trim());
  if(!renames.length) return;
  const sh = getOrCreateSheet_(ss, SHEETS.workouts.name, SHEETS.workouts.cols);
  const header = sh.getDataRange().getValues()[0];
  const di = header.indexOf('date'), ni = header.indexOf('name');
  if(di < 0 || ni < 0) return;
  renames.forEach(w => {
    const values = sh.getDataRange().getValues();
    const oldName = String(w.renameFrom).trim();
    let oldRow = null, newExists = false, oldCount = 0;
    for(let i = 1; i < values.length; i++){
      let d = values[i][di];
      if(d instanceof Date) d = Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      if(d !== w.date) continue;
      if(values[i][ni] === w.name) newExists = true;
      if(values[i][ni] === oldName){ oldCount++; if(oldRow === null) oldRow = i + 1; }
    }
    if(oldRow === null || newExists) return;
    sh.getRange(oldRow, ni + 1).setValue(w.name);
    invalidateSheetCache_(SHEETS.workouts.name);
    if(oldCount > 1) return; // 옛 이름 행이 더 있으면 표시하지 않음(앱이 남은 행까지 숨기게 됨)
    const del = hcDeletedWorkouts_(ss);
    del.workouts = del.workouts || {};
    del.workouts['k:' + w.date + '|' + oldName] = new Date().toISOString();
    setMeta_(ss, 'deletedIds', JSON.stringify(del));
  });
}

// [2027-01-01d] 삭제 표시(Meta deletedIds)는 통째로 덮지 않고 합친다. 앱 tombBlocks_와 같은 규칙: 기록의 updatedAt이 표시 시각보다 늦으면 지운 것이 아니다.
function tombMs_(v){ return Date.parse(toIsoStr_(v)) || 0; }
const TOMB_MATCH_ = {inbody: null, meals: null, steps: null, waist: null, workouts: 'name', sideEffects: 'symptom'}; // null = 날짜가 키
function tombKeys_(cat, r){
  const f = TOMB_MATCH_[cat];
  if(!f) return [String(r.date).slice(0, 10)];
  return [r.id, 'k:' + r.date + '|' + String(r[f] == null ? '' : r[f]).trim()].filter(Boolean);
}
/** 저장돼 있던 표시 + 이번에 온 표시(키마다 늦은 시각) − 이번에 온 기록이 더 늦은 표시(다시 저장 = 삭제 철회). */
function mergeDeletedIds_(stored, incoming, data){
  let inc = incoming;
  if(typeof inc === 'string'){ try{ inc = JSON.parse(inc); }catch(e){ inc = null; } }
  const out = stored || {};
  Object.keys(inc || {}).forEach(cat => {
    const to = out[cat] = out[cat] || {};
    Object.keys(inc[cat] || {}).forEach(k => { if(!to[k] || tombMs_(inc[cat][k]) > tombMs_(to[k])) to[k] = inc[cat][k]; });
  });
  Object.keys(TOMB_MATCH_).forEach(cat => {
    const map = out[cat];
    if(!map || !Array.isArray(data[cat])) return;
    data[cat].forEach(r => {
      if(r && r.date) tombKeys_(cat, r).forEach(k => { if(map[k] && tombMs_(r.updatedAt) > tombMs_(map[k])) delete map[k]; });
    });
  });
  return out;
}
/** 앱이 보낸 운동 중 서버의 삭제 표시(이름 바꾸기·다른 기기의 삭제)보다 오래된 것은 저장하지 않는다 — 앱이 그 표시를 받기 전에 보낸 옛 기록. */
function dropDeletedWorkouts_(ss, workouts){
  const map = hcDeletedWorkouts_(ss).workouts || {};
  return workouts.filter(r => !(r && r.date && tombKeys_('workouts', r).some(k => map[k] && !(tombMs_(r.updatedAt) > tombMs_(map[k])))));
}








/**
 * [2026-11-07d 추가] 앱이 보낸 deletedIds 중 "새로 추가된 운동 삭제 표시(k:날짜|이름)"에 해당하는 Workouts 행을 지운다.
 * 반환값: 지운 행의 날짜 배열(점수 재계산용). 지우기 전 행 내용은 DeletedRows 시트에 백업한다.
 * 다시 저장(철회)된 운동은 앱이 삭제 표시를 해제하므로 이 함수가 건드리지 않는다.
 */
function applyWorkoutTombstones_(ss, newDeleted){
  const out = [];
  let nd = newDeleted;
  if(typeof nd === 'string'){ try{ nd = JSON.parse(nd); }catch(e){ return out; } }
  if(!nd || !nd.workouts) return out;
  let old = {};
  try{ const rawOld = getMeta_(ss, 'deletedIds'); old = rawOld ? (typeof rawOld === 'string' ? JSON.parse(rawOld) : rawOld) : {}; }catch(e){ old = {}; }
  const oldW = (old && old.workouts) || {};
  const wanted = {};
  let n = 0;
  Object.keys(nd.workouts).forEach(k => {
    if(k.indexOf('k:') !== 0 || (oldW[k] && !(tombMs_(nd.workouts[k]) > tombMs_(oldW[k])))) return;
    const body = k.slice(2), p = body.indexOf('|');
    if(p > 0){ wanted[body.slice(0, p) + '|' + body.slice(p + 1).trim()] = tombMs_(nd.workouts[k]); n++; }
  });
  if(!n) return out;
  const sh = getOrCreateSheet_(ss, SHEETS.workouts.name, SHEETS.workouts.cols);
  const values = sh.getDataRange().getValues();
  if(values.length < 2) return out;
  const header = values[0], di = header.indexOf('date'), ni = header.indexOf('name'), ui = header.indexOf('updatedAt');
  if(di < 0 || ni < 0) return out;
  const tz = Session.getScriptTimeZone();
  const hits = [];
  for(let i = 1; i < values.length; i++){
    let d = values[i][di];
    d = (d instanceof Date) ? Utilities.formatDate(d, tz, 'yyyy-MM-dd') : String(d).slice(0, 10);
    const nm = String(values[i][ni] == null ? '' : values[i][ni]).trim();
    const delMs = wanted[d + '|' + nm];
    if(delMs !== undefined && !(ui >= 0 && delMs && tombMs_(values[i][ui]) > delMs)) hits.push({row: i + 1, date: d, name: nm, vals: values[i]});
  }
  if(!hits.length) return out;
  if(hits.length > 5){ Logger.log('운동 삭제 반영 중단: 지울 행이 ' + hits.length + '개(5개 초과) — 시트를 직접 확인하세요'); return out; }
  const bk = getOrCreateSheet_(ss, 'DeletedRows', ['deletedAt', 'sheet', 'date', 'name', 'rowJson']);
  const nowIso = new Date().toISOString();
  hits.forEach(h => bk.appendRow([nowIso, SHEETS.workouts.name, h.date, h.name, JSON.stringify(h.vals.map(v => (v instanceof Date) ? v.toISOString() : v))]));
  hits.sort((a, b) => b.row - a.row).forEach(h => sh.deleteRow(h.row));
  invalidateSheetCache_(SHEETS.workouts.name);
  hits.forEach(h => { if(out.indexOf(h.date) < 0) out.push(h.date); });
  return out;
}
// [2026-11-09c] Meta는 키마다 시트 전체를 다시 읽던 것(doGet 한 번에 12번 넘게)을 한 번 읽어 두고 재사용. setMeta_가 쓸 때 캐시도 같이 갱신한다.
let META_CACHE_ = null;
// [2026-11-09c] 한 번의 요청이 30초를 넘기지 않도록 시간 예산을 둔다. 점수 재계산처럼 '다음 변경 때 다시 만들어지는' 후순위 작업은 이미 SYNC_BUDGET_MS_ 넘게 썼으면 건너뛴다(데이터 저장은 항상 먼저 끝남).
let REQ_T0_ = Date.now();
const SYNC_BUDGET_MS_ = 14000;
function overBudget_(){ return (Date.now() - REQ_T0_) > SYNC_BUDGET_MS_; }
function metaCacheLoad_(ss){
  if(META_CACHE_) return META_CACHE_;
  const sh = getOrCreateSheet_(ss, 'Meta', ['key','value']);
  const values = sh.getDataRange().getValues();
  const m = {};
  for(let i=1;i<values.length;i++){
    if(!Object.prototype.hasOwnProperty.call(m, values[i][0])) m[values[i][0]] = values[i][1];
  }
  META_CACHE_ = m;
  return m;
}
function getMeta_(ss, key){
  const m = metaCacheLoad_(ss);
  return Object.prototype.hasOwnProperty.call(m, key) ? m[key] : null;
}
function setMeta_(ss, key, value){
  if(META_CACHE_ && Object.prototype.hasOwnProperty.call(META_CACHE_, key) && String(META_CACHE_[key]) === String(value)) return; // 이미 같은 값 — 시트를 읽지도 쓰지도 않음
  const sh = getOrCreateSheet_(ss, 'Meta', ['key','value']);
  const values = sh.getDataRange().getValues();
  // [2026-11-09c] 값이 이미 같으면 쓰지 않는다(앱이 매 동기화마다 deletedIds·goals·favorites를 그대로 다시 보내므로)
  for(let i=1;i<values.length;i++){
    if(values[i][0] === key){
      if(String(values[i][1]) !== String(value)) sh.getRange(i+1,2).setValue(value);
      if(META_CACHE_) META_CACHE_[key] = value;
      return;
    }
  }
  sh.appendRow([key, value]);
  if(META_CACHE_) META_CACHE_[key] = value;
}








/**
 * [2026-08-04 추가] 텔레그램 연동 설정값을 스크립트 속성에서 읽어옴.
 * 둘 중 하나라도 없으면 sendTelegramMessage_가 조용히 아무것도 안 하고 리턴.
 */
function getTelegramConfig_(){
  const props = PropertiesService.getScriptProperties();
  return {
    token: props.getProperty('TELEGRAM_BOT_TOKEN'),
    chatId: props.getProperty('TELEGRAM_CHAT_ID'),
  };
}








/**
 * [2026-08-04 추가] 텔레그램으로 메시지 한 건 발송.
 * 알림 실패가 데이터 처리(시트 반영) 자체를 막으면 안 되므로, 실패해도 예외를 던지지
 * 않고 로그만 남김 — 알림은 어디까지나 "부가 기능"이고 데이터 동기화가 본 기능이기 때문.
 */
function sendTelegramMessage_(text){
  const cfg = getTelegramConfig_();
  if(!cfg.token || !cfg.chatId) return; // 미설정 상태 — 조용히 건너뜀
  try{
    const url = `https://api.telegram.org/bot${cfg.token}/sendMessage`;
    const send_ = body => UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(body),
      muteHttpExceptions: true,
    });
    const res = send_({chat_id: cfg.chatId, text, parse_mode: 'HTML'});
    // 2026-12-31-d: 서식 때문에 거절(400)되면 알림이 조용히 사라지므로, 서식을 뺀 글로 한 번 더 보낸다.
    if(res && res.getResponseCode && res.getResponseCode() === 400) send_({chat_id: cfg.chatId, text: String(text).replace(/<\/?b>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')});
  } catch(e){
    Logger.log('텔레그램 발송 실패: ' + e);
  }
}
// [2026-11-20 추가] 자유입력 텍스트(운동명 등)를 HTML 메시지에 넣기 전 이스케이프.
// parse_mode:'HTML'에서 <b>·<code>처럼 우리가 직접 쓰는 태그는 그대로 두고, 사용자가
// 입력한 문자열에 <, >, & 가 들어 있으면 텔레그램 발송이 거부될 수 있어 그 부분만 변환.
function escapeHtml_(s){
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// [2026-11-20 추가] 텔레그램 한 메시지 글자수 한도(4,096자) 대응. 문단(\n\n) 단위로 잘라
// 한도를 넘지 않게 모아서 여러 건으로 나눠 보낸다(태그가 줄 중간에서 끊기지 않도록 줄 단위로만 자름).
const TELEGRAM_MAX_LEN_ = 4096;
function sendTelegramMessageSplit_(text){
  if(text.length <= TELEGRAM_MAX_LEN_){ sendTelegramMessage_(text); return; }
  const lines = text.split('\n');
  let chunk = '';
  lines.forEach(line => {
    const next = chunk ? chunk + '\n' + line : line;
    if(next.length > TELEGRAM_MAX_LEN_ && chunk){
      sendTelegramMessage_(chunk);
      chunk = line;
    } else {
      chunk = next;
    }
  });
  if(chunk) sendTelegramMessage_(chunk);
}








/**
 * [2026-08-06 추가] 부동소수점 오차 제거용 반올림 헬퍼(소수점 1자리).
 * "151.8 - 150" 같은 JS 부동소수점 연산 결과가 그대로 표시되던 문제(1번)를
 * 델타 계산과 누적합계 계산 양쪽에서 공통으로 방지하기 위해 사용.
 */
function round1_(n){
  return Math.round(n * 10) / 10;
}








/**
 * [2026-08-05 추가] index.html의 computeCalorieTarget/computeCarbTarget/parseVolume과
 * 동일한 공식을 Apps Script에도 이식한 헬퍼 모음. 텔레그램 식단 누적 알림에
 * "목표 대비 부족·초과분"을 표시하기 위해 사용.
 */
// [2026-09-19 수정, 개선안 20선 2번] 기존엔 이 세 값이 const라 클라이언트 설정탭(state.goals)과
// 완전히 무관한 하드코딩값이었음 — 정희님이 앱에서 단백질/탄수/심박존 목표를 바꿔도 텔레그램은
// 영원히 이 기본값 기준으로 델타를 계산해 알려주는 불일치가 있었음(20선 리포트 2번 항목).
// 이제 let으로 바꾸고, applyGoalsOverride_(ss)가 Meta의 goals를 읽어 이 값들을 갱신한다 —
// 클라이언트의 applyGoalOverrides_() 패턴과 동일한 구조.
const PROTEIN_TARGET_RANGE_DEFAULT_ = [140, 160]; // [2026-12-21] 130~160→140~160g(정희님 확정). 이전: 2026-11-07 140~170→130~160g(총 단백질 1.62g/kg 이상 추가 이득 없음, 제지방 57kg×2.3g≈131g)
// [2026-12-21] 단백질 기준은 날짜로 나눈다(상태 확정/잠정이 아님): 2026-12-21 미만 날짜·주는 옛 기준(체크 하한 120g·목표 130~160g) 그대로, 이후는 새 기준(하한 140g·목표 기본 140~160g).
// 앱 index.html·calc.py의 proteinRuleFor_/protein_rule_for와 같은 규칙. WeeklyScore 시트 열 이름 protein120Days는 그대로(시트 호환) — 값의 뜻은 "그 주 기준 하한 이상인 날 수".
const PROTEIN_RULE_CUTOFF_ = '2026-12-21';
const PROTEIN_GOAL_RULE_ = '2026-12-21'; // 설정에 저장한 단백질 목표의 규칙 표식 — 다르면 저장값 무시(앱과 같은 값)
const PROTEIN_RULE_OLD_ = {low: 120, targetLow: 130, targetHigh: 160};
function proteinRuleFor_(date){ // → {low: 점수 체크 하한, targetLow·targetHigh: 하루 목표}
  const d = String(date || '').slice(0, 10);
  if(d && d < PROTEIN_RULE_CUTOFF_) return PROTEIN_RULE_OLD_;
  return {low: 140, targetLow: PROTEIN_TARGET_RANGE_[0], targetHigh: PROTEIN_TARGET_RANGE_[1]};
}
// [2026-11-20 추가] 인바디 메시지에 "목표 달성 현황" 섹션을 넣을지 스위치만 구현(기본 false — 11-17 "일일 레포트는 사실만" 원칙).
const SHOW_GOAL_STATUS_ = false;
// [2026-11-21 추가] 저녁 요약에 "남은 요일로 채울 칸" 안내를 넣을지 스위치(기본 true, 정희님이 불편하면 false로 끄면 됨).
const SHOW_WEEK_REMAINING_ = true;
const KCAL_TARGET_MID_ = 2050, KCAL_BAND_LOW_ = 1900, KCAL_BAND_HIGH_ = 2200; // 2026-11-07: 칼로리 주 평균 기본 목표(밴드)
// [2026-11-07c] A안: 운동 가산은 주 단위 — 그 주(월~일) 운동 칼로리 합계가 2,300kcal를 넘으면 초과분의 60%를 하루 평균으로 환산해 더한다(앱 kcalWeekTarget_와 같은 규칙, 매월 점검에서 재보정).
const KCAL_EXTRA_BASE_WEEK_ = 2300, KCAL_EXTRA_FACTOR_ = 0.6, KCAL_BAND_HALF_ = 150;
const CARB_TARGET_RANGES_DEFAULT_ = { A:[130,150], B:[150,180], C:[180,210] };
// [2026-09-19 추가, 20선 13번] index.html FAT_GOALS와 동일하게 goals.fatGoals로 덮어쓸 수 있는
// 체지방률 목표 — computeGoalDriftAlertServer_가 "다음 목표"를 찾을 때 사용.
const FAT_GOALS_DEFAULT_ = [{label:"1차 목표", pct:20}, {label:"2차 목표", pct:18}];
let PROTEIN_TARGET_RANGE_ = PROTEIN_TARGET_RANGE_DEFAULT_;
let CARB_TARGET_RANGES_ = CARB_TARGET_RANGES_DEFAULT_;
let FAT_GOALS_ = FAT_GOALS_DEFAULT_;
const CARB_VOLUME_PR_RATIO_ = 0.4;
/** Meta의 goals(클라이언트 설정탭에서 저장한 JSON)를 읽어 PROTEIN_TARGET_RANGE_/
 *  CARB_TARGET_RANGES_/ZONE2_LOW_/ZONE2_HIGH_를 그 값으로 갱신. goals가 없거나 파싱 실패하면
 *  기본값을 유지(폴백). 단백질 자동계산 모드(perKgMin/perKgMax)면 InBody 최신 체중을 조회해
 *  클라이언트의 applyGoalOverrides_()와 동일한 방식으로 범위를 계산한다.
 *  텔레그램 메시지를 만드는 함수(notifyImmediate_/sendEveningDigest) 맨 앞에서 호출할 것. */
function applyGoalsOverride_(ss){
  PROTEIN_TARGET_RANGE_ = PROTEIN_TARGET_RANGE_DEFAULT_;
  CARB_TARGET_RANGES_ = CARB_TARGET_RANGES_DEFAULT_;
  ZONE2_LOW_ = ZONE2_LOW_DEFAULT_;
  ZONE2_HIGH_ = ZONE2_HIGH_DEFAULT_;
  FAT_GOALS_ = FAT_GOALS_DEFAULT_;
  let g;
  try{
    const raw = getMeta_(ss, 'goals');
    g = raw ? JSON.parse(raw) : null;
  }catch(e){ g = null; }
  if(!g || typeof g!=='object') return;
  // [2026-09-19 추가, 20선 13번] index.html의 FAT_GOALS 덮어쓰기(g.fatGoals)와 동일한 패턴.
  if(Array.isArray(g.fatGoals) && g.fatGoals.length){
    FAT_GOALS_ = g.fatGoals;
  }
  if(g.carbRanges){
    CARB_TARGET_RANGES_ = {
      A: g.carbRanges.A || CARB_TARGET_RANGES_DEFAULT_.A,
      B: g.carbRanges.B || CARB_TARGET_RANGES_DEFAULT_.B,
      C: g.carbRanges.C || CARB_TARGET_RANGES_DEFAULT_.C,
    };
  }
  if(g.cardioHR && g.cardioHR.min!=null && g.cardioHR.max!=null){
    ZONE2_LOW_ = g.cardioHR.min; ZONE2_HIGH_ = g.cardioHR.max;
  }
  const proteinRuleOk_ = !!(g.protein && g.protein.rule === PROTEIN_GOAL_RULE_); // 새 기준 이전에 저장된 값(140~170·130~160 등)은 무시
  if(proteinRuleOk_ && g.protein.mode==='auto' && g.protein.perKgMin && g.protein.perKgMax){
    const allInbody = readSheet_(ss, SHEETS.inbody).filter(r=>r.weight!=null).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const last = allInbody[allInbody.length-1];
    if(last && last.weight){
      PROTEIN_TARGET_RANGE_ = [Math.round(last.weight*g.protein.perKgMin), Math.round(last.weight*g.protein.perKgMax)];
      return;
    }
  }
  if(proteinRuleOk_ && g.protein.min!=null && g.protein.max!=null){
    PROTEIN_TARGET_RANGE_ = [g.protein.min, g.protein.max];
  }
}








function parseVolume_(v){
  if(v===null||v===undefined) return 0;
  if(typeof v==='number') return v;
  const n = Number(String(v).replace(/[^0-9.]/g,''));
  return isNaN(n) ? 0 : n;
}
// [2026-11-20 추가] meals에는 상위 지방 합계 칸이 없고 items[].fat에만 있다. items가 없거나
// 항목 중 하나라도 fat이 비어 있으면(일부만 더하면 총합처럼 보여 오해를 줄 수 있어) null(미기록)로 본다.
function mealsFatTotal_(mealRows){
  let sum = 0, any = false;
  for(const m of (mealRows || [])){
    const items = Array.isArray(m.items) ? m.items : [];
    if(!items.length) return null;
    for(const it of items){
      const f = dsNum_(it && it.fat);
      if(f === null) return null;
      sum += f; any = true;
    }
  }
  return any ? round1_(sum) : null;
}








// 칼로리 목표: base(BMR×1.5-550) + (EAT가 BMR×0.3 초과 시) 초과분×0.6 보정
// [2026-11-07] 기초대사·운동 보정 폐지: 주 평균 고정 목표 밴드(인자는 호환용으로 받고 무시)
function computeCalorieTarget_(bmr, eatKcal){
  return { targetLow: KCAL_BAND_LOW_, targetHigh: KCAL_BAND_HIGH_ }; // 기본 밴드(운동 가산 없음) — 실제 목표는 kcalWeekTargetOn_ 사용. 호환용으로만 남김
}
// 탄수화물 목표: 오늘 근력볼륨 vs 역대 PR의 40% 기준 A/B/C 3단계
// hasStrengthToday=false면 무조건 A등급(근력 없는 날)
function computeCarbTarget_(todayVolumeKg, prVolumeKg, hasStrengthToday){
  if(!hasStrengthToday){
    return { tier:'A', range: CARB_TARGET_RANGES_.A, reason:'근력 없는 날' };
  }
  if(!prVolumeKg || prVolumeKg<=0){
    return { tier:'B', range: CARB_TARGET_RANGES_.B, reason:'PR 데이터 없음(기본 B등급)' };
  }
  const threshold = prVolumeKg * CARB_VOLUME_PR_RATIO_;
  if(todayVolumeKg >= threshold){
    return { tier:'C', range: CARB_TARGET_RANGES_.C, reason:`볼륨 ${Math.round(todayVolumeKg)}kg ≥ PR40%(${Math.round(threshold)}kg)` };
  }
  return { tier:'B', range: CARB_TARGET_RANGES_.B, reason:`볼륨 ${Math.round(todayVolumeKg)}kg < PR40%(${Math.round(threshold)}kg)` };
}








// 델타 문자열: 하한 미달=섭취-하한(부족), 상한 초과=섭취-상한(초과), 범위 내="범위내"
// [2026-08-06 수정(1번)] round1_ 적용해서 부동소수점 오차 표시 제거.
function formatDelta_(value, low, high){
  const v = round1_(value);
  if(v < low) return `${round1_(v - low)} (부족)`;
  if(v > high) return `+${round1_(v - high)} (초과)`;
  return '범위내';
}








// 해당 날짜(또는 그 이전 가장 최근) InBody 기록에서 BMR을 찾음 — 오늘 인바디가
// 아직 없는 시점(예: 저녁 식단 알림인데 다음날 아침 인바디 전)이면 최근값을 대신 사용.
// [2026-10-16] 정희님이 제외 확정한 날(장염 탈수 등)의 BMR은 수분 왜곡값이라 건너뛰고, 직전 정상 측정의 BMR을 쓴다.
function findBmrForDate_(inbodyRows, date){
  const rows = (inbodyRows || []).filter(r => !isInbodyExcluded_(r));
  const sameDate = rows.find(r => r.date === date);
  if(sameDate && sameDate.bmr) return Number(sameDate.bmr);
  const past = rows
    .filter(r => r.date <= date && r.bmr)
    .sort((a,b) => b.date.localeCompare(a.date));
  return past.length ? Number(past[0].bmr) : null;
}


// [2026-10-26 신설] 칼로리 목표용 기초대사(B안). 하루 인바디의 BMR은 수분 때문에 흔들려(중앙값 9kcal, 최대 57kcal) 목표가 ×1.5로 증폭되므로
// 최근 유효 측정 7번 평균 제지방으로 계산한다. 인바디 BMR = 370 + 21.6 × 제지방(체중−체지방량) — 시트 110건 전부 검증된 식.
// 제외 확정일과 체중만 잰 날(체지방 없음)은 건너뛴다. 2026-10-27 이전 날짜는 예전 방식(findBmrForDate_)을 그대로 쓴다.
const BMR_SMOOTH_START_DATE_ = '2026-10-27';
const BMR_SMOOTH_N_ = 7;
function smoothedBmrForDate_(inbodyRows, date){
  const rows = (inbodyRows || [])
    .filter(r => r && !isInbodyExcluded_(r) && String(r.date) <= String(date) && dsNum_(r.weight) !== null && dsNum_(r.fat) !== null)
    .sort((a,b) => String(a.date).localeCompare(String(b.date)));
  if(!rows.length) return null;
  const lastN = rows.slice(-BMR_SMOOTH_N_);
  const ffm = lastN.reduce((s,r) => s + (dsNum_(r.weight) - dsNum_(r.fat)), 0) / lastN.length;
  return Math.round(370 + 21.6 * ffm);
}
function bmrForTargetOn_(inbodyRows, date){
  if(String(date) < BMR_SMOOTH_START_DATE_) return findBmrForDate_(inbodyRows, date);
  return smoothedBmrForDate_(inbodyRows, date) || findBmrForDate_(inbodyRows, date);
}








/**
 * [2026-08-06 추가(2번)] 해당 날짜 이전 가장 최근 InBody 기록을 찾음(전일 대비 계산용).
 * 반드시 "정확히 하루 전"이 아니라 그 이전의 가장 최근 측정치를 사용 — 인바디를
 * 매일 재지 않는 날(예: 8/2 결측)이 있어도 항상 비교 가능하도록.
 */
function findPrevInbody_(allInbody, date){
  const past = allInbody
    .filter(r => r.date < date && r.weight != null && !isInbodyExcluded_(r)) // 2026-11-20: 제외 확정일은 직전 비교 기준에서도 건너뜀
    .sort((a,b) => b.date.localeCompare(a.date));
  return past.length ? past[0] : null;
}








/** 2026-12-31-d: 전일 대비용 — 칸마다 '그 값이 있는' 직전 기록에서 가져온다(직전이 체중만 잰 날이어도 골격근 +32kg처럼 나오지 않게). 기록이 없으면 null. */
function prevInbodyFields_(allInbody, date){
  const w = findPrevInbody_(allInbody, date);
  if(!w) return null;
  const out = {date: w.date, weight: w.weight};
  ['muscle','fat','fatPct'].forEach(k => { const p = findPrevInbody_(allInbody.filter(r => dsNum_(r[k]) !== null), date); out[k] = p ? p[k] : null; });
  return out;
}

/**
 * [2026-08-06 추가(7번)] 프로그램 시작일(가장 오래된 InBody 기록)을 찾음.
 * 골격근손실비율(SURMOUNT-1 방식) 계산 시 분모/분자의 기준점으로 사용.
 */
function getStartInbody_(allInbody){
  const sorted = allInbody.filter(r => r.weight != null && !isInbodyExcluded_(r)).sort((a,b) => a.date.localeCompare(b.date)); // 2026-10-13: 제외분은 시작점 후보에서 제외
  return sorted.length ? sorted[0] : null;
}








/**
 * [2026-10-13 추가] 인바디 "제외 확정" 공통 함수. 앱 index.html의 isExcluded_/validInbody와 같은 규칙:
 * exclude가 true(또는 문자열 TRUE)일 때만 제외, false·'보류'·빈 값은 평균에 포함.
 */
function isInbodyExcluded_(r){
  return !!r && (r.exclude === true || r.exclude === 'TRUE' || r.exclude === 'true');
}
function validInbody_(rows){
  return (rows || []).filter(r => !isInbodyExcluded_(r));
}
function toIsoStr_(v){
  if(v && typeof v.toISOString === 'function') return v.toISOString(); // Date(시트가 날짜로 바꾼 값 포함)
  return v === null || v === undefined ? '' : String(v);
}
/** 제외 결정 시각 → 초 단위 숫자(없거나 못 읽으면 0) */
function excludeAtSec_(v){
  const t = Date.parse(toIsoStr_(v));
  return isNaN(t) ? 0 : Math.floor(t / 1000);
}
/**
 * 들어오는 인바디 배열을 시트에 쓰기 전에 정리(원본 배열은 건드리지 않고 복사본 반환).
 * ① exclude를 정하면서 excludeAt이 없으면(채팅이 보낸 제외) 지금 시각을 기록
 * ② 시트에 같은 날짜의 결정(excludeAt)이 이미 있으면, 들어온 결정 시각이 더 늦을 때만 덮어쓰고 아니면 시트 값을 유지
 *    (exclude 키가 아예 없는 업로드·결정 시각이 옛날인 앱 push가 제외 표시를 지우지 못하게 함 — 크레아틴 유지 처리와 같은 이유)
 */
// 2026-12-05b: 앱·채팅 업로드가 이 키를 아예 안 보내면(undefined) 시트 값을 그대로 둔다. null을 보내면 지움.
const IB_KEEP_COLS_ = ['bodyType','inbodyScore','bmi','whr','visceral','legLevel','muscleMass','bodyShape','balance'];
function normalizeIncomingInbody_(ss, rows){
  if(!rows || !rows.length) return rows;
  let existing = null;
  const nowIso = new Date().toISOString();
  return rows.map(r => {
    if(!r) return r;
    const out = Object.assign({}, r);
    const decided = out.exclude !== undefined && out.exclude !== null && out.exclude !== '';
    if(decided && !out.excludeAt) out.excludeAt = nowIso;
    if(existing === null) existing = readSheet_(ss, SHEETS.inbody);
    const prev = existing.filter(x => x.date === out.date)[0];
    if(prev && prev.excludeAt){
      const incomingAt = excludeAtSec_(out.excludeAt); // 2026-12-23a: '…+09:00'과 '…Z'가 섞여도 실제 시각으로 비교
      const prevAt = excludeAtSec_(prev.excludeAt);
      if(!(incomingAt > prevAt)){
        out.exclude = prev.exclude;
        out.excludeReason = prev.excludeReason;
        out.excludeAt = prev.excludeAt;
      }
    }
    return out;
  });
}
/**
 * [2026-08-06 추가(7번)] MA7(직전 7건) vs 그 이전 7건 비교.
 * date 이하의 기록만 사용(미래 데이터 누수 방지), 날짜 오름차순 정렬 후 뒤에서 7개씩 슬라이스.
 * 총 기록이 8건 미만이면(비교 자체가 무의미) null 반환.
 *
 * [2026-09-24 수정] 체중만 있고 골격근/체지방/체지방률이 빈칸인 레코드(여행 중 체중계만
 * 기록한 날 등)가 최근 7건 윈도우에 섞이면, 기존 avg() 헬퍼가 Number(null||0)으로 빈칸을
 * 0으로 계산해 MA7이 터무니없이 낮게 나오는 버그가 있었음(실사고 2026-09-24 — 텔레그램
 * 알림에 "MA7 골격근 18.6kg, -4.5kg" 같은 오탐이 발송됨). 날짜 정렬 로직 자체는 원래도
 * 정상이었으므로 그대로 두고, 필드별로 실제 값이 있는 레코드만 걸러 평균을 내도록 변경.
 * 유효값이 하나도 없으면 그 필드는 null 반환(호출부에서 "판단 보류"로 처리).
 */
function computeInbodyMA7Compare_(allInbody, date){
  const sorted = allInbody
    .filter(r => r.date <= date && r.weight != null && !isInbodyExcluded_(r)) // 2026-10-13: 제외 확정분은 건너뜀(유효 측정만 7건씩)
    .sort((a,b) => a.date.localeCompare(b.date));
  if(sorted.length < 8) return null;








  const current = sorted.slice(-7);
  const previous = sorted.slice(-14, -7);
  if(previous.length < 1) return null;








  const avgValid_ = (arr, key) => {
    const valid = arr.filter(r => r[key] != null && r[key] !== '' && !isNaN(Number(r[key])));
    if(!valid.length) return null;
    return { avg: valid.reduce((s,r) => s + Number(r[key]), 0) / valid.length, validCount: valid.length };
  };
  const fields = ['weight','muscle','fat','fatPct'];
  const result = { currentCount: current.length, previousCount: previous.length };
  fields.forEach(f => {
    const cur = avgValid_(current, f);
    const prev = avgValid_(previous, f);
    if(!cur || !prev){
      result[f] = null;
    } else {
      result[f] = { current: cur.avg, previous: prev.avg, delta: cur.avg - prev.avg, validCount: cur.validCount };
    }
  });
  return result;
}

// [2026-11-20 추가] 메시지 표시용: MA7 "최근 7번" 창에 들어간 날짜와, 그 구간에서 제외 확정으로
// 빠진 날짜를 보여주기 위한 보조 함수. computeInbodyMA7Compare_의 산식(평균·비교)은 그대로 두고,
// 표시 문구(산입 N건·제외 날짜)만 보강하기 위해 같은 필터·정렬 규칙을 따로 한 번 더 계산한다.
function inbodyMA7Window_(allInbody, date){
  const validSorted = allInbody
    .filter(r => r.date <= date && r.weight != null && !isInbodyExcluded_(r))
    .sort((a,b) => a.date.localeCompare(b.date));
  if(validSorted.length < 8) return null;
  const dates = validSorted.slice(-7).map(r => r.date);
  const minD = dates[0], maxD = dates[dates.length - 1];
  const excluded = allInbody
    .filter(r => isInbodyExcluded_(r) && r.date >= minD && r.date <= maxD)
    .map(r => r.date)
    .sort();
  return { dates: dates, excluded: excluded };
}
// [2026-11-21 추가] 누적 기록이 8건 미만이라 computeInbodyMA7Compare_(비교 포함)가 null을 반환할 때,
// "현재 유효 n/7건" 건수만 보여주기 위한 보조 계산(비교·평균값은 만들지 않음 — 그 경우 변화는 출력하지 않는다).
function inbodyCurrentAvgPartial7_(allInbody, date){
  const sorted = allInbody
    .filter(r => r.date <= date && r.weight != null && !isInbodyExcluded_(r))
    .sort((a,b) => a.date.localeCompare(b.date));
  return { count: sorted.slice(-7).length };
}
// [2026-11-20 추가] 최근 N번(14·30) 유효 측정 평균. MA7과 같은 "유효 측정 N건" 규칙이지만
// 비교 기준(직전 N건)은 요청서에서 요구하지 않아 계산하지 않음 — 그만큼 실수로 쓰는 일을 막는다.
function computeInbodyNAvg_(allInbody, date, n){
  const sorted = allInbody
    .filter(r => r.date <= date && r.weight != null && !isInbodyExcluded_(r))
    .sort((a,b) => a.date.localeCompare(b.date));
  if(sorted.length < n) return { count: sorted.length, need: n, fields: null };
  const windowRows = sorted.slice(-n);
  const fields = {};
  ['weight','muscle','fat','fatPct'].forEach(f => {
    const valid = windowRows.filter(r => r[f] != null && r[f] !== '' && !isNaN(Number(r[f])));
    fields[f] = valid.length ? { avg: round1_(valid.reduce((s,r) => s + Number(r[f]), 0) / valid.length), validCount: valid.length } : null;
  });
  return { count: n, need: n, fields: fields };
}
function formatInbodyNAvgLine_(res, label){
  if(!res || !res.fields) return `최근 ${label}번 평균: 데이터 부족(${res ? res.count : 0}/${label})`;
  const f = res.fields;
  const part = (name, obj, unit) => obj ? `${name} ${obj.avg}${unit}` : `${name} 판단보류`;
  return `최근 ${label}번 평균: ` + [part('체중', f.weight, 'kg'), part('골격근', f.muscle, 'kg'), part('체지방', f.fat, 'kg'), part('체지방률', f.fatPct, '%')].join(' · ');
}
// [2026-11-20 추가] "목표 달성 현황" 섹션 스위치(SHOW_GOAL_STATUS_, 기본 OFF). 켜질 때도
// 단일 측정값이 아니라 MA7 평균으로만 현재 목표(골격근 33kg·체지방률 16~17%·체중 69~70kg) 대비를 보여준다.
function buildGoalStatusLine_(ma7){
  if(!ma7 || !ma7.muscle || !ma7.weight || !ma7.fatPct) return null;
  return `🎯 목표 대비(MA7 기준): 골격근 ${round1_(ma7.muscle.current)}/33kg · 체지방률 ${round1_(ma7.fatPct.current)}%(목표 16~17%) · 체중 ${round1_(ma7.weight.current)}/69~70kg`;
}






/**
 * [2026-08-06 추가(7번)] 골격근손실비율(SURMOUNT-1 방식): 골격근 %감소율 ÷ 체중 %감소율.
 * 시작일 실측값 대비, 현재는 MA7 평균값을 사용(단일측정치 노이즈 완화).
 * 체중 감소율이 0 이하(감량 정체/증가)면 비율 자체가 의미 없으므로 null 반환.
 */
function computeMuscleLossRatio_(startRec, ma7CurrentWeight, ma7CurrentMuscle){
  if(!startRec || !startRec.weight || !startRec.muscle) return null;
  const weightLossPct = (startRec.weight - ma7CurrentWeight) / startRec.weight * 100;
  const muscleLossPct = (startRec.muscle - ma7CurrentMuscle) / startRec.muscle * 100;
  if(weightLossPct <= 0) return null;
  return { weightLossPct, muscleLossPct, ratio: muscleLossPct / weightLossPct };
}








const MUSCLE_LOSS_RATIO_THRESHOLD_ = 0.51;
const MUSCLE_MA7_ROLLBACK_DELTA_ = -0.3;

// [2026-11-22 추가] 인바디 "📊분석요약" 상수(요청문 "변경 3" — 정희님이 아직 확정하지 않은 문구/기준값들.
// 전부 한 곳에 모아 둬서 나중에 이 블록만 고치면 되게 함). 점수·칼로리·기존 롤백·손실비율 기준은 그대로.
const INBODY_WEIGHT_SMALL_CHANGE_KG_ = 0.2; // 근거2: 7번 평균의 직전 7번 대비 "체중 변화가 작다" 판정 기준(kg). 정희님 확정 없어 임의 설정(2026-11-22).
const INBODY_SAFETY_OK_TITLE_ = '• 안전 지표 (모두 기준 이내)';
const INBODY_SAFETY_WARN_TITLE_ = '⚠️ 안전 지표 (기준 초과 있음)'; // 임시 문구, 수정 가능(요청문 안내)
// 골격근(up/down/flat) × 체지방(up/down) 7번 평균 변화 방향 조합 → 결론 문구(임시, 요청문 표 그대로 + flat 두 칸은 정희님 확정 전 임시 문구)
const INBODY_CONCLUSION_TABLE_ = {
  up_down:   '7번 평균 기준 체성분 개선 유지\n(근육↑ 지방↓)',
  up_up:     '근육 증가, 지방도\n함께 증가',
  down_down: '지방 감소, 근육도\n함께 감소',
  down_up:   '체성분 악화 신호',
  flat_down: '골격근 변화 없음,\n체지방 감소 흐름',
  flat_up:   '골격근 변화 없음,\n체지방 증가 주의'
};








/**
 * [2026-08-06 추가(7번)] 인바디 즉시알림용 규칙기반(A안, 템플릿) 분석 코멘트 생성.
 * ⚠️ 진짜 AI 분석이 아니라 정해진 조건문 조합입니다 — 질병/컨디션 등 텍스트 맥락은
 * 반영하지 못하므로, 특이 상황 해석은 채팅에서 별도로 받아야 합니다.
 *
 * [2026-09-24 수정] computeInbodyMA7Compare_가 이제 필드별로 null을 반환할 수 있으므로
 * (골격근/체지방/체지방률 유효값 부족 시), ma7.muscle 등이 null인 경우를 명시적으로
 * 처리해서 "판단보류"로 표시하도록 수정. 이전엔 이 케이스를 구분하지 못하고 0으로 계산된
 * 값을 그대로 정상 수치처럼 취급해 잘못된 경고를 냈음.
 */
// [2026-11-22 수정] 요청문(텔레그램 메시지 양식 변경)에 따라 "[분석]" 4줄을 "📊분석요약"
// (결론/근거1/근거2/안전 지표/오늘) 구조로 전면 교체. 계산값(ma7·롤백·손실비율)은 그대로
// 재사용하고, 14번 평균 대비 차이(근거1 괄호)만 새로 계산한다 — "7번 평균 − 14번 평균"
// 뺄셈뿐이고, computeInbodyNAvg_(이미 있는 14건 평균 계산 함수)가 돌려준 값을 그대로 빼는
// 것이라 새 통계식을 만든 건 아니다. n14가 null(14건 미달)이면 그 괄호만 생략한다.
// 수분 노이즈 caveat와 "오늘" 하루 변동 판정은 기존 로직을 그대로 재사용한다.
function buildInbodyAnalysisComment_(r, prevRec, ma7, startRec, waterCaveat, n14){
  const blocks = [];
  const hasMA7 = ma7 && ma7.weight && ma7.muscle && ma7.fat && ma7.fatPct;
  const sign_ = n => n > 0 ? 1 : (n < 0 ? -1 : 0);

  if(hasMA7){
    const muscleMA7Delta = round1_(ma7.muscle.delta);
    const fatMA7Delta = round1_(ma7.fat.delta);
    const weightMA7Delta = round1_(ma7.weight.delta);
    const fatPctMA7Delta = round1_(ma7.fatPct.delta);

    // ✅ 결론 — 골격근·체지방 7번 평균(직전 7번 대비) 변화 방향 조합(상수표 INBODY_CONCLUSION_TABLE_, 요청문 표 그대로)
    const muscleDir = sign_(muscleMA7Delta) > 0 ? 'up' : (sign_(muscleMA7Delta) < 0 ? 'down' : 'flat');
    const fatDir = fatMA7Delta > 0 ? 'up' : 'down';
    const conclusionKey = muscleDir === 'flat' ? `flat_${fatDir}` : `${muscleDir}_${fatDir}`;
    blocks.push(`✅ 결론\n${INBODY_CONCLUSION_TABLE_[conclusionKey]}`);

    // • 근거 1 — 7번 평균 변화 + (있으면) 14번 평균 대비 같은/다른 방향
    let ev1 = `골격근 ${formatSignedDelta_(muscleMA7Delta)}kg, 체지방 ${formatSignedDelta_(fatMA7Delta)}kg`;
    if(n14 && n14.fields && n14.fields.muscle && n14.fields.fat){
      const muscleVs14 = round1_(ma7.muscle.current - n14.fields.muscle.avg);
      const fatVs14 = round1_(ma7.fat.current - n14.fields.fat.avg);
      const muscleSame = sign_(muscleMA7Delta) === sign_(muscleVs14);
      const fatSame = sign_(fatMA7Delta) === sign_(fatVs14);
      const dirPhrase = (muscleSame && fatSame) ? '같은 방향' : ((!muscleSame && !fatSame) ? '다른 방향' : '방향 엇갈림');
      ev1 += `\n14번 평균 대비로도 ${dirPhrase}\n(골격근 ${formatSignedDelta_(muscleVs14)}kg, 체지방 ${formatSignedDelta_(fatVs14)}kg)`;
    }
    blocks.push(`• 근거 1\n${ev1}`);

    // • 근거 2 — 체중 변화폭(INBODY_WEIGHT_SMALL_CHANGE_KG_ 기준 "작다" 판정) + 체지방률 방향
    const weightPhrase = Math.abs(weightMA7Delta) <= INBODY_WEIGHT_SMALL_CHANGE_KG_
      ? '변화폭이 작고'
      : (weightMA7Delta > 0 ? '증가했고' : '감소했고');
    const fatPctPhrase = fatPctMA7Delta > 0 ? '증가' : (fatPctMA7Delta < 0 ? '감소' : '유지');
    blocks.push(`• 근거 2\n체중 ${formatSignedDelta_(weightMA7Delta)}kg은 ${weightPhrase}\n체지방률은 ${formatSignedDelta_(fatPctMA7Delta)}%p ${fatPctPhrase}`);

    // 안전 지표 — 기존 롤백 판정(기준 도달/초과/이내)·손실비율 기준값 그대로 재사용.
    // 롤백이 "기준 도달"이거나 "기준 초과"면, 손실비율이 기준을 넘으면 각각 ⚠️ 표시하고
    // 둘 중 하나라도 걸리면 제목을 INBODY_SAFETY_WARN_TITLE_로 바꾼다(정희님 확정, 기존 ⚠️ 표시 방식과 동일).
    const rollbackVerdict = muscleMA7Delta === MUSCLE_MA7_ROLLBACK_DELTA_ ? '기준 도달'
      : (muscleMA7Delta < MUSCLE_MA7_ROLLBACK_DELTA_ ? '기준 초과' : '기준 이내');
    const rollbackWarn = rollbackVerdict !== '기준 이내';
    const ratioInfo = computeMuscleLossRatio_(startRec, ma7.weight.current, ma7.muscle.current);
    const ratioWarn = !!(ratioInfo && ratioInfo.ratio > MUSCLE_LOSS_RATIO_THRESHOLD_);
    let safety = `${(rollbackWarn || ratioWarn) ? INBODY_SAFETY_WARN_TITLE_ : INBODY_SAFETY_OK_TITLE_}\n`;
    safety += `${rollbackWarn ? '⚠️ ' : ''}골격근 롤백 ${formatSignedDelta_(muscleMA7Delta)}kg\n(기준 ${MUSCLE_MA7_ROLLBACK_DELTA_}kg)`;
    if(ratioInfo){
      safety += `\n${ratioWarn ? '⚠️ ' : ''}손실비율 ${Math.round(ratioInfo.ratio * 100) / 100}\n(기준 ${MUSCLE_LOSS_RATIO_THRESHOLD_})`;
    }
    blocks.push(safety);
  } else if(ma7){
    blocks.push('⚠️ 판단 보류\n최근 7건 중 골격근·체지방\n실측값이 부족해 이번엔\n분석을 보류합니다.');
  }

  // • 오늘 — 하루 변동(기존 "혼조" 판정 재사용: 추세와 어긋나는 하루치는 판단에서 제외)
  if(prevRec && [r.muscle, r.fat, prevRec.muscle, prevRec.fat].every(v => dsNum_(v) !== null)){ // 2026-12-31-d: 체중만 잰 날은 이 줄을 만들지 않음
    const muscleDelta = round1_(r.muscle - prevRec.muscle);
    const fatDelta = round1_(r.fat - prevRec.fat);
    const weightDelta = round1_(r.weight - prevRec.weight);
    const mixed = !((muscleDelta >= 0 && fatDelta <= 0) || (muscleDelta < 0 && fatDelta > 0));
    if(mixed){
      blocks.push(`• 오늘\n체중 ${formatSignedDelta_(weightDelta)} / 체지방 ${formatSignedDelta_(fatDelta)}는\n7번 평균과 다른 하루 변동\n추세 판단에서 제외`);
    }
  }

  if(waterCaveat){
    blocks.push('⚠️ 전날 음주·과식 기록이 있어\n오늘 수치에 수분 영향이\n섞여 있을 수 있어요.');
  }

  return blocks.length ? blocks.join('\n\n') : '';
}
/** 부호 포함 숫자 문자열(+/-) 포맷 — 0은 "0.0"으로 표시 */
function formatSignedDelta_(n){
  if(n > 0) return `+${n}`;
  if(n === 0) return '0.0';
  return `${n}`;
}
// [2026-11-21 추가] 날짜 문자열(YYYY-MM-DD) → "M/D(요일)" 표시 변환(표시용, 저장값은 그대로 둠).
const WEEKDAY_KO_ = ['일','월','화','수','목','금','토'];
function formatMonthDayWeekday_(dateStr){
  const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00Z');
  if(isNaN(d.getTime())) return String(dateStr);
  return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '(' + WEEKDAY_KO_[d.getUTCDay()] + ')';
}
function weekdayKo_(dateStr){
  const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00Z');
  return isNaN(d.getTime()) ? '' : WEEKDAY_KO_[d.getUTCDay()];
}








/**
 * [2026-08-06 추가(3번)] note 문자열에서 "평균심박XXXbpm" 패턴을 추출.
 * 여러 세션이 한 note에 섞여 있으면 첫 매치만 잡히므로, 순수 유산소(part==='유산소')
 * 세션에만 사용하도록 호출부에서 제한함(혼합 세션은 오귀속 위험이 있어 제외).
 */
function extractAvgHeartRate_(note){
  if(!note) return null;
  const m = String(note).match(/평균심박\s*(\d+)\s*bpm/);
  return m ? Number(m[1]) : null;
}








// [2026-09-19 수정, 개선안 20선 2번] const→let, applyGoalsOverride_ 참고(위 PROTEIN_TARGET_RANGE_ 주석).
const ZONE2_LOW_DEFAULT_ = 105;
const ZONE2_HIGH_DEFAULT_ = 125;
let ZONE2_LOW_ = ZONE2_LOW_DEFAULT_;
let ZONE2_HIGH_ = ZONE2_HIGH_DEFAULT_;








function formatZoneStatus_(hr){
  if(hr == null) return '';
  if(hr < ZONE2_LOW_) return `\n평균심박 ${hr}bpm ⚠️ 존 미달 (목표 ${ZONE2_LOW_}-${ZONE2_HIGH_}bpm, ${hr - ZONE2_LOW_}bpm)`;
  if(hr > ZONE2_HIGH_) return `\n평균심박 ${hr}bpm ⚠️ 존 초과 (목표 ${ZONE2_LOW_}-${ZONE2_HIGH_}bpm, +${hr - ZONE2_HIGH_}bpm)`;
  return `\n평균심박 ${hr}bpm ✅ 존 준수 (목표 ${ZONE2_LOW_}-${ZONE2_HIGH_}bpm)`;
}








/** 델타 문자열로부터 목표 달성 여부 배지(✅/⚠️부족/⚠️초과)를 만듦(5번, 저녁요약 총평용) */
function goalStatusLabel_(delta){
  if(delta === '범위내') return '✅';
  if(delta.indexOf('부족') !== -1) return '⚠️부족';
  if(delta.indexOf('초과') !== -1) return '⚠️초과';
  return '⚠️';
}








// ============================================================================
// [2026-10-04 추가] 하루 점수(100점 만점) — 헤더 주석의 설명 참고.
// 이 구간의 계산 함수(dsXxx_, computeDailyScoreCore_)는 채팅용 calc.py daily_score와 같은 공식이다.
// 한쪽을 고치면 반드시 다른 쪽과 daily_score_vectors.json(36건)으로 다시 맞춰볼 것.
// ============================================================================
const DAILY_SCORE_VERSION_ = '2026-11-09'; // 11-09: 보조운동 7일 중 5일 +1 보너스 폐지(옛 하루 점수 참고용). 이전 10-31: 보조운동은 근력일로 세지 않고 7일 중 5일 이상이면 근력일 +1(입력 규칙 변경, 점수 공식·배점은 동일). 10-26: 10-26: 목표용 BMR 입력만 변경(2026-10-27분부터 최근 7번 평균 기준, 공식은 동일). 10-16: 질병·회복일(specialDayType='illness')은 점수 산출 안 함(공식은 10-05와 동일)
const DAILY_SCORE_START_DATE_ = '2026-10-03'; // 이 날짜 이전은 점수를 매기지 않음(정희님 컨펌)








/**
 * [2026-10-05-b 추가] 식단 메모에서 크레아틴 복용을 읽는다. 반환: 복용 g(숫자) 또는 null(복용 표시 없음/부정 표현).
 * 규칙: "크레아틴"(또는 creatine) 바로 뒤에 "N g"가 있으면 그 값, 없으면 기본 3g. 바로 뒤에 부정 표현이 있으면 복용 아님.
 * 숫자를 멋대로 추측하지 않는 최소 규칙만 사용 — 키워드 + 바로 뒤 "숫자g"만 본다.
 */
const CREATINE_DEFAULT_G_ = 3;
function creatineGramsFromNote_(note){
  const s = String(note === null || note === undefined ? '' : note);
  const re = /크레아틴|creatine/gi;
  let m;
  while((m = re.exec(s)) !== null){
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 14);
    // 2026-10-18: "크레아틴 미확인"처럼 복용 여부를 모르는 표현도 복용으로 읽혀 하루 점수 기록·보조 5점이 잘못 붙던 문제(2026-10-08·09) — 앱 index.html과 같은 규칙.
    if(/^\s*[:=]?\s*(미복용|미섭취|미기록|미확인|모름|불명|불확실|확인\s*(?:안|전|필요|불가)|안\s*먹|못\s*먹|안\s*함|없음|스킵|패스|\?|X\b|x\b)/.test(after)) continue;
    const g = /^\s*[:=]?\s*(\d+(?:\.\d+)?)\s*g/i.exec(after);
    return g ? Number(g[1]) : CREATINE_DEFAULT_G_;
  }
  return null;
}
/** 식단 한 건의 크레아틴 g: 크레아틴 칸이 0보다 크면 그 값, 아니면 메모에서 읽은 값, 없으면 0 */
function mealCreatineGrams_(m){
  const n = Number(m && m.creatine);
  if(n > 0) return n;
  const g = creatineGramsFromNote_(m && m.note);
  return g > 0 ? g : 0;
}
/**
 * 들어온 식단 배열을 시트에 쓰기 전에 정리(원본 배열은 건드리지 않고 복사본 반환).
 * ①creatine 칸이 비어 있고 메모에 크레아틴이 있으면 칸을 채움 ②creatine 키 자체가 없는 업로드(채팅)는 시트에 이미 있는 같은 날짜의 크레아틴 값을 유지.
 */
function normalizeIncomingMeals_(ss, meals){
  if(!meals || !meals.length) return meals;
  let existing = null;
  return meals.map(m => {
    if(!m) return m;
    const out = Object.assign({}, m);
    if(out.estimated === undefined || out.errorPct === undefined){
      if(existing === null) existing = readLive_(ss, 'meals');
      const prevE = existing.filter(r => r.date === out.date && (r.estimated !== null || r.errorPct !== null))[0];
      if(prevE){
        if(out.estimated === undefined && prevE.estimated !== null) out.estimated = prevE.estimated;
        if(out.errorPct === undefined && prevE.errorPct !== null) out.errorPct = prevE.errorPct;
      }
    }
    if(!(Number(out.creatine) > 0)){
      const g = creatineGramsFromNote_(out.note);
      if(g > 0) out.creatine = g;
      else if(out.creatine === undefined){
        if(existing === null) existing = readLive_(ss, 'meals');
        const prev = existing.filter(r => r.date === out.date && Number(r.creatine) > 0)[0];
        if(prev) out.creatine = Number(prev.creatine);
      }
    }
    return out;
  });
}
/** 시트 Meals에 이미 있는 행 중 creatine 칸이 비었고 메모에 크레아틴이 있는 행을 채운다. 반환: 채운 날짜 목록 */
function backfillMealCreatine_(ss){
  const sh = getOrCreateSheet_(ss, SHEETS.meals.name, SHEETS.meals.cols);
  const values = sh.getDataRange().getValues();
  if(values.length < 2) return [];
  const header = values[0];
  const di = header.indexOf('date'), ni = header.indexOf('note'), ci = header.indexOf('creatine');
  if(di < 0 || ni < 0 || ci < 0) return [];
  const filled = [];
  for(let i = 1; i < values.length; i++){
    if(Number(values[i][ci]) > 0) continue;
    const g = creatineGramsFromNote_(values[i][ni]);
    if(g > 0){
      sh.getRange(i + 1, ci + 1).setValue(g);
      invalidateSheetCache_(SHEETS.meals.name);
      let d = values[i][di];
      if(d instanceof Date) d = Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      filled.push(String(d));
    }
  }
  return filled;
}








function dsNum_(v){
  if(v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/,/g, '').replace(/kg/g, ''));
  return isNaN(n) ? null : n;
}
/** 근력 세션 = 볼륨>0 이거나, 순수 유산소가 아니면서 종목(exercises) 기록이 있는 세션 */
// [2026-10-31] 보조운동(part가 정확히 '보조운동': 밴드 턱걸이·매달리기 등)은 그날 근력으로도, 최근 7일 근력일로도 세지 않는다.
// [2026-11-09b] 옛 "보조운동 7일 중 5일 → 근력일 +1" 보너스는 폐지(주간 점수의 턱걸이 유효 세트 규칙으로 대체).
function dsIsAux_(w){ return String((w && w.part) || '').trim() === '보조운동'; }
function dsIsStrength_(w){
  if(dsIsAux_(w)) return false;
  const vol = dsNum_(w.volume);
  if(vol && vol > 0) return true;
  if(String(w.part || '').trim() === '유산소') return false;
  return Array.isArray(w.exercises) && w.exercises.length > 0;
}
/** 인정 유산소 = part가 정확히 '유산소' AND 평균심박 105 이상 AND 20분 이상(구조화 필드만, 없으면 불인정) */
function dsIsQualifyingCardio_(w){
  // [2026-11-07] 30분 이상 또는 3km 이상(평균심박 조건 폐지) — 주간 점수 wsIsCardio_와 같은 기준
  // [2026-11-15] 걷기 속도 조건 추가(cardioCreditInfo_ 참고). 판정 내용은 앱 cardioCreditInfo_와 같다.
  return cardioCreditInfo_(w).ok;
}
/**
 * [2026-11-15] 인정 유산소 판정과 미인정 사유(앱 index.html의 cardioCreditInfo_와 같은 규칙 — 바꿀 때 양쪽을 같이 고친다)
 * ① part가 정확히 '유산소' ② 운동시간 30분 이상 또는 거리 3km 이상(시트 칸만 읽고 메모는 읽지 않는다)
 * ③ 걷기 보강(2026-11-11 승인, 2026-11-15 확정): CARDIO_WALK_RULE_START_ 이후 날짜의 걷기·산책·러닝머신은
 *    평균속도 4.0km/h 이상 또는 분당 100보 이상이어야 한다. 인클라인(경사) 러닝머신·골프·사이클 등은 적용하지 않는다(정희님 확정 2026-11-15).
 *    속도를 계산할 칸(거리 또는 걸음수)이 없으면 막지 않고 인정하되 사유에 "속도 확인 불가"를 남긴다.
 * 반환: {ok, reason, dur, km, speed, cadence, walk}
 */
const CARDIO_WALK_RULE_START_ = '2026-11-16';     // 이 날짜(월)부터 속도 조건 적용 — 이전 주 점수는 바뀌지 않는다
const CARDIO_WALK_MIN_KMH_ = 4.0, CARDIO_WALK_MIN_SPM_ = 100;
function cardioIsWalkLike_(w){
  const name = String((w && w.name) || '');
  if(/인클라인|경사|골프|사이클|자전거|계단/.test(name)) return false;
  return /걷기|산책|도보|워킹|러닝머신|리닝머신|트레드밀|walk|treadmill/i.test(name);
}
function cardioCreditInfo_(w){
  const out = {ok: false, reason: '', dur: null, km: null, speed: null, cadence: null, walk: false};
  if(!w || String(w.part || '').trim() !== '유산소'){ out.reason = "구분이 '유산소'가 아님"; return out; }
  const dur = dsNum_(w.durationMin), km = dsNum_(w.distanceKm), steps = dsNum_(w.treadmillSteps);
  out.dur = dur; out.km = km;
  if(dur === null && km === null){ out.reason = '운동시간·거리 칸이 비어 있음'; return out; }
  if(!((dur !== null && dur >= 30) || (km !== null && km >= 3))){
    out.reason = '30분·3km 미만(' + (dur !== null ? Math.round(dur) + '분' : '시간 없음') + (km !== null ? '·' + km + 'km' : '') + ')';
    return out;
  }
  const dt = String(w.date || '').slice(0, 10);
  out.walk = cardioIsWalkLike_(w) && /^\d{4}-\d{2}-\d{2}$/.test(dt) && dt >= CARDIO_WALK_RULE_START_;
  if(out.walk && dur && dur > 0){
    if(km !== null && km > 0) out.speed = Math.round(km / (dur / 60) * 10) / 10;
    if(steps !== null && steps > 0) out.cadence = Math.round(steps / dur);
  }
  if(out.walk){
    if(out.speed === null && out.cadence === null){ out.ok = true; out.reason = '속도 확인 불가(거리·걸음수 칸 없음) — 인정'; return out; }
    if(!((out.speed !== null && out.speed >= CARDIO_WALK_MIN_KMH_) || (out.cadence !== null && out.cadence >= CARDIO_WALK_MIN_SPM_))){
      out.reason = '걷기 속도 미달(' + [out.speed !== null ? out.speed + 'km/h' : '', out.cadence !== null ? '분당 ' + out.cadence + '보' : ''].filter(Boolean).join('·') + ', 기준 4.0km/h 또는 분당 100보)';
      return out;
    }
  }
  out.ok = true;
  return out;
}
/** 범위 내=full, 범위 밖 gap이 nearGap 이내=near, midGap 이내=mid(없으면 null), 그 외 0 */
/**
 * [2026-10-05 추가] 허용오차 + 선형 감점 채점. 목표 범위(low~high) 밖이라도 허용오차(tol) 이내면 만점,
 * 그 너머는 허용 가장자리 기준 이탈량(outGap)에 비례해 full에서 0점까지 직선으로 줄어든다(decayWidth만큼 벗어나면 0점).
 * 반환: {points(소수 2자리), inRange(원래 목표 범위 안), inTol(허용오차까지 포함해 만점), over(상한 쪽 이탈), gap(원래 범위 기준 이탈량), outGap}
 * calc.py _band_tol과 같은 공식이다(점수 벡터로 패리티 확인).
 */
const DS_CAL_TOL_LOW_ = 50, DS_CAL_DECAY_ = 450;   // 칼로리: 하한 -50kcal 허용(상한은 기존 목표범위 +100 그대로), 450kcal 이탈 시 0점
const DS_PROT_TOL_LOW_ = 5, DS_PROT_DECAY_ = 40;   // 단백질: 하한 -5g 허용(상한 초과는 원래 감점 없음), 40g 이탈 시 0점
const DS_CARB_TOL_ = 5, DS_CARB_DECAY_ = 40;       // 탄수: ±5g 허용, 40g 이탈 시 0점
function dsBandTol_(value, low, high, full, tolLow, tolHigh, decayWidth){
  const inRange = value >= low && value <= high;
  const below = value < low;
  const gap = inRange ? 0 : (below ? low - value : value - high);
  const outGap = Math.max(0, gap - (below ? tolLow : tolHigh));
  const points = outGap > 0 ? Math.max(0, full * (1 - outGap / decayWidth)) : full;
  return {points: Math.round(points * 100) / 100, inRange: inRange, inTol: outGap === 0, over: !inRange && !below, gap: gap, outGap: outGap};
}
function dsDateMinus_(date, days){
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
function dsFmt_(n){ return String(Math.round(n * 10) / 10); } // 표시용: 소수 1자리, 불필요한 .0 제거








/**
 * 순수 계산. 입력: {date, bmr, meal:{calories,protein,carbs,creatine}|null, workouts:[최근 7일 전체],
 * pr_kg, protein_range, carb_ranges, estimated}. 시트 접근 없음(테스트·패리티 검증용).
 * 식단 미기록 또는 BMR 미확인이면 score=null(0점이 아니라 "산출 안 함").
 */
function computeDailyScoreCore_(inp){
  const date = inp.date;
  const meal = inp.meal;
  if(!meal || dsNum_(meal.calories) === null){
    return {date: date, score: null, reason: '식단 미기록 — 점수 산출 안 함', version: DAILY_SCORE_VERSION_};
  }
  if(inp.special === 'illness'){
    return {date: date, score: null, reason: '질병·회복일 — 점수 산출 안 함', version: DAILY_SCORE_VERSION_};
  }
  const bmr = dsNum_(inp.bmr);
  if(!bmr){
    return {date: date, score: null, reason: 'BMR 미확인 — 칼로리 목표 계산 불가', version: DAILY_SCORE_VERSION_};
  }
  const winStart = dsDateMinus_(date, 6);
  const wsAll = (inp.workouts || []).filter(w => { const d = String(w.date).slice(0, 10); return d >= winStart && d <= date; });
  const wsToday = wsAll.filter(w => String(w.date).slice(0, 10) === date);








  // 목표: computeCalorieTarget_/computeCarbTarget_와 같은 규칙(기본목표 반올림 후 보정)
  const eat = wsToday.reduce((s, w) => s + (dsNum_(w.calories) || 0), 0);
  const base = Math.round(bmr * 1.5 - 550);
  const thr = bmr * 0.3;
  const tgt = eat > thr ? Math.round(base + (eat - thr) * 0.6) : base;
  const calLo = tgt, calHi = tgt + 100;








  const todayVol = wsToday.reduce((s, w) => s + (dsNum_(w.volume) || 0), 0);
  const hasStrengthToday = wsToday.some(dsIsStrength_);
  const pr = dsNum_(inp.pr_kg) || 0;
  const cr = inp.carb_ranges || {A:[130,150], B:[150,180], C:[180,210]};
  let tier;
  if(!hasStrengthToday) tier = 'A';
  else if(pr <= 0) tier = 'B';
  else tier = todayVol >= pr * 0.4 ? 'C' : 'B';
  const carbLo = cr[tier][0], carbHi = cr[tier][1];
  const pr_ = inp.protein_range || [140, 170];
  const protLo = pr_[0], protHi = pr_[1];








  const cal = dsNum_(meal.calories);
  const prot = dsNum_(meal.protein) || 0;
  const carb = dsNum_(meal.carbs) || 0;








  const bCal = dsBandTol_(cal, calLo, calHi, 30, DS_CAL_TOL_LOW_, 0, DS_CAL_DECAY_);
  let pProt, protText;
  if(prot > protHi){ pProt = 20; protText = '상한 초과(감점 없음) (' + round1_(prot) + 'g)'; }
  else {
    const b = dsBandTol_(prot, protLo, protHi, 20, DS_PROT_TOL_LOW_, 0, DS_PROT_DECAY_);
    pProt = b.points;
    protText = b.inRange ? '범위 내 (' + round1_(prot) + 'g)'
      : (b.inTol ? '하한 근접 -' + round1_(b.gap) + 'g (허용 -' + DS_PROT_TOL_LOW_ + 'g 이내, 감점 없음)' : '하한 미달 -' + round1_(b.gap) + 'g');
  }
  const bCarb = dsBandTol_(carb, carbLo, carbHi, 15, DS_CARB_TOL_, DS_CARB_TOL_, DS_CARB_DECAY_);








  const dayStrength = hasStrengthToday ? 7.5 : 0;
  const dayCardio = wsToday.some(dsIsQualifyingCardio_) ? 5.0 : 0;
  const sDates = {}, cDates = {};
  wsAll.forEach(w => {
    const d = String(w.date).slice(0, 10);
    if(dsIsStrength_(w)) sDates[d] = true;
    if(dsIsQualifyingCardio_(w)) cDates[d] = true;
  });
  const sDays = Object.keys(sDates).length, cDays = Object.keys(cDates).length;
  const wkStrength = Math.min(sDays, 3) / 3 * 7.5;
  const wkCardio = Math.min(cDays, 3) / 3 * 5.0;
  const pAct = Math.round((dayStrength + dayCardio + wkStrength + wkCardio) * 100) / 100;








  const creatineTaken = (dsNum_(meal.creatine) || 0) > 0;
  const pRec = 5 + (creatineTaken ? 5 : 0);








  const calText = bCal.inRange ? '목표 범위 내 (' + round1_(cal) + 'kcal)'
    : (bCal.inTol ? '하한 근접 -' + round1_(bCal.gap) + 'kcal (허용 -' + DS_CAL_TOL_LOW_ + 'kcal 이내, 감점 없음)'
      : (bCal.over ? '상한 초과 +' : '하한 미달 -') + round1_(bCal.gap) + 'kcal');
  const carbText = tier + '등급 ' + (bCarb.inRange ? '범위 내 (' + round1_(carb) + 'g)'
    : (bCarb.inTol ? (bCarb.over ? '상한 근접 +' : '하한 근접 -') + round1_(bCarb.gap) + 'g (허용 ±' + DS_CARB_TOL_ + 'g 이내, 감점 없음)'
      : (bCarb.over ? '상한 초과 +' : '하한 미달 -') + round1_(bCarb.gap) + 'g'));
  const actText = '오늘 ' + dsFmt_(dayStrength + dayCardio) + '/12.5 + 최근7일 ' + dsFmt_(wkStrength + wkCardio) +
    '/12.5 (근력 ' + sDays + '일·유산소 ' + cDays + '일)';
  const recText = '식단 기록' + (creatineTaken ? ' + 크레아틴' : ', 크레아틴 미기록');








  const parts = {
    calories: {points: bCal.points, max: 30, basis: calText},
    protein: {points: pProt, max: 20, basis: protText},
    carbs: {points: bCarb.points, max: 15, basis: carbText},
    activity: {points: pAct, max: 25, basis: actText},
    record: {points: pRec, max: 10, basis: recText},
  };
  const sum = parts.calories.points + parts.protein.points + parts.carbs.points + parts.activity.points + parts.record.points;
  return {
    date: date,
    score: Math.round((sum + 1e-9) * 10) / 10,
    max: 100,
    parts: parts,
    tier: tier,
    calTarget: [calLo, calHi],
    estimated: !!inp.estimated,
    version: DAILY_SCORE_VERSION_,
  };
}








/** 시트에서 그날 식단·최근 7일 운동·BMR·PR을 읽어 Core에 넣는 어댑터. 데이터는 호출자가 한 번만 읽어 넘긴다. */
function computeDailyScoreForDate_(date, allInbody, allWorkouts, allMeals){
  const mealRows = allMeals.filter(m => m.date === date);
  let meal = null, estimated = false, special = null;
  if(mealRows.length){
    meal = {
      calories: mealRows.reduce((s, m) => s + (dsNum_(m.calories) || 0), 0),
      protein: mealRows.reduce((s, m) => s + (dsNum_(m.protein) || 0), 0),
      carbs: mealRows.reduce((s, m) => s + (dsNum_(m.carbs) || 0), 0),
      creatine: mealRows.reduce((s, m) => s + mealCreatineGrams_(m), 0), // 2026-10-05-b: 칸이 비어도 메모의 "크레아틴" 인식
    };
    // 표시용 힌트일 뿐 점수에는 영향 없음: 식단 note에 '추정'이 있으면 "추정 포함"으로 표기
    // [2026-10-16] 구조화 필드 estimated(TRUE)를 우선 쓰고, 없는 옛 기록은 note의 '추정' 단어로 폴백
    estimated = mealRows.some(m => m.estimated === true || m.estimated === 'TRUE' || m.estimated === 'true' || /추정/.test(String(m.note || '')));
    if(mealRows.some(m => m.specialDayType === 'illness')) special = 'illness';
  }
  const prKg = allWorkouts.reduce((max, w) => Math.max(max, parseVolume_(w.volume)), 0);
  return computeDailyScoreCore_({
    date: date,
    bmr: bmrForTargetOn_(allInbody, date),
    meal: meal,
    workouts: allWorkouts,
    pr_kg: prKg,
    protein_range: [proteinRuleFor_(date).targetLow, proteinRuleFor_(date).targetHigh], // 2026-12-21: 날짜별(그 전 날짜는 옛 130~160)
    carb_ranges: CARB_TARGET_RANGES_,
    estimated: estimated,
    special: special,
  });
}








/** DailyScore 시트에 날짜당 1행 저장(같은 날짜는 덮어씀). status: '잠정'|'확정' */
function dailyScoreRecord_(r, status){
  if(!r || r.score === null || r.score === undefined) return null;
  const p = r.parts;
  return {
    date: r.date,
    score: r.score,
    calories: p.calories.points,
    protein: p.protein.points,
    carbs: p.carbs.points,
    activity: p.activity.points,
    record: p.record.points,
    status: status,
    estimated: r.estimated,
    updatedAt: new Date().toISOString(),
    version: r.version,
    detail: {
      calories: p.calories.basis, protein: p.protein.basis, carbs: p.carbs.basis,
      activity: p.activity.basis, record: p.record.basis,
      tier: r.tier, calTarget: r.calTarget,
    },
  };
}
// [2026-11-11] 하루 점수 저장: 날짜마다 시트를 읽고 쓰던 것을 모아서 한 번에(updatedAt만 다른 행은 쓰지 않음)
function saveDailyScores_(ss, records){
  const recs = (records || []).filter(Boolean);
  if(recs.length) upsertSheet_(ss, SHEETS.dailyScore, recs, null, null, ['updatedAt']);
}
function saveDailyScore_(ss, r, status){
  const rec = dailyScoreRecord_(r, status);
  if(rec) saveDailyScores_(ss, [rec]);
}








/** 텔레그램 저녁 요약 맨 아래에 붙일 점수 블록. label 예: "21시 기준 잠정" */








// =====================================================================================
// [2026-11-07 추가] 주간 점수(100점, 월~일) — 하루 점수를 대신해 앱·텔레그램에 보여주는 점수.
//  근력 30(주 2회 만점, 1회 15) · 유산소 20(12/28 시작 주부터 인정 시간 합 150분 만점, 그 전 주는 3회 만점, 비례) · 단백질 20(하한 이상 5일 만점, 비례 — 하한 120g, 2026-12-21 시작 주부터 140g) · 기록 10(6일 만점, 비례)
//  · 칼로리 20(주 평균 1,950~2,200 만점, 밖으로 300kcal 벗어나면 0, 선형). 하루·주 단위 경고·색 구분은 하지 않는다(숫자만).
//  근력일: 보조운동·유산소·회복이 아닌 세션 중 볼륨>0 또는 종목 기록 있음 또는 30분 이상(PT처럼 볼륨 기록이 없어도 근력 1회).
//  유산소일: part가 정확히 '유산소' AND (30분 이상 OR 3km 이상)(심박은 참고만). 칼로리 밴드 1,900~2,200(2026-11-07b). 칼로리 평균은 오늘(진행 중)을 제외한다(그 주 다른 날이 없으면 오늘 포함).
//  공식 사본: 채팅 점검 때 같은 값으로 재현 가능(2026-11-07 시트 기준 6주 백테스트 일치).
// =====================================================================================
const WEEKLY_SCORE_VERSION_ = '2026-12-28'; // 유산소를 12/28 시작 주부터 주 150분 만점으로(그 전 주는 3회 기준 그대로). 이전 2026-12-21: 단백질 하한을 날짜 기준 함수로(12/21 시작 주부터 140g, 그 전 주는 값 그대로 — 재계산해도 옛 점수 동일). 이전 2026-11-30: 홈트 운동일 인정: "서로 다른 2일"을 "그날 유효 세트 3세트 이상인 날 2일"로 강화 — 과거 주 자동 재계산(최근 8주 점검 결과 변하는 주는 없었음, 그 이전 주는 세트별 RIR 기록이 없어 영향 없음)
const WEEKLY_SCORE_START_ = '2026-09-28';                      // 이 주(월요일)부터 계산
const WEEKLY_SCORE_SKIP_ = {'2026-10-12': '장염 회복주 — 점수 산출 안 함(참고값만)'}; // 정희님이 확정한 질병·회복주
const WS_KCAL_LOW_ = 1900, WS_KCAL_HIGH_ = 2200, WS_KCAL_ZERO_GAP_ = 300; // 단백질 하한은 proteinRuleFor_(weekStart).low (2026-12-21 시작 주부터 140g, 그 전 120g)
function wsDate_(v){ return String(v || '').slice(0, 10); }
/** 그 날짜가 속한 주(월~일)의 칼로리 목표: 기본 2,050 + 운동 가산(합계 2,300 초과분×0.6÷7). 운동 칼로리는 Workouts 시트 calories(채택값) 합계, 보조운동은 뺌(2027-01-01b, 앱과 같게) */
function kcalWeekTargetFrom_(allWorkouts, date){
  const start = wsWeekStart_(date), end = dsDateMinus_(start, -6);
  const eat = allWorkouts.reduce((s, w) => { const d = wsDate_(w.date); return (d >= start && d <= end && !dsIsAux_(w)) ? s + (dsNum_(w.calories) || 0) : s; }, 0);
  const add = Math.round(Math.max(0, eat - KCAL_EXTRA_BASE_WEEK_) * KCAL_EXTRA_FACTOR_ / 7);
  const mid = KCAL_TARGET_MID_ + add;
  return {eat: Math.round(eat), add: add, mid: mid, low: mid - KCAL_BAND_HALF_, high: mid + KCAL_BAND_HALF_, weekStart: start};
}
function kcalWeekTargetOn_(ss, date){ return kcalWeekTargetFrom_(readSheet_(ss, SHEETS.workouts), date); }
function wsR1_(n){ return Math.round(n * 10) / 10; }
// [2026-11-21 추가] 두 날짜(YYYY-MM-DD) 사이 일수 차(표시용 "남은 요일" 계산 전용, 점수 계산과는 무관)
function wsDaysBetween_(a, b){ return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000); }
function wsWeekStart_(date){
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
// [2026-11-22 수정] 홈트(맨몸·밴드·턱걸이 등)는 wsIsHomeTierEntry_가 true인 기록이라 이 함수의 "근력일"(기존 규칙,
// 하루 통째로 1회)에서 제외한다 — 대신 computeWeeklyScore_의 홈트 유효 세트 규칙으로 따로 집계한다.
// PT·헬스장(세트별 RIR을 기록하지 않는 기록)은 전혀 영향 없이 그대로 이 규칙을 쓴다.
function wsIsStrength_(w){
  if(dsIsAux_(w)) return false;
  if(wsIsHomeTierEntry_(w)) return false;
  const part = String(w.part || '').trim();
  if(part === '' || part === '유산소' || part === '회복') return false;
  const vol = dsNum_(w.volume), dur = dsNum_(w.durationMin);
  if(vol && vol > 0) return true;
  if(Array.isArray(w.exercises) && w.exercises.length > 0) return true;
  return dur !== null && dur >= 30;
}
// [2026-11-22 수정] 턱걸이 전용 "유효 세트 → 근력 +1(최대 1)" 규칙(2026-11-09b)을 홈트(맨몸·밴드·턱걸이 등) 전체로
// 일반화하고, 단계안(정희님 확정 2026-11-22)으로 바꿨다: 6세트·2일 이상=0.5회, 12세트·2일 이상=1회(그 외 0회),
// 홈트 주간 인정 상한 1회(전체 근력 상한 2회는 기존과 동일). 단계 값은 아래 상수에 모아 월 점검에서 바꾸기 쉽게 했다.
// 5회·RIR 0~4 유효 세트 기준 자체는 2026-11-09b 턱걸이 규칙과 동일(과학 공식 아님, 앱 운영용).
//
// 홈트/헬스장·PT 구분(필드가 없던 기존 기록 호환): place(home/gym/pt)를 명시했으면 그 값을 따르고,
// 안 적었으면(기존 기록 전부) "그 기록에 세트별 RIR이 실제로 기록돼 있는가"로 판단한다. 2026-11-09 이전
// 기록(PT·헬스장 전부 포함)은 세트별 RIR을 쓴 적이 없어 전부 false로 남아 과거 점수가 그대로 보존된다.
const WS_HOME_SET_MIN_REPS_ = 5, WS_HOME_RIR_MAX_ = 4;
const WS_HOME_WEEK_MIN_DAYS_ = 2, WS_HOME_WEEK_SETS_TIER1_ = 6, WS_HOME_WEEK_SETS_TIER2_ = 12;
const WS_HOME_WEEK_TIER1_VALUE_ = 0.5, WS_HOME_WEEK_TIER2_VALUE_ = 1;
// [2026-11-30] 하루에 몰아서 채우고 다른 날 1세트만 해도 "서로 다른 2일"로 인정되던 허점을 막기 위해,
// 그날 유효 세트가 이 값 이상인 날만 "일수"로 센다(정희님 확정). 세트 합계(sets)도 그 날짜만 더한다.
const WS_HOME_DAY_MIN_SETS_ = 3;
/** 이 기록을 홈트 규칙으로 볼지: place가 있으면 그 값을 그대로 따르고(gym·pt는 항상 기존 규칙), 없으면
 * 세트별 RIR이 하나라도 실제 기록돼 있는 경우만 홈트로 본다(기존 PT·헬스장 기록엔 RIR이 없어 영향 없음). */
function wsIsHomeTierEntry_(w){
  if(!w) return false;
  const place = String(w.place || '').trim();
  if(place === 'gym' || place === 'pt') return false;
  if(String(w.ptSession || '').toUpperCase() === 'TRUE') return false;
  if(place === 'home') return true;
  if(String(w.part || '').trim() === '유산소') return false;
  return wsEntryHasAnyRir_(w);
}
function wsEntryHasAnyRir_(w){
  if(!Array.isArray(w.exercises)) return false;
  return w.exercises.some(ex => Array.isArray(ex && ex.sets) && ex.sets.some(st => st && st.rir !== null && st.rir !== undefined && st.rir !== ''));
}
/** 유효 세트 1개: 정상 반복(reps) 5회 이상 AND RIR 0~4 입력(시도 tried가 있으면 reps 이상). RIR 미기록·ROM 미충족
 * (reps 미기록)·RIR 5 이상·5회 미만은 모두 제외(미확인 포함) — 임의로 채우거나 추측하지 않는다. */
function wsHomeValidSet_(st){
  if(!st) return false;
  const r = Number(st.reps); if(!(r >= WS_HOME_SET_MIN_REPS_)) return false;
  if(st.rir === null || st.rir === undefined || st.rir === '') return false;
  const rir = Number(st.rir); if(isNaN(rir) || rir < 0 || rir > WS_HOME_RIR_MAX_) return false;
  if(st.tried !== null && st.tried !== undefined && st.tried !== '' && Number(st.tried) < r) return false;
  return true;
}
/** 한 운동 기록의 홈트 유효 세트 수(wsIsHomeTierEntry_가 아니면 0). 종목명 제한 없이 기록된 모든 세트를
 * 본다 — 매달리기(sec만 기록, reps 없음)는 reps 조건에서 자동으로 빠진다. */
function wsHomeValidSetsForEntry_(w){
  if(!wsIsHomeTierEntry_(w) || !Array.isArray(w.exercises)) return 0;
  let n = 0;
  w.exercises.forEach(ex => { n += (Array.isArray(ex && ex.sets) ? ex.sets : []).filter(wsHomeValidSet_).length; });
  return n;
}
/** 주간 판정: byDate = {날짜: 유효 세트 수}, excludeDates = 이미 PT·헬스장으로 근력 1회를 받은 날짜 집합
 * (같은 날 PT와 홈트가 함께 있으면 그 날은 PT만 인정 — 홈트 운동일 집계에서 제외).
 * [2026-11-30] "일수"는 그날 유효 세트가 WS_HOME_DAY_MIN_SETS_(3) 이상인 날만 센다(세트 합계도 그 날짜만). */
function wsHomeWeek_(byDate, excludeDates){
  const dates = Object.keys(byDate).filter(d => byDate[d] >= WS_HOME_DAY_MIN_SETS_ && !excludeDates[d]);
  const sets = dates.reduce((s, d) => s + byDate[d], 0);
  let tier = 0;
  if(dates.length >= WS_HOME_WEEK_MIN_DAYS_){
    if(sets >= WS_HOME_WEEK_SETS_TIER2_) tier = WS_HOME_WEEK_TIER2_VALUE_;
    else if(sets >= WS_HOME_WEEK_SETS_TIER1_) tier = WS_HOME_WEEK_TIER1_VALUE_;
  }
  return {days: dates.length, sets: sets, tier: tier};
}
// [2026-12-30] 유산소 점수: 이 날짜(월)에 시작하는 주부터 "인정 유산소 시간 합 150분 만점". 그 전 주는 3회 만점 그대로.
// 앱 index.html의 CARDIO_MIN_RULE_와 같은 규칙. 인정 기준(30분↑ 또는 3km↑ 등)은 바꾸지 않는다.
const CARDIO_MIN_RULE_START_ = '2026-12-28', CARDIO_WEEK_MIN_ = 150, CARDIO_NO_DUR_MIN_ = 30;
function wsIsCardio_(w){
  return dsIsQualifyingCardio_(w); // 30분 이상 또는 3km 이상
}
function computeWeeklyScore_(weekStart, allWorkouts, allMeals, today){
  const weekEnd = dsDateMinus_(weekStart, -6);
  const inWeek = d => d >= weekStart && d <= weekEnd;
  const sDays = {}, cDays = {};
  let cMin = 0;
  const homeByDate = {};
  allWorkouts.forEach(w => {
    const d = wsDate_(w.date); if(!inWeek(d)) return;
    const hv = wsHomeValidSetsForEntry_(w); if(hv) homeByDate[d] = (homeByDate[d] || 0) + hv;
    if(wsIsStrength_(w)) sDays[d] = 1;
    if(wsIsCardio_(w)){
      cDays[d] = 1;
      const dur = dsNum_(w.durationMin); cMin += dur === null ? CARDIO_NO_DUR_MIN_ : dur; // 거리로 인정됐는데 시간이 비면 30분
    }
  });
  const byDay = {};
  allMeals.forEach(m => {
    const d = wsDate_(m.date); if(!inWeek(d)) return;
    const c = dsNum_(m.calories) || 0; if(c <= 0) return;
    if(!byDay[d]) byDay[d] = {cal: 0, prot: 0};
    byDay[d].cal += c; byDay[d].prot += dsNum_(m.protein) || 0;
  });
  const days = Object.keys(byDay).sort();
  if(!days.length) return null;                                   // 그 주 식단 기록이 없으면 저장하지 않음
  const calDays = days.filter(d => d < today);
  const useDays = calDays.length ? calDays : days;
  const avgKcal = Math.round(useDays.reduce((s, d) => s + byDay[d].cal, 0) / useDays.length);
  const gymN = Object.keys(sDays).length;
  const home = wsHomeWeek_(homeByDate, sDays);                     // 2026-11-22: 단계안(6세트·2일=0.5회, 12세트=1회), 홈트 상한 1회
  const gymCapped = Math.min(gymN, 2);
  const sN = gymCapped + (gymCapped < 2 ? Math.min(home.tier, 2 - gymCapped) : 0);
  const cN = Object.keys(cDays).length;
  const pLow_ = proteinRuleFor_(weekStart).low; // 2026-12-21: 주 시작일 기준(월요일 시작이라 주 안은 한 기준)
  const pN = days.filter(d => byDay[d].prot >= pLow_).length, rN = days.length;
  const kt = kcalWeekTargetFrom_(allWorkouts, weekStart);
  const gap = avgKcal < kt.low ? kt.low - avgKcal : (avgKcal > kt.high ? avgKcal - kt.high : 0);
  const byMin = weekStart >= CARDIO_MIN_RULE_START_;
  const parts = {
    strength: wsR1_(Math.min(sN, 2) / 2 * 30),
    cardio: wsR1_(byMin ? Math.min(cMin, CARDIO_WEEK_MIN_) / CARDIO_WEEK_MIN_ * 20 : Math.min(cN, 3) / 3 * 20),
    protein: wsR1_(Math.min(pN, 5) / 5 * 20),
    record: wsR1_(Math.min(rN, 6) / 6 * 10),
    calories: wsR1_(Math.max(0, 20 * (1 - gap / WS_KCAL_ZERO_GAP_))),
  };
  const skip = WEEKLY_SCORE_SKIP_[weekStart] || null;
  const total = skip ? null : wsR1_(parts.strength + parts.cardio + parts.protein + parts.record + parts.calories);
  return {
    weekStart: weekStart, weekEnd: weekEnd, score: total, parts: parts,
    counts: {strengthDays: sN, gymDays: gymN, homeDays: home.days, homeSets: home.sets, homeTier: home.tier, cardioDays: cN, cardioMin: byMin ? wsR1_(cMin) : null, proteinDays: pN, recordDays: rN, avgKcal: avgKcal, exerciseKcal: kt.eat, kcalTarget: kt.mid, kcalLow: kt.low, kcalHigh: kt.high},
    status: skip || (weekEnd < today ? '확정' : '잠정'),
  };
}
function weeklyScoreRecord_(r){
  if(!r) return null;
  return {
    date: r.weekStart, weekEnd: r.weekEnd, score: r.score,
    strength30: r.parts.strength, cardio20: r.parts.cardio, protein20: r.parts.protein, record10: r.parts.record, calories20: r.parts.calories,
    strengthDays: r.counts.strengthDays, cardioDays: r.counts.cardioDays, protein120Days: r.counts.proteinDays, recordDays: r.counts.recordDays, avgKcal: r.counts.avgKcal,
    gymDays: r.counts.gymDays, homeDays: r.counts.homeDays, homeSets: r.counts.homeSets, homeTier: r.counts.homeTier,
    status: r.status, updatedAt: new Date().toISOString(), version: WEEKLY_SCORE_VERSION_,
    exerciseKcal: r.counts.exerciseKcal, kcalTarget: r.counts.kcalTarget,
    cardioMin: r.counts.cardioMin,
  };
}
// [2026-11-11] 주간 점수 저장도 한 번에 묶고, updatedAt만 다른 행은 쓰지 않는다(oldDailyAvg 열 보존은 그대로)
function saveWeeklyScores_(ss, records){
  const recs = (records || []).filter(Boolean);
  if(recs.length) upsertSheet_(ss, SHEETS.weeklyScore, recs, null, ['oldDailyAvg'], ['updatedAt']);
}
function saveWeeklyScore_(ss, r){
  const rec = weeklyScoreRecord_(r);
  if(rec) saveWeeklyScores_(ss, [rec]);
}
/** 영향받는 날짜들이 속한 주의 점수를 다시 계산해 저장(시트 값은 호출부가 이미 읽은 것을 재사용) */
function refreshWeeklyScoresForDates_(ss, dates, allWorkouts, allMeals, today){
  const weeks = [];
  dates.forEach(d => { const ws = wsWeekStart_(d); if(ws >= WEEKLY_SCORE_START_ && weeks.indexOf(ws) === -1) weeks.push(ws); });
  const recs = weeks.sort().map(ws => weeklyScoreRecord_(computeWeeklyScore_(ws, allWorkouts, allMeals, today)));
  saveWeeklyScores_(ss, recs);
  const gone = hcDeletedWorkouts_(ss).meals || {}; // 2027-01-01a: 그 주 식단을 모두 지웠으면 옛 점수 줄도 뺌
  dropScoreRows_(ss, SHEETS.weeklyScore, weeks.filter((ws, i) => !recs[i] && Object.keys(gone).some(d => wsWeekStart_(d) === ws)));
}
/** 시작 주~이번 주 전부 다시 계산(편집기 실행·앱 "점수 다시 계산"·자동 보정이 같이 쓴다) */
function recomputeWeeklyScores_(ss){
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const allWorkouts = readSheet_(ss, SHEETS.workouts), allMeals = readLive_(ss, 'meals');
  const dates = []; let d = WEEKLY_SCORE_START_;
  while(d <= today){ dates.push(d); d = dsDateMinus_(d, -7); }
  refreshWeeklyScoresForDates_(ss, dates, allWorkouts, allMeals, today);
  return dates.length;
}
function recomputeWeeklyScoresAll(){ Logger.log('주간 점수 재계산 ' + recomputeWeeklyScores_(SpreadsheetApp.getActiveSpreadsheet()) + '주'); }
/** 새 기록이 저장될 때마다 호출: 주간 점수 시트에 빠진 주가 있거나 옛 버전 행이 있으면 전부 한 번 다시 만든다(편집기 실행 불필요, 이후엔 건너뜀) */
function ensureWeeklyScoresCurrent_(ss){
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const expected = Math.floor((new Date(today + 'T00:00:00Z') - new Date(WEEKLY_SCORE_START_ + 'T00:00:00Z')) / (7 * 86400000)) + 1;
  const rows = readSheet_(ss, SHEETS.weeklyScore);
  if(rows.length >= expected && rows.every(r => String(r.version || '') === WEEKLY_SCORE_VERSION_)) return;
  recomputeWeeklyScores_(ss);
}
// [2026-11-21 수정] 표시만 개편(요청문 2차): 항목을 "점수/만점 · 진행/목표" 한 줄씩, 색·배지 없음, 고정 ※ 문구 삭제,
// "운동 N kcal 반영"(가산이 0이어도 운동합이 있으면 반영된 것처럼 보이는 오해 소지) → "밴드 a~b (운동 가산 Y)"로 교체.
// 점수 계산식·가중치·칼로리 밴드는 전혀 건드리지 않음(표시만 바뀜).
function formatWeeklyScoreBlock_(r, label){
  if(!r) return '🎯 주간 점수: 이번 주 식단 기록이 아직 없어요.';
  if(r.score === null || r.score === undefined) return '🎯 주간 점수: 산출 안 함 (' + r.status + ')';
  const p = r.parts, c = r.counts;
  // [2026-11-22 수정] 턱걸이 전용 문구 → 홈트(맨몸·밴드·턱걸이) 유효 세트 단계안 문구로 교체(근력 +1 고정 문구는 0.5/1회로 세분화)
  const homeLine = c.homeTier
    ? `\n 홈트 유효 세트 ${c.homeSets}세트·${c.homeDays}일 (근력 +${c.homeTier}회 포함)`
    : (c.homeSets ? `\n 홈트 유효 세트 ${c.homeSets}/${WS_HOME_WEEK_SETS_TIER1_}세트 · ${c.homeDays}/${WS_HOME_WEEK_MIN_DAYS_}일` : '');
  const kcalAdd_ = c.kcalTarget - KCAL_TARGET_MID_;
  return '🎯 <b>주간 점수 ' + dsFmt_(r.score) + '/100</b>' + (label ? '\n' + label : '') + '\n' +
    '근력 ' + dsFmt_(p.strength) + '/30 · ' + c.strengthDays + '/2회' + homeLine + '\n' +
    '유산소 ' + dsFmt_(p.cardio) + '/20 · ' + (c.cardioMin !== null ? Math.floor(c.cardioMin) + '/' + CARDIO_WEEK_MIN_ + '분' : c.cardioDays + '/3회') + '\n' +
    '단백질 ' + dsFmt_(p.protein) + '/20 · ' + c.proteinDays + '/5일\n' +
    '기록 ' + dsFmt_(p.record) + '/10 · ' + c.recordDays + '/6일\n' +
    '칼로리 ' + dsFmt_(p.calories) + '/20 · 평균 ' + c.avgKcal + 'kcal\n' +
    ' 밴드 ' + c.kcalLow + '~' + c.kcalHigh + ' (운동 가산 ' + kcalAdd_ + ')';
}
// [2026-11-21 추가] 저녁 요약 "남은 요일로 채울 칸" 안내(요청문 2차, SHOW_WEEK_REMAINING_ 스위치).
// 점수 계산은 건드리지 않고 이미 계산된 wsRes_·allMeals만 읽어 표시용 숫자만 만든다. 달성 불가능한 항목,
// "필수"·"과적자"·근손실 경고·🟡🔴⚠️·신호등 같은 압박 문구는 쓰지 않는다(사실·숫자만).
function buildWeekRemainingBlock_(wsRes_, today, allMeals){
  const weekEnd = dsDateMinus_(wsRes_.weekStart, -6);
  const remainingDays = wsDaysBetween_(today, weekEnd);
  if(remainingDays <= 0) return ''; // 일요일(그 주 마지막 날)이면 생략

  const remLabels = [];
  for(let i = 1; i <= remainingDays; i++) remLabels.push(weekdayKo_(dsDateMinus_(today, -i)));

  const c = wsRes_.counts, p = wsRes_.parts;
  const need_ = (cur, max) => { const gap = max - cur; return (gap > 0 && gap <= remainingDays) ? gap : null; };
  const items = [];
  const sGap = need_(c.strengthDays, 2); if(sGap) items.push(`근력 +${sGap}회`);
  if(c.cardioMin !== null){
    const mGap = Math.ceil(CARDIO_WEEK_MIN_ - Math.floor(c.cardioMin)); if(mGap > 0) items.push(`유산소 +${mGap}분`);
  } else { const cGap = need_(c.cardioDays, 3); if(cGap) items.push(`유산소 +${cGap}회`); }
  const pGap = need_(c.proteinDays, 5); if(pGap) items.push(`단백질 +${pGap}일`);
  const rGap = need_(c.recordDays, 6); if(rGap) items.push(`기록 +${rGap}일`);

  // 칼로리: 이미 밴드 하한 이상(만점 또는 그 이상)이면 안내하지 않음. 분모는 2-e와 같은 정의
  // (오늘 이전 기록일 평균) — 이 날짜들이 하나도 없으면(분모 미확정) 줄을 넣지 않는다.
  let kcalLine = '';
  if(p.calories < 20 && c.avgKcal < c.kcalLow){
    const pastDays_ = [...new Set(allMeals.filter(m => {
      const d = wsDate_(m.date);
      return d >= wsRes_.weekStart && d < today && (dsNum_(m.calories) || 0) > 0;
    }).map(m => wsDate_(m.date)))].length;
    if(pastDays_ > 0){
      const needAvg_ = Math.ceil((c.kcalLow * (pastDays_ + remainingDays) - c.avgKcal * pastDays_) / remainingDays);
      if(needAvg_ <= c.kcalHigh) kcalLine = `\n칼로리 남은 날 평균 ${Math.max(0, needAvg_).toLocaleString()}~${c.kcalHigh.toLocaleString()}kcal`;
    }
  }

  if(!items.length && !kcalLine) return ''; // 채울 수 있는 칸이 없으면 블록 전체 생략

  const pairs = [];
  for(let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2).join(' · '));
  return `📌 남은 ${remainingDays}일(${remLabels.join('·')})로 채울 칸\n` + pairs.join('\n') + kcalLine;
}




/**
 * 영향받는 날짜들의 점수를 다시 계산해 저장. 시트는 한 번만 읽는다.
 * 오늘(또는 미래) 날짜는 '잠정', 지난 날짜는 '확정'. 시작일 이전·식단 미기록 날짜는 건너뜀.
 * 실패해도 데이터 동기화(본 기능)를 막지 않도록 호출부에서 try/catch로 감싼다.
 */
function refreshDailyScoresForDates_(ss, dates){
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const targets = [];
  dates.forEach(d => { if(d && d >= DAILY_SCORE_START_DATE_ && d <= today && targets.indexOf(d) === -1) targets.push(d); });
  if(!targets.length) return;
  applyGoalsOverride_(ss);
  const allInbody = readLive_(ss, 'inbody');
  const allWorkouts = readSheet_(ss, SHEETS.workouts);
  const allMeals = readLive_(ss, 'meals');
  const recs = targets.sort().map(d => {
    const r = computeDailyScoreForDate_(d, allInbody, allWorkouts, allMeals);
    return dailyScoreRecord_(r, d < today ? '확정' : '잠정');
  });
  saveDailyScores_(ss, recs);
  const gone = hcDeletedWorkouts_(ss).meals || {}; // 2027-01-01a: 식단을 지운 날은 옛 점수 줄도 뺌
  dropScoreRows_(ss, SHEETS.dailyScore, targets.filter((d, i) => !recs[i] && gone[d] && !allMeals.some(m => m.date === d)));
  // [2026-11-07] 같은 날짜들이 속한 주의 주간 점수도 함께 갱신(실패해도 하루 점수·동기화는 그대로)
  try{ refreshWeeklyScoresForDates_(ss, targets, allWorkouts, allMeals, today); }
  catch(wErr){ Logger.log('주간 점수 갱신 실패(동기화는 정상): ' + wErr); }
}
/** 이번에 들어온 payload의 날짜 + 각 운동 날짜의 이후 6일(7일 창에 영향받는 날짜)을 모아 다시 계산 */
function refreshDailyScoresForPayload_(ss, data){
  const dates = [];
  const add = d => { if(d){ const s = String(d).slice(0, 10); if(dates.indexOf(s) === -1) dates.push(s); } };
  (data.meals || []).forEach(m => m && add(m.date));
  (data.inbody || []).forEach(r => r && add(r.date));
  (data.workouts || []).forEach(w => {
    if(!w || !w.date) return;
    const s = String(w.date).slice(0, 10);
    for(let i = 0; i <= 6; i++){ const t = new Date(s + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + i); add(t.toISOString().slice(0, 10)); }
  });
  if(dates.length) refreshDailyScoresForDates_(ss, dates);
  // [2026-11-07] 주간 점수 시트가 비었거나 옛 버전이면 이번 저장 때 한 번에 보정
  try{ ensureWeeklyScoresCurrent_(ss); } catch(wErr){ Logger.log('주간 점수 자동 보정 실패(저장은 정상): ' + wErr); }
}
/**
 * [2026-10-05 추가] 편집기에서 한 번 실행하는 1회용 함수(트리거 아님): 채점 기준을 바꾼 뒤 시작일(2026-10-03)부터 오늘까지
 * 모든 날짜의 점수를 새 기준으로 다시 계산해 DailyScore 시트에 덮어쓴다. 식단 미기록 날짜는 건너뜀.
 */
function recomputeDailyScoresAll(){
  const r = recomputeAllScores_(SpreadsheetApp.getActiveSpreadsheet());
  Logger.log('크레아틴 보정 ' + r.creatineFilled.length + '건, 하루 점수 재계산 ' + r.from + ' ~ ' + r.to + ' (' + r.days + '일 대상)');
}
/** 크레아틴 보정(메모 → 칸) 후 시작일~오늘 점수를 모두 다시 계산. 편집기 함수와 앱 설정탭 버튼이 같이 쓴다. */
function recomputeAllScores_(ss){
  const filled = backfillMealCreatine_(ss);
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const dates = [];
  let d = DAILY_SCORE_START_DATE_;
  while(d <= today){ dates.push(d); d = dsDateMinus_(d, -1); }
  refreshDailyScoresForDates_(ss, dates);
  const rows = readSheet_(ss, SHEETS.dailyScore).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  return {creatineFilled: filled, from: dates[0], to: dates[dates.length - 1], days: dates.length,
          latest: rows.slice(0, 3).map(r => ({date: r.date, score: r.score}))};
}
/** 앱 설정탭 "점수 다시 계산" 버튼용 — 항상 CORS 안전한 JSON 반환(handleTriggerStatus_와 같은 방식) */
function handleRecomputeScores_(){
  try{
    const w = withWriteLock_(() => recomputeAllScores_(SpreadsheetApp.getActiveSpreadsheet()), 20000); // 2026-12-31-d: 크레아틴·점수 쓰기도 차례 지키기
    if(w.busy) throw new Error('서버가 다른 기록을 정리하는 중이에요. 잠시 뒤 다시 눌러 주세요.');
    const r = w.value;
    return ContentService.createTextOutput(JSON.stringify({ok:true, result:r})).setMimeType(ContentService.MimeType.JSON);
  } catch(e){
    return ContentService.createTextOutput(JSON.stringify({ok:false, error:String(e)})).setMimeType(ContentService.MimeType.JSON);
  }
}








/**
 * [2026-08-04 추가] Drive 인박스 파일 하나(JSON)가 처리된 직후 호출 — 그 파일에 담긴
 * inbody/workouts/meals 내용을 즉시 알림으로 발송("상세형" 알림의 즉시알림 부분).
 * 한 파일에 여러 항목이 있으면 항목별로 각각 메시지를 보냄(너무 긴 메시지 하나보다
 * 짧은 여러 메시지가 텔레그램에서 더 읽기 편함).
 * [2026-08-04 수정] 식단 알림에는 "방금 등록된 내용"과 별개로, 시트에서 그날 데이터를
 * 다시 읽어와 "오늘 누적" 한 줄과 "오늘 운동 이력"을 함께 붙여서 한눈에 보이도록 확장.
 * [2026-08-05 수정] "오늘 누적" 줄 아래에 칼로리/단백질/탄수화물 목표 대비 델타를 추가.
 * [2026-08-06 수정(1,2,3,7번)]
 * - 누적합계에 round1_ 적용(1번)
 * - 인바디 메시지에 전일대비/MA7대비/규칙기반 분석 코멘트 추가(2,7번)
 * - 순수 유산소 운동 알림에 Zone2 준수 여부 추가(3번)
 * [2026-09-24 수정] 인바디 메시지 작성부에서 ma7.muscle/ma7.fat/ma7.fatPct가 null일 수
 * 있게 됐으므로(computeInbodyMA7Compare_ 수정 참고), null이면 "MA7 판단보류(최근7건
 * 유효값부족)"로 표시하도록 방어 로직 추가. 체중(ma7.weight)은 결측 없는 필드라 기존과
 * 동일하게 항상 값이 있다고 가정해도 되지만, 동일한 방어 패턴으로 통일함.
 * [2026-10-02 수정] 운동 알림 끝에 buildWorkoutSummaryLine_(볼륨·종목/세트/횟수·시간) 한 줄 추가.
 */
function notifyImmediate_(ss, data){
  // [2026-09-19 추가, 개선안 20선 2번] 텔레그램 메시지 작성 전 항상 최신 goals를 반영.
  applyGoalsOverride_(ss);
  if(data.inbody && data.inbody.length){
    const allInbody = readSheet_(ss, SHEETS.inbody);
    const allMealsForWater_ = readSheet_(ss, SHEETS.meals); // 2026-11-20: 수분 노이즈 caveat(전날 음주·과식) 판단용, 한 번만 읽음
    const startRec = getStartInbody_(allInbody);
    data.inbody.forEach(r => {
      const prevRec = prevInbodyFields_(allInbody, r.date);
      const ma7 = computeInbodyMA7Compare_(allInbody, r.date);

      // [2026-11-21 수정] 표시 구조를 [오늘]/[7번 평균 · 직전 7번 대비]/[분석] 3단으로 개편(요청문 2차).
      // 계산(ma7·롤백·손실비율 등)은 그대로, 조립 순서·문구만 바꿈.
      let msg = `📊 <b>인바디 · ${formatMonthDayWeekday_(r.date)}</b>\n\n`;

      msg += `[오늘]\n`;
      const line_ = (label, k, unit, dUnit) => { // 2026-12-31-d: 안 잰 칸은 '미측정', 비교할 값이 없으면 차이를 붙이지 않음
        const v = dsNum_(r[k]), p = prevRec ? dsNum_(prevRec[k]) : null;
        return v === null ? `${label} 미측정\n` : `${label} ${r[k]}${unit}` + (p === null ? '' : ` (${formatSignedDelta_(round1_(v - p))}${dUnit || ''})`) + '\n';
      };
      msg += line_('체중', 'weight', 'kg') + line_('골격근', 'muscle', 'kg') + line_('체지방', 'fat', 'kg') + line_('체지방률', 'fatPct', '%', '%p');
      if(r.bmr) msg += `기초대사 ${r.bmr}kcal\n`;

      msg += `\n[7번 평균 · 직전 7번 대비]\n`;
      if(ma7){
        const ma7Line_ = (label, f, unit, deltaSuffix) => f
          ? `${label} ${round1_(f.current)}${unit} (${formatSignedDelta_(round1_(f.delta))}${deltaSuffix || ''})`
          : `${label} 판단보류(유효값 부족)`;
        msg += ma7Line_('체중', ma7.weight, 'kg') + '\n';
        msg += ma7Line_('골격근', ma7.muscle, 'kg') + '\n';
        msg += ma7Line_('체지방', ma7.fat, 'kg') + '\n';
        msg += ma7Line_('체지방률', ma7.fatPct, '%', '%p');
      } else {
        // 요청문 3번: 비교 기준(직전 7건)이 없을 때는 변화 없이 "유효 n/7건"만 표시
        msg += `유효 ${inbodyCurrentAvgPartial7_(allInbody, r.date).count}/7건(비교 기준 부족)`;
      }

      // [2026-11-22 삭제] "유효 N건" · "최근 7번 평균 산입일" · "최근 14·30번 평균" 3줄은
      // 요청문(텔레그램 메시지 양식 변경)에 따라 메시지에서 제거. 14번 평균은 아래 n14_로
      // "📊분석요약" 근거1 비교에만 내부 사용하고 메시지에 직접 찍지 않는다(요청문 변경1·2).

      // [2026-11-20 추가] 목표 달성 현황(기본 OFF, SHOW_GOAL_STATUS_ 스위치)
      if(SHOW_GOAL_STATUS_){
        const goalLine = buildGoalStatusLine_(ma7);
        if(goalLine) msg += `\n\n${goalLine}`;
      }

      // [2026-11-20 추가] 수분 노이즈 caveat는 전날 meals에 음주·과식 기록이 있을 때만
      const dayBefore_ = dsDateMinus_(r.date, 1);
      const waterCaveat_ = allMealsForWater_.some(m => m.date === dayBefore_ && (m.specialDayType === 'alcohol' || m.specialDayType === 'overeat'));

      // [2026-11-22 추가] 14번 평균(근거1 비교용으로만 내부에서 사용 — computeInbodyNAvg_ 재사용, 메시지엔 직접 안 씀)
      const n14_ = computeInbodyNAvg_(allInbody, r.date, 14);
      const analysis = buildInbodyAnalysisComment_(r, prevRec, ma7, startRec, waterCaveat_, n14_);
      if(analysis) msg += `\n\n📊분석요약\n\n${analysis}`;
      sendTelegramMessageSplit_(msg);
    });
  }








  if(data.workouts && data.workouts.length){
    data.workouts.forEach(r => {
      let msg = `🏋️ <b>운동 등록</b> (${r.date})\n` +
        `${escapeHtml_(r.name)}` +
        (r.part ? ` · ${escapeHtml_(r.part)}` : '') +
        (r.calories ? ` · ${r.calories}kcal` : '');








      // 3번: 순수 유산소(part==='유산소') 세션에만 Zone2 준수 여부 표시.
      // 혼합 세션(예: '상체+유산소')은 note 안에 여러 평균심박이 섞여있을 수 있어 제외.
      if(r.part === '유산소'){
        const hr = extractAvgHeartRate_(r.note);
        msg += formatZoneStatus_(hr);
      }
      // [2026-10-02 추가] 볼륨·종목/세트/횟수·시간 요약 한 줄(값이 없으면 빈 문자열이라 기존 알림과 동일)
      msg += buildWorkoutSummaryLine_(r);
      // [2026-11-15] 유산소 행의 칸이 비었거나 기준 미달이면 바로 알린다(11-14 사고: 칸이 비어 미인정됐는데 아무도 몰랐음)
      if(String(r.part || '').trim() === '유산소'){
        const ci = cardioCreditInfo_(r);
        if(!ci.ok) msg += '\n⚠️ 인정 유산소로 세지 않음: ' + ci.reason + (ci.reason.indexOf('비어') >= 0 ? ' — 운동시간(durationMin)·거리(distanceKm) 칸을 채워 같은 이름으로 다시 올려 주세요.' : '');
        else if(ci.reason) msg += '\nℹ️ ' + ci.reason;
      }








      sendTelegramMessage_(msg);
    });
  }








  if(data.meals && data.meals.length){
    // 같은 파일에 여러 날짜가 섞여 있을 수 있으니 날짜별로 한 번씩만 요약 발송
    const dates = [...new Set(data.meals.map(m => m.date))];
    const allWorkouts = readSheet_(ss, SHEETS.workouts);
    const allInbody = readSheet_(ss, SHEETS.inbody);
    const prVolumeKg = allWorkouts.reduce((max,w) => Math.max(max, parseVolume_(w.volume)), 0);








    dates.forEach(date => {
      const justRegistered = data.meals.find(m => m.date === date);
      const todaysMeals = readSheet_(ss, SHEETS.meals).filter(r => r.date === date);
      const todaysWorkouts = allWorkouts.filter(r => r.date === date);








      // 1번: 누적합계에 round1_ 적용해 부동소수점 오차 제거
      const totalCal = round1_(todaysMeals.reduce((s,m) => s + (Number(m.calories) || 0), 0));
      const totalProt = round1_(todaysMeals.reduce((s,m) => s + (Number(m.protein) || 0), 0));
      const totalCarb = round1_(todaysMeals.reduce((s,m) => s + (Number(m.carbs) || 0), 0));








      // 목표 계산용 값 산출
      const bmr = bmrForTargetOn_(allInbody, date);
      const eatKcal = todaysWorkouts.reduce((s,w) => s + (Number(w.calories) || 0), 0);
      const todayVolumeKg = todaysWorkouts.reduce((s,w) => s + parseVolume_(w.volume), 0);
      const hasStrengthToday = todayVolumeKg > 0;








      const calT = computeCalorieTarget_(bmr, eatKcal);
      let msg = `🍽 <b>식단 등록</b> (${date})\n` +
        `${justRegistered.calories!=null ? justRegistered.calories+'kcal' : '-'} · 단백 ${justRegistered.protein!=null ? justRegistered.protein+'g' : '-'} · 탄수 ${justRegistered.carbs!=null ? justRegistered.carbs+'g' : '-'}\n\n` +
        `📊 오늘 누적 식단: ${totalCal}kcal · 단백 ${totalProt}g · 탄수 ${totalCarb}g`;








      const kt_ = kcalWeekTargetOn_(ss, date);
      msg += `\n· 칼로리는 하루가 아니라 이번 주 평균 ${kt_.mid.toLocaleString()}kcal(${kt_.low.toLocaleString()}~${kt_.high.toLocaleString()}, 운동 가산 +${kt_.add})로 봐요 — 오늘 누적 ${totalCal}kcal`;
      const pr_ = proteinRuleFor_(date);
      msg += `\n· 단백질 목표 ${pr_.targetLow}~${pr_.targetHigh}g (${formatDelta_(totalProt, pr_.targetLow, pr_.targetHigh)})`;








      if(todaysWorkouts.length){
        msg += `\n\n🏋️ 오늘 운동 ${todaysWorkouts.length}건\n`;
        msg += todaysWorkouts.map(w => `· ${escapeHtml_(w.name)}${w.calories ? ` (${w.calories}kcal)` : ''}`).join('\n');
      } else {
        msg += `\n\n🏋️ 오늘 운동 기록 없음`;
      }








      sendTelegramMessage_(msg);
    });
  }
}








/**
 * [2026-08-04 추가] 저녁 요약 알림("상세형" 알림의 요약 부분).
 * Apps Script 트리거(시간 기반, 예: 매일 21시)로 이 함수를 직접 실행하도록 등록해야 함
 * — 코드 배포만으로는 자동 등록되지 않고, 편집기의 "트리거" 메뉴에서 한 번 수동 등록 필요
 * (파일 상단 "텔레그램 연동 설정" 안내 6번 참고).
 * [2026-08-05 수정] notifyImmediate_와 동일하게 칼로리/단백질/탄수화물 목표·델타 표시 추가.
 * [2026-08-06 수정(1,5번)] 누적합계 round1_ 적용, "오늘 N목표 중 M개 달성" 한 줄 요약 추가.
 * [2026-10-04 수정] 맨 아래에 "하루 점수(100점)" 블록 추가(기존 본문은 그대로). 점수는 이 시점에
 * 계산해 DailyScore 시트에도 '잠정'으로 저장한다(밤에 기록이 더 들어오면 applyIncoming_가 덮어씀).
 * 점수 계산·저장이 실패해도 기존 저녁 요약 발송은 막지 않는다.
 */
function sendEveningDigest(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  // [2026-09-19 추가, 개선안 20선 2번] 텔레그램 메시지 작성 전 항상 최신 goals를 반영.
  applyGoalsOverride_(ss);
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const inbody = readLive_(ss, 'inbody').filter(r => r.date === today);
  const workouts = readSheet_(ss, SHEETS.workouts).filter(r => r.date === today);
  const allInbody = readLive_(ss, 'inbody');
  const allWorkouts = readSheet_(ss, SHEETS.workouts);
  const allMeals_ = readLive_(ss, 'meals'); // 2026-11-20: 한 번만 읽어 오늘자 필터·주간점수 계산에 같이 씀
  const meals = allMeals_.filter(r => r.date === today);

  // [2026-11-20] 주간 점수는 식단 섹션(이번 주 평균 표시)과 맨 아래 점수 블록이 같은 값을 쓰도록 먼저 한 번만 계산
  let wsRes_ = null;
  try{ wsRes_ = computeWeeklyScore_(wsWeekStart_(today), allWorkouts, allMeals_, today); }
  catch(wsErr){ Logger.log('주간 점수 계산 실패(요약은 계속 진행): ' + wsErr); }

  let summaryLine = '';
  let mealSection = '';

  if(meals.length){
    const totalCal = round1_(meals.reduce((s,m) => s + (Number(m.calories) || 0), 0));
    const totalProt = round1_(meals.reduce((s,m) => s + (Number(m.protein) || 0), 0));
    const totalCarb = round1_(meals.reduce((s,m) => s + (Number(m.carbs) || 0), 0));
    const totalFat_ = mealsFatTotal_(meals); // 2026-11-20: items[].fat 전부 있을 때만 합산, 아니면 null(미기록)

    const pr_ = proteinRuleFor_(today);
    const protDelta = formatDelta_(totalProt, pr_.targetLow, pr_.targetHigh);
    const protScoreOk_ = totalProt >= pr_.low;

    // [2026-11-07] 하루 목표 요약은 단백질만(칼로리는 주 평균, 탄수 목표 폐지)
    summaryLine = `✨ 오늘 단백질 ${protDelta === '범위내' ? '목표 달성' : goalStatusLabel_(protDelta)}\n\n`;

    mealSection = `🍽 식단 합계: ${totalCal}kcal · 단백 ${totalProt}g · 탄수 ${totalCarb}g · 지방 ${totalFat_ != null ? totalFat_ + 'g' : '미기록'}`;
    const kt_ = kcalWeekTargetOn_(ss, today);
    mealSection += `\n· 이번 주 운동 합계 ${kt_.eat.toLocaleString()}kcal → 가산 +${kt_.add} → 이번 주 목표 ${kt_.mid.toLocaleString()}kcal(밴드 ${kt_.low.toLocaleString()}~${kt_.high.toLocaleString()})`;
    mealSection += `\n· 오늘 섭취 ${totalCal}kcal` + (wsRes_ ? ` / 이번 주 평균 ${wsRes_.counts.avgKcal.toLocaleString()}kcal(오늘 제외, 기록 ${wsRes_.counts.recordDays}일)` : '');
    mealSection += `\n· 단백질: 목표 ${pr_.targetLow}~${pr_.targetHigh}g(${protDelta}) · 점수 기준 ${pr_.low}g 이상(${protScoreOk_ ? '충족' : '미충족'})`;
  } else {
    mealSection = `🍽 식단 기록 없음`;
  }

  // [2026-11-21 수정] 제목·순서 개편(요청문 2차): 제목 → 인바디 한 줄 → 미기록 한 줄(있는 항목은 기존처럼 표시)
  // → 주간 점수 → 남은 요일. 점수 계산·식단/운동 집계 로직은 건드리지 않음.
  let msg = `🌙 <b>하루 요약 · ${formatMonthDayWeekday_(today)}</b>\n\n`;

  if(inbody.length){
    const r = inbody[0];
    msg += `📊 ${r.weight}kg · ` + ([r.muscle, r.fat, r.fatPct].some(v => dsNum_(v) === null) ? '체성분 미측정' : `근 ${r.muscle} · 지방 ${r.fat} (${r.fatPct}%)`) + '\n';
  } else {
    // [2026-11-20 추가, 유지] 당일 인바디가 없을 때 이전 값을 지금 값처럼 보여주지 않음
    const lastInbody_ = allInbody.filter(r => r.weight != null).sort((a,b) => b.date.localeCompare(a.date))[0];
    msg += `📊 오늘 인바디 없음(마지막 ${lastInbody_ ? formatMonthDayWeekday_(lastInbody_.date) : '기록 없음'})\n`;
  }

  // [2026-11-21 추가] 운동·식단 미기록을 한 줄로 압축("미기록"≠"안 함" — ⚠️는 쓰지 않음)
  const missingToday_ = [];
  if(!workouts.length) missingToday_.push('운동');
  if(!meals.length) missingToday_.push('식단');
  if(missingToday_.length) msg += `📝 오늘 미기록: ${missingToday_.join(' · ')}\n`;
  msg += '\n';

  // [2026-11-20 수정, 유지] 운동을 part 기준 근력/유산소/기타로 분류하고, 유산소는 인정/미인정 사유를 같이 표시
  if(workouts.length){
    const strengthW = [], cardioW = [], etcW = [];
    workouts.forEach(w => {
      if(String(w.part || '').trim() === '유산소') cardioW.push(w);
      else if(wsIsStrength_(w)) strengthW.push(w);
      else etcW.push(w);
    });
    const basicLine_ = w => {
      let l = `· ${escapeHtml_(w.name || '')}`;
      if(w.calories) l += ` (${w.calories}kcal)`;
      l += buildWorkoutSummaryLine_(w);
      if(!w.durationMin) l += ' · 시간 미기록';
      return l;
    };
    if(strengthW.length) msg += `🏋️ 근력 ${strengthW.length}건\n` + strengthW.map(basicLine_).join('\n') + '\n\n';
    if(cardioW.length){
      msg += `🏃 유산소 ${cardioW.length}건\n`;
      cardioW.forEach(w => {
        let l = `· ${escapeHtml_(w.name || '')}`;
        if(w.calories) l += ` (${w.calories}kcal)`;
        l += buildWorkoutSummaryLine_(w);
        const ci = cardioCreditInfo_(w);
        l += ci.ok ? ' · 인정' : ` · 미인정(${ci.reason})`;
        msg += l + '\n';
      });
      msg += '\n';
    }
    if(etcW.length) msg += `🔹 기타 ${etcW.length}건\n` + etcW.map(basicLine_).join('\n') + '\n\n';
  }
  if(summaryLine) msg += summaryLine;
  if(mealSection) msg += mealSection + '\n\n';

  // [2026-10-04 추가, 유지] 하루 점수 블록(2026-10-03분부터). 실패해도 위 요약은 그대로 발송.
  try{
    if(today >= DAILY_SCORE_START_DATE_){
      const scoreRes = computeDailyScoreForDate_(today, allInbody, allWorkouts, allMeals_);
      withWriteLock_(() => { saveDailyScore_(ss, scoreRes, '잠정'); if(wsRes_) saveWeeklyScore_(ss, wsRes_); }, 20000); // 2026-12-31-d: 잠금 안에서 쓰기(못 얻으면 내일 아침 확정 때 계산) / [2026-11-07] 저녁 요약에는 하루 점수 대신 이번 주 점수를 붙인다(하루 점수는 시트에만 계속 저장)
      const statusLabel_ = wsRes_ ? `${wsRes_.status === '확정' ? '확정' : '잠정'} · 월~${weekdayKo_(today)} · 기록 ${wsRes_.counts.recordDays}일` : '';
      msg += formatWeeklyScoreBlock_(wsRes_, statusLabel_);
      // [2026-11-21 추가] 남은 요일로 채울 칸 안내(SHOW_WEEK_REMAINING_, 기본 true)
      if(SHOW_WEEK_REMAINING_ && wsRes_){
        const remainingBlock_ = buildWeekRemainingBlock_(wsRes_, today, allMeals_);
        if(remainingBlock_) msg += '\n\n' + remainingBlock_;
      }
    }
  } catch(scoreErr){
    Logger.log('하루 점수 계산/저장 실패(저녁 요약은 그대로 발송): ' + scoreErr);
  }
  sendTelegramMessageSplit_(msg);
}








// [2026-10-18] GitHub 자동배포 함수(getGithubConfig_/deployFileToGithub_/processDeploy_/chunkPropKey_/processDeployChunk_) 삭제 — 파일 상단 변경 기록 참고.








/**
 * [2026-09-18 추가, 6-A 자동화] aiAnalysis/comprehensiveReport를 새 값으로 덮어쓰기 직전에,
 * "지금까지 저장돼 있던 값"을 ReportHistory 시트에 한 줄 보관.
 * 배경: notion-integration-analysis.md에서 확인된 구조적 한계 — Meta 'aiAnalysis'/
 * 'comprehensiveReport'는 매번 완전히 덮어써지는 구조라 지난 분석이 영구 소실됨(히스토리
 * 없음). 덮어쓰기 로직 자체는 그대로 두고(기존 앱 동작과 완전히 동일하게 유지), 덮어써지기
 * "직전"의 값만 별도 시트에 자동으로 옮겨 적재 — 사람이 매번 복사해둘 필요가 없다.
 * 완전히 동일한 내용이 반복 저장되는 경우(예: 같은 날 재동기화)는 직전 아카이브 행과
 * 비교해서 중복 적재하지 않음.
 */
function archiveReportBeforeOverwrite_(ss, metaKey, dateKey, typeLabel){
  const existing = getMeta_(ss, metaKey);
  if(!existing) return; // 처음 작성되는 경우 보관할 이전 값이 없음
  if(String(existing).indexOf('[자동 요약]') === 0) return; // 2026-12-26~27에 서버가 적던 자동 요약은 보관하지 않음
  const sh = getOrCreateSheet_(ss, SHEETS.reportHistory.name, SHEETS.reportHistory.cols);
  const values = sh.getDataRange().getValues();
  const lastRow = values.length > 1 ? values[values.length-1] : null;
  if(lastRow && lastRow[1]===typeLabel && lastRow[2]===existing) return; // 직전 아카이브와 완전히 동일 — 중복 적재 방지
  const existingDate = getMeta_(ss, dateKey) || '';
  sh.appendRow([existingDate, typeLabel, existing]);
  invalidateSheetCache_(SHEETS.reportHistory.name);
}








/**
 * [2026-09-18 추가, 1-B 자동화] 운동 데이터 수신 시 종목별 추정 1RM(Epley 공식: 무게×(1+횟수/30))을
 * 계산해 역대 최고치와 비교, 새 PR이면 텔레그램으로 즉시 알림.
 * 배경: 2026-09-13 aiAnalysis 텍스트에서 Claude가 종목별 1RM을 매번 수동으로(그것도 "비교 시점이
 * 오래돼 직접비교 신뢰도 낮음" 수준으로 부정확하게) 비교하고 있었음 — exercises 배열에 이미
 * name/sets/reps/weight가 구조화돼 저장되고 있으므로, 그 원시 데이터로 서버가 자동 비교할 수 있음.
 * 반드시 "이번 배치를 시트에 반영(upsertSheet_)하기 전"에 호출해야 함 — 반영 후에 호출하면
 * 방금 들어온 값이 "기존 최고기록"에 섞여 자기 자신과 비교하는 꼴이 되어 PR을 놓친다.
 */
function estimate1RM_(weight, reps){
  const w = Number(weight), r = Number(reps);
  if(!w || !r || w<=0 || r<=0) return null;
  return w * (1 + r/30); // Epley 공식
}
/**
 * [2026-10-05 추가] 종목 1개의 "이번 세션 최고 추정 1RM"과 그 세트(무게×횟수)를 구함. 계산 불가면 null.
 * 실제 업로드 형식: {name, part, maxWeight, oneRM, sets:[{weight,reps}, ...]} — 세트별로 계산해 최댓값을 취함
 * (저장돼 있는 oneRM 필드는 반올림된 값이라 쓰지 않고 sets 원본에서 다시 계산).
 * 제외 대상: ①어시스티드(이름에 '어시스티드'/assist, 또는 세트에 assist 필드 — assist는 덜어준 무게라 의미가 반대)
 * ②sets가 배열이 아닌 옛 평평한 형식(reps가 총 횟수라 그대로 계산하면 1RM이 부풀음).
 */
function bestOneRMFromExercise_(ex){
  if(!ex || !Array.isArray(ex.sets)) return null;
  if(/어시스티드|assist/i.test(String(ex.name || ''))) return null;
  let best = null;
  ex.sets.forEach(st => {
    if(!st || typeof st !== 'object') return;
    if(st.assist !== undefined && st.assist !== null && st.assist !== '') return;
    const oneRM = estimate1RM_(st.weight, st.reps);
    if(oneRM == null) return;
    if(!best || oneRM > best.oneRM) best = {oneRM: oneRM, weight: Number(st.weight), reps: Number(st.reps)};
  });
  return best;
}
// [2026-11-11] 앱은 최근 14일 운동을 매번 보내므로, 이미 검사한 운동(날짜|이름|세트 내용 서명이 같음)은 건너뛴다.
// 서명이 바뀐(수정된) 운동이나 처음 보는 운동만 검사한다. 값은 스크립트 속성 prSeen(최근 80건)에 저장.
function prKey_(w){ return String(w.date || '').slice(0, 10) + '|' + String(w.name || '').trim(); }
function prSig_(w){
  const s = JSON.stringify((w.exercises || []).map(ex => [ex && ex.name, ex && ex.sets]));
  let h = 5381; for(let i = 0; i < s.length; i++){ h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; }
  return h.toString(36) + ':' + s.length;
}
function prSeenLoad_(){
  try{ const raw = propGet_('prSeen'); const o = raw ? JSON.parse(raw) : {}; return (o && typeof o === 'object') ? o : {}; }catch(e){ return {}; }
}
function prSeenSave_(seen){
  try{
    const keys = Object.keys(seen).sort().slice(-80); // 키는 날짜로 시작하므로 정렬하면 오래된 것부터 빠진다
    const o = {}; keys.forEach(k => { o[k] = seen[k]; });
    propSet_('prSeen', JSON.stringify(o));
  }catch(e){ Logger.log('prSeen 저장 실패(PR 검사는 정상): ' + e); }
}
function checkAndNotifyExercisePRs_(ss, incomingWorkouts){
  if(!incomingWorkouts || !incomingWorkouts.length) return;
  const withEx0_ = incomingWorkouts.filter(w => Array.isArray(w.exercises) && w.exercises.length);
  if(!withEx0_.length) return;
  const prSeen_ = prSeenLoad_();
  const withExercises = withEx0_.filter(w => prSeen_[prKey_(w)] !== prSig_(w));
  if(!withExercises.length) return; // 전부 이미 검사한 운동 — 시트를 읽지 않고 끝냄








  const existingWorkouts = readSheet_(ss, SHEETS.workouts); // 이번 배치 반영 "전" 기존 기록만
  const historyMax = {}; // 정규화된 종목명 -> {oneRM, date}
  const normName = n => String(n||'').replace(/\s+/g,'').toLowerCase();
  existingWorkouts.forEach(w => {
    if(!Array.isArray(w.exercises)) return;
    w.exercises.forEach(ex => {
      const best = bestOneRMFromExercise_(ex); // [2026-10-05] ex.weight/ex.reps 대신 sets 배열에서 계산
      if(best==null || !ex.name) return;
      const key = normName(ex.name);
      if(!historyMax[key] || best.oneRM > historyMax[key].oneRM) historyMax[key] = {oneRM: best.oneRM, date: w.date};
    });
  });








  const prHits = [];
  withExercises.forEach(w => {
    w.exercises.forEach(ex => {
      const best = bestOneRMFromExercise_(ex); // [2026-10-05] 세트 중 추정 1RM이 가장 높은 세트 기준
      if(best==null || !ex.name) return;
      const key = normName(ex.name);
      const prev = historyMax[key];
      if(!prev || best.oneRM > prev.oneRM){
        prHits.push({name: String(ex.name).trim(), oneRM: best.oneRM, prevOneRM: prev ? prev.oneRM : null, weight: best.weight, reps: best.reps, date: w.date});
        historyMax[key] = {oneRM: best.oneRM, date: w.date}; // 같은 배치 안에서 같은 종목이 여러 번 나와도 순차 비교되도록 갱신
      }
    });
  });








  if(prHits.length){
    const lines = prHits.map(h =>
      `🏆 ${escapeHtml_(h.name)}: 추정 1RM ${Math.round(h.oneRM)}kg (${h.weight}kg×${h.reps}회)` +
      (h.prevOneRM ? ` — 이전 최고 ${Math.round(h.prevOneRM)}kg` : ' — 첫 기록')
    );
    sendTelegramMessage_(
      `🏆 <b>PR 경신!</b> (${withExercises[0].date})\n${lines.join('\n')}\n\n` +
      `※ Epley 공식(무게×(1+횟수/30)) 기반 추정치이며 실측 1RM과 다를 수 있어요.`
    );
  }
  withExercises.forEach(w => { prSeen_[prKey_(w)] = prSig_(w); }); // [2026-11-11] 검사 끝난 운동 표시
  prSeenSave_(prSeen_);
}








const REMINDER_ALERT_DEDUPE_PREFIX_ = 'reminderAlertDate::';
function shouldAlertOncePerDay_(key, todayStr){
  const props = PropertiesService.getScriptProperties();
  const propKey = REMINDER_ALERT_DEDUPE_PREFIX_ + key;
  if(props.getProperty(propKey) === todayStr) return false;
  props.setProperty(propKey, todayStr);
  return true;
}
/** 2026-12-21b: 공백 알림은 공백이 시작된 때 1번 — 기준 = 마지막 기록일(새 기록이 생기면 다음 공백에서 다시 알림). */
function shouldAlertOncePerGap_(key, lastRecordDate){
  return shouldAlertOncePerDay_(key, 'since:' + lastRecordDate);
}
function daysBetween_(dateStr, todayStr){
  return Math.round((new Date(todayStr+'T00:00:00').getTime() - new Date(dateStr+'T00:00:00').getTime()) / 86400000);
}
/**
 * [2026-09-18 추가, 7-A·8 자동화] 진짜 백그라운드 리마인더 + 데이터 신뢰도 공백 알림.
 * 기존 index.html의 checkReminders()는 "앱을 열었을 때"만 검사하는 구조라(코드 주석에도
 * "진짜 백그라운드 푸시는 이 프로젝트 범위 밖"이라 명시돼 있었음), 앱을 안 열면 인바디 2일
 * 공백/저항운동 5일 공백 리마인더가 전혀 전달되지 않았다. 이 함수는 동일한 조건 + 체성분
 * (근육/체지방) 실측 공백 조건을 서버(시간 기반 트리거)에서 검사해 텔레그램으로 직접 발송한다.
 * [2026-09-18 수정] sendEveningDigest처럼 시간 기반 트리거(매일 오전 9시대)로 실행되도록 설계된
 * 함수 — 예전엔 이걸 사람이 직접 Apps Script 편집기에서 등록해야 했지만, 이제 ensureTriggersInstalled_()가
 * doGet() 호출 시 자동으로 등록해주므로 별도 수동 등록이 필요 없음(파일 상단 "텔레그램 연동 설정"
 * 6번 참고). 같은 날 트리거가 여러 번 겹쳐 돌아도 알림이 중복
 * 발송되지 않도록 알림 종류별로 날짜 기준 dedupe 적용(reportInboxHealth_와 다른 방식 — 이쪽은
 * "장애 지속"이 아니라 "하루 1회"가 기준이라 더 단순한 날짜 비교로 충분함).
 * [2026-10-04 추가] 맨 앞에서 어제 하루 점수를 한 번 더 계산해 '확정'으로 마감한다
 * (finalizeYesterdayDailyScore_, 실패해도 아래 리마인더는 그대로 진행).
 */
// 2026-09-19 추가(20선 5번): index.html의 BODY_PARTS/EXERCISE_PART_MAP/inferPartsForEntry(w)를
// 그대로 이식 — checkDailyReminders()의 저항운동 공백판정을 클라이언트와 완전히 동일한 기준으로
// 맞추기 위함. 주의: 두 파일은 별도 배포 단위라 자동 동기화 수단이 없다 — index.html 쪽 세
// 상수/함수가 바뀌면 이 사본도 함께 수동으로 갱신해야 판정이 다시 어긋나지 않는다.
const BODY_PARTS_ = ['등','이두','하체','어깨','가슴','삼두'];
const EXERCISE_PART_MAP_ = {
  '레그프레스':'하체','머신 레그프레스':'하체','힙어브덕션':'하체','힙 어브덕션':'하체',
  '힙어덕션':'하체','힙 어덕션':'하체','핵스쿼트':'하체','머신 핵스쿼트':'하체','머신 핵 스쿼트':'하체',
  '레그익스텐션':'하체','레그 익스텐션':'하체','레그컬':'하체','런지':'하체','와이드스쿼트':'하체','바벨 와이드스쿼트':'하체',
  '랫풀다운':'등','머신 랫풀다운':'등','케이블시티드로우':'등','케이블 시티드로우':'등','시티드로우':'등',
  '풀업':'등','친업':'등','어시스티드 풀업':'등','어시스티드 친업':'등','원암로우':'등','원암 아이소레터럴로우':'등',
  '데드리프트':'등','페이스풀':'등',
  '머신플라이':'가슴','머신 플라이':'가슴','벤치프레스':'가슴','덤벨 플랫벤치프레스':'가슴','덤벨 플랫 벤치 프레스':'가슴',
  '체스트프레스':'가슴','케이블체스트프레스':'가슴','케이블 체스트프레스':'가슴','인클라인체스트프레스':'가슴',
  '숄더프레스':'어깨','시티드 덤벨 숄더프레스':'어깨','플레이트 숄더프레스':'어깨','레터럴레이즈':'어깨',
  '덤벨레터럴레이즈':'어깨','덤벨 레터럴레이즈':'어깨','프론트레이즈':'어깨','사이드레터럴레이즈':'어깨',
  '바이셉컬':'이두','덤벨바이셉컬':'이두','덤벨 바이셉컬':'이두','바벨바이셉컬':'이두','바벨 바이셉컬':'이두','케이블컬':'이두',
  '트라이셉익스텐션':'삼두','케이블로프트라이셉익스텐션':'삼두','케이블 로프 트라이셉익스텐션':'삼두','트라이셉푸시다운':'삼두','케이블트라이셉푸시다운':'삼두',
};
// [2026-10-02 수정] 앱(index.html 빌드 2026-10-02-a)의 inferPartsForEntry와 같은 규칙으로 맞춤.
// ① part가 정확히 '유산소'인 순수 유산소 세션은 note를 훑지 않는다(note의 "어깨 석회성건염 치료 중",
//    "등/이두 근력 직후 연속 진행" 같은 설명 문구가 부위로 잡혀 걷기·러닝머신이 저항운동으로 오인식됨).
// ② 종목 part가 '가슴/삼두'처럼 복합 표기면 BODY_PARTS_ 단위로 분해한다.
function inferPartsForEntry_(w){
  if(dsIsAux_(w)) return []; // 2026-12-31-d: 앱 inferPartsForEntry와 같게(보조운동 제외, 구분이 있으면 메모를 읽지 않음, '하체 없음' 같은 문구 제외)
  const parts = new Set();
  if(w.exercises && w.exercises.length){
    w.exercises.forEach(ex => {
      if(!ex.part) return;
      const exPart = String(ex.part);
      const found = BODY_PARTS_.filter(p => p === '등' ? /(^|[^가-힣])등(?![가-힣])/.test(exPart) : exPart.indexOf(p) !== -1);
      if(found.length) found.forEach(p => parts.add(p)); else parts.add(exPart);
    });
  }
  if(parts.size===0){
    const pureCardio = String(w.part||'').trim() === '유산소';
    const hasPart = String(w.part||'').trim() !== '';
    const noteTxt = hasPart ? '' : String(w.note||'')
      .replace(/(마지막|지난|직전|이전)\s*[가-힣A-Za-z]+/g,' ')
      .replace(/[가-힣A-Za-z]+\s*(운동\s*)?(없음|없었|제외|미진행|못\s*함|안\s*함|쉬)/g,' ');
    const text = (pureCardio || hasPart) ? `${w.name||''} ${w.part||''}` : `${w.name||''} ${w.part||''} ${noteTxt}`;
    BODY_PARTS_.forEach(p => {
      if(p === '등'){
        if(/(^|[^가-힣])등(?![가-힣])/.test(text)) parts.add(p);
      } else if(text.includes(p)){
        parts.add(p);
      }
    });
    Object.keys(EXERCISE_PART_MAP_).forEach(k => { if(text.includes(k)) parts.add(EXERCISE_PART_MAP_[k]); });
  }
  return [...parts];
}








// [2026-09-19 추가, 20선 13번] index.html computeGoalDriftInsight()의 "정체" 판정(tone:'warn')만
// 서버에도 이식 — 다른 두 tone(목표 달성/추정 도달주수)은 알림으로 보낼 만한 경보가 아니라서
// 제외. movingAverage(arr,'fatPct',7)와 동일한 "최근 win개 레코드 단순평균" 방식, 이후 최근
// 14개 지점에 대한 단순선형회귀로 추세 기울기를 구하는 계산까지 클라이언트와 동일하게 맞췄다.
const FAT_TARGET_PCT_ = 17; // 2026-12-21b: 현재 목표 체지방률 16~17%의 상단(폐지된 20%·18% 목표는 쓰지 않음, 앱 NEW_GOAL.fatPctHi와 같음)
function computeGoalDriftAlertServer_(allInbody, targetPct){
  const withFatPct = allInbody.filter(r=>r.fatPct!=null && r.fatPct!=='' && !isNaN(r.fatPct)).map(r=>({...r, fatPct:Number(r.fatPct)}));
  if(withFatPct.length < 14) return null;
  const win = 7;
  const maVals = withFatPct.map((row,i) => {
    const slice = withFatPct.slice(Math.max(0,i-win+1), i+1);
    return slice.reduce((s,r)=>s+r.fatPct,0)/slice.length;
  });
  const recent = maVals.slice(-14);
  const n = recent.length;
  const dates = withFatPct.slice(-14).map(r=>String(r.date).slice(0,10));
  const xs = dates.map(d=>daysBetween_(dates[0], d)); // 2026-12-21b: 측정 순번이 아니라 실제 날짜 간격
  const xMean = xs.reduce((a,b)=>a+b,0)/n;
  const yMean = recent.reduce((a,b)=>a+b,0)/n;
  let num=0, den=0;
  for(let i=0;i<n;i++){ num += (xs[i]-xMean)*(recent[i]-yMean); den += (xs[i]-xMean)*(xs[i]-xMean); }
  const slopePerDay = den!==0 ? num/den : 0; // %p/일 — 양수면 오르는 중
  const target = targetPct || FAT_TARGET_PCT_;
  if(recent[recent.length-1] <= target) return null; // 목표 달성 — 경보 대상 아님
  if(slopePerDay >= -0.005){
    return {weeklyDeltaPct: slopePerDay*7, nextGoalLabel: '목표', nextGoalPct: target};
  }
  return null;
}








/**
 * [2026-10-04 추가] 어제 하루 점수를 다시 계산해 '확정'으로 저장(오전 트리거에서 호출).
 * 밤 사이 기록이 더 들어온 경우를 반영하기 위함. 시작일 이전·식단 미기록이면 아무것도 하지 않는다.
 */
function finalizeYesterdayDailyScore_(ss, todayStr){
  const yesterday = dsDateMinus_(todayStr, 1);
  if(yesterday < DAILY_SCORE_START_DATE_) return;
  if(withWriteLock_(() => refreshDailyScoresForDates_(ss, [yesterday]), 20000).busy){ scorePendSave_(scorePendMerge_({meals: [{date: yesterday}]})); propsFlush_(); } // 2026-12-31-d: 잠금 안에서 쓰기, 못 얻으면 다음 저장 때
}








function checkDailyReminders(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  // [2026-10-04 추가] 어제 점수 확정(실패해도 아래 리마인더는 그대로 진행)
  try{ finalizeYesterdayDailyScore_(ss, today); }catch(finErr){ Logger.log('어제 하루 점수 확정 실패: ' + finErr); }
  applyGoalsOverride_(ss); // [20선 13번] PROTEIN_TARGET_RANGE_/FAT_GOALS_ 등을 goals 최신값으로 갱신
  const allInbody = readSheet_(ss, SHEETS.inbody).filter(r => r.weight!=null).sort((a,b)=>a.date.localeCompare(b.date));
  const allWorkouts = readSheet_(ss, SHEETS.workouts);
  // 1) 인바디(체중 포함 아무 기록이든) 공백 2일 이상 — index.html checkReminders()와 동일 조건
  if(allInbody.length){
    const last = allInbody[allInbody.length-1];
    const gap = daysBetween_(last.date, today);
    if(gap>=2 && shouldAlertOncePerGap_('inbodyGap', last.date)){
      sendTelegramMessage_(`⏰ <b>인바디 기록이 ${gap}일째 없어요</b>\n오늘 측정해서 기록해두면 추세 판단이 더 정확해져요(공백이 길수록 이동평균이 흔들려요).`);
    }
  }








  // 2) [7-A] 체성분(근육/체지방) 실측 공백 — 체중은 기록됐지만(여행 중 체중계만 사용 등)
  //    체성분 실측이 오래된 경우 별도 알림. index.html 쪽 "데이터 신뢰도 배지"의 서버측 대응.
  const fullBC = allInbody.filter(r => r.muscle!=null && r.muscle!=='' && r.fat!=null && r.fat!=='');
  if(fullBC.length){
    const lastBC = fullBC[fullBC.length-1];
    const bcGap = daysBetween_(lastBC.date, today);
    // 2026-12-21b: 체중 기록은 있는데 체성분만 비었을 때만(전체 공백은 위 1번이 알림) · 공백마다 1번
    if(bcGap>=3 && daysBetween_(allInbody[allInbody.length-1].date, today)<2 && shouldAlertOncePerGap_('bodyCompGap', lastBC.date)){
      sendTelegramMessage_(`⚠️ <b>체성분(골격근·체지방) 실측이 ${bcGap}일째 없어요</b>\n체중 기록은 있어도 골격근·체지방 이동평균 계산은 정체돼요. InBody로 측정해주세요.`);
    }
  }








  // 3) 저항운동 공백 5일 이상 — 2026-09-19 수정(20선 5번): 기존엔 "exercises 배열이 있거나
  //    part가 유산소가 아님"이라는 근사치를 썼는데, index.html checkReminders()가 실제로 쓰는
  //    inferPartsForEntry(w).length>0과 결과가 다를 수 있어(종목명 텍스트 매칭 케이스 등) 앱
  //    화면의 "공백 N일째" 배너와 텔레그램 알림이 서로 다른 날짜를 가리킬 가능성이 있었음.
  //    아래 inferPartsForEntry_는 그 클라이언트 함수를 그대로 이식한 것 — 두 판정을 완전히 통일.
  //    2027-01-01c: 근력 횟수에 세는 기록(wsIsStrength_, 종목 없는 '근력운동' 포함)도 셈 — 앱 isResistanceEntry_와 같은 규칙.
  const resistanceDates = allWorkouts
    .filter(w => wsIsStrength_(w) || inferPartsForEntry_(w).length>0)
    .map(w=>w.date).sort();
  if(resistanceDates.length){
    const lastR = resistanceDates[resistanceDates.length-1];
    const rGap = daysBetween_(lastR, today);
    if(rGap>=5 && shouldAlertOncePerGap_('resistanceGap', lastR)){ // 2026-12-21b: 5일째 1번만
      sendTelegramMessage_(`⏰ <b>저항운동이 ${rGap}일째 없어요</b>\n마지막 기록일: ${lastR}. 여행·부상 등 이유가 있다면 기록 시 "특이조건"으로 남겨두면 추세 비교에서 자동 보정돼요.`);
    }
  }








  // 4) 식사 기록 공백 2일 이상 — 공백이 시작됐을 때 1번(2026-12-21b).
  //    2026-12-21b: 섭취 칼로리 높음·낮음, 단백질 부족, 체지방률 추세 정체 알림은 삭제(점검은 월 1회).
  const allMeals = readSheet_(ss, SHEETS.meals);
  if(allMeals.length){
    const lastMealDate = allMeals.map(m=>m.date).sort().slice(-1)[0];
    const mealGap = daysBetween_(lastMealDate, today);
    if(mealGap>=2 && shouldAlertOncePerGap_('mealGap', lastMealDate)){
      sendTelegramMessage_(`⏰ <b>식사 기록이 ${mealGap}일째 없어요</b>\n마지막 식사 기록일: ${lastMealDate}. 기록이 밀리면 칼로리·단백질 목표 준수율 계산도 최신 상태를 반영하지 못해요.`);
    }
  }
}
/** incoming 데이터를 InBody/Workouts/Meals/Steps/Waist/Meta에 반영하는 공통 처리
 *  [2026-07-17 재수정] meals는 date+note 매칭에서 다시 "날짜만" 매칭으로 되돌림.
 *  실제 운영 방식이 "하루 총합 1건을 매번 note까지 다시 써서 갱신 업로드"라
 *  note가 매번 바뀌면서 date+note 매칭이 매번 새 행을 만들어 중복이 발생함(실제 확인됨).
 *  운동(workouts)은 항상 개별 세션 단위로 올리므로 date+name 매칭 그대로 유지.
 *  [2026-07-29·07-31 추가 → 2026-10-18 제거] deployFiles/deployChunk(GitHub 자동배포) 처리는 삭제됨.
 *  [2026-08-04 추가] data.comprehensiveReport가 있으면 Meta에 저장(리포트 탭용).
 *  [2026-10-04 추가] 맨 끝에서 하루 점수(DailyScore)를 다시 계산해 저장(refreshDailyScoresForPayload_) —
 *  실패해도 데이터 반영 자체는 영향받지 않도록 try/catch로 감쌈.
 */
// [2026-12-04] 채팅 업로드(Drive 인박스·?push)로 들어온 기록은 수정 시각(updatedAt)이 비어 있어, 앱에서 그 기록을 고쳐도
// 앱 병합 규칙(양쪽 다 시각이 있어야 더 최신 쪽 채택)이 늘 시트 값을 골라 되돌아갔다. 앱이 보낸 것(fromApp)은 앱이 이미 시각을 적으므로 건드리지 않는다.
const STAMP_COLLECTIONS_ = ['inbody','workouts','meals','steps','waist','sideEffects'];
function stampIncomingUpdatedAt_(data, nowIso){
  if(!data) return 0;
  let n = 0;
  STAMP_COLLECTIONS_.forEach(k => {
    if(!Array.isArray(data[k])) return;
    data[k] = data[k].map(r => {
      if(!r || typeof r !== 'object' || r.updatedAt) return r;
      n++;
      return Object.assign({}, r, {updatedAt: nowIso});
    });
  });
  return n;
}
/** 점수를 다시 계산할 날짜 = 지난번에 밀린 것(속성 scorePending) + 이번에 바뀐 것. 반환 {meals, inbody, workouts}(각각 {date} 목록, 날짜 중복 없음) */
function scorePendMerge_(now){
  let old = {}; try{ old = JSON.parse(propGet_('scorePending') || '{}') || {}; }catch(e){}
  const out = {};
  ['meals', 'inbody', 'workouts'].forEach(k => {
    const ds = (Array.isArray(old[k]) ? old[k] : []).concat((now[k] || []).map(r => String((r && r.date) || '').slice(0, 10))).filter(Boolean);
    out[k] = [...new Set(ds)].map(d => ({date: d}));
  });
  return out;
}
function scorePendSave_(todo){
  const o = {}; ['meals', 'inbody', 'workouts'].forEach(k => { const ds = ((todo && todo[k]) || []).map(r => r.date).sort().slice(-120); if(ds.length) o[k] = ds; });
  const v = JSON.stringify(o);
  if(v !== (propGet_('scorePending') || '{}')) propSet_('scorePending', v);
}
function applyIncoming_(ss, data, opts){
  if(!(opts && opts.fromApp)){ try{ stampIncomingUpdatedAt_(data, new Date().toISOString()); }catch(stErr){ Logger.log('수정 시각 채우기 실패(반영은 계속): ' + stErr); } }
  metaCacheLoad_(ss); // [2026-11-09c] Meta를 한 번만 읽어 이번 요청 내내 재사용
  // [2026-11-11b] 앱(doPost)이 보낸 본문은 컬렉션별로 "직전에 처리한 앱 본문"과 지문이 같으면 그 시트를 읽지도 쓰지도 않는다(앱은 최근 14일을 매번 보내므로).
  // 채팅 업로드(인박스)·?push 경로는 opts가 없어 예전처럼 항상 처리한다. 지문은 성공적으로 반영한 뒤에만 저장한다.
  const fromApp_ = !!(opts && opts.fromApp);
  const fpNow_ = {};
  const same_ = (key, arr) => {
    if(!fromApp_ || !Array.isArray(arr) || !arr.length) return false;
    fpNow_[key] = fingerprint_(JSON.stringify(arr));
    return propGet_('inFp:' + key) === fpNow_[key];
  };
  const run_ = (key, arr, fn) => {
    if(same_(key, arr)) return [];
    const r = fn();
    if(fpNow_[key]) propSet_('inFp:' + key, fpNow_[key]);
    return r;
  };
  if(fromApp_ && Array.isArray(data.workouts)) data.workouts = dropDeletedWorkouts_(ss, data.workouts); // 2027-01-01d
  const wSame_ = same_('workouts', data.workouts);
  // [2026-09-18 추가, 1-B] 운동 시트 반영 "전"에 PR 여부를 먼저 판정해야 자기 자신과
  // 비교하는 오류가 없음 — checkAndNotifyExercisePRs_ 함수 설명 참고.
  if(!wSame_ && data.workouts && data.workouts.length){
    checkAndNotifyExercisePRs_(ss, data.workouts);
  }
  const chInbody_ = run_('inbody', data.inbody, () => upsertSheet_(ss, SHEETS.inbody, normalizeIncomingInbody_(ss, data.inbody), null, IB_KEEP_COLS_, null, fromApp_)); // 2026-10-13: 제외 표시 보존·결정 시각 비교 / 2026-10-31: 인바디 유형 키가 없으면 시트 값 유지
  if(!fromApp_ && data.workouts && data.workouts.length){ try{ data.workouts = hcAdoptAuto_(ss, data.workouts); }catch(adErr){ Logger.log('워치 자동 등록 줄 합치기 실패(반영은 계속): ' + adErr); } } // 2026-12-27a: 캡처를 나중에 올려도 두 줄이 되지 않게
  if(!wSame_) applyWorkoutRenames_(ss, data.workouts); // 2026-10-18: renameFrom이 있는 운동은 같은 날짜의 이전 이름 행을 새 이름으로 먼저 바꿔 중복 행 방지
  const chWorkouts_ = run_('workouts', data.workouts, () => upsertSheet_(ss, SHEETS.workouts, data.workouts, 'name', null, null, fromApp_));
  const chMeals_ = run_('meals', data.meals, () => upsertSheet_(ss, SHEETS.meals, normalizeIncomingMeals_(ss, data.meals), null, ['items'], null, fromApp_)); // 2026-10-05-b: 메모의 크레아틴 인식 + 빠진 칸 유지 / 2026-10-18: items 키가 없으면 기존 items 유지
  run_('steps', data.steps, () => upsertSheet_(ss, SHEETS.steps, data.steps, null, null, null, fromApp_));
  run_('waist', data.waist, () => upsertSheet_(ss, SHEETS.waist, data.waist, null, null, null, fromApp_));
  // [2026-09-19 추가, 개선안 20선 3번] 부작용 기록 클라우드 동기화.
  run_('sideEffects', data.sideEffects, () => upsertSheet_(ss, SHEETS.sideEffects, data.sideEffects, 'symptom', null, null, fromApp_));
  // 앱이 이미 서버에 있는 분석을 다시 보내와도 같은 글이면 아무것도 하지 않는다(보관·덮어쓰기 생략). aiAnalysis는 저장만 하고 경고는 없다(2026-12-27c).
  const aiUnchanged_ = !!data.aiAnalysis && String(getMeta_(ss, 'aiAnalysis') || '') === String(data.aiAnalysis);
  if(data.aiAnalysis && !aiUnchanged_){
    // [2026-09-18 추가, 6-A] 덮어쓰기 직전 값을 ReportHistory에 자동 보관.
    archiveReportBeforeOverwrite_(ss, 'aiAnalysis', 'aiAnalysisDate', 'aiAnalysis');
    setMeta_(ss, 'aiAnalysis', data.aiAnalysis);
    setMeta_(ss, 'aiAnalysisDate', data.aiAnalysisDate || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  }
  if(data.comprehensiveReport){
    // [2026-09-18 추가, 6-A] 덮어쓰기 직전 값을 ReportHistory에 자동 보관.
    archiveReportBeforeOverwrite_(ss, 'comprehensiveReport', 'comprehensiveReportDate', 'comprehensiveReport');
    setMeta_(ss, 'comprehensiveReport', data.comprehensiveReport);
    setMeta_(ss, 'comprehensiveReportDate', data.comprehensiveReportDate || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  }
  // [2026-08-10 추가] 마운자로 투여 차수(MOUNJARO_DOSES) 자동화.
  // 기존엔 index.html에 하드코딩된 배열이라 매주 코드 수정+GitHub 재배포가 필요했고,
  // 실제로 8차 이후 갱신이 누락되는 사고가 있었음(2026-08-10 발견). 이제 Claude가
  // Drive 인박스에 {"mounjaroDoses":[{cycle,date,dose},...]} 를 올리면 aiAnalysis와
  // 동일한 방식으로 Meta 시트에 JSON 문자열로 저장되고, doGet() 응답에 포함되어
  // 클라이언트(cloudSync)가 그대로 반영함. 형식이 배열이 아니거나 비어있으면
  // 저장하지 않고 기존 값을 그대로 유지(잘못된 값으로 덮어써 추적관리 탭이 깨지는 것 방지).
  if(data.mounjaroDoses && Array.isArray(data.mounjaroDoses) && data.mounjaroDoses.length > 0){
    setMeta_(ss, 'mounjaroDoses', JSON.stringify(data.mounjaroDoses));
    setMeta_(ss, 'mounjaroDosesDate', Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  }
  // [2026-09-19 추가, 머니트레일 벤치마킹] 삭제 동기화(tombstone). 기존엔 로컬에서 기록을
  // 지워도 다음 pull 때 시트에 남은 옛 행이 그대로 다시 내려가 되살아나는 구조적 결함이 있었음
  // (mergeByDate_ 계열이 "그 날짜에 서버 데이터가 있으면 통째로 서버 값 채택"하는 방식이라,
  // 삭제는 반영할 길이 없었음 — 클라이언트 쪽 index.html 주석 참고). 클라이언트가 pull 시점에
  // 로컬·클라우드 deletedIds를 병합(키별로 더 최신 삭제시각 채택)해서 보낸다. 2027-01-01d: 앱이 받은 뒤에 서버가 새로 남긴 표시(이름 바꾸기)가
  // 사라지지 않도록 서버도 같은 규칙으로 합쳐 저장한다(mergeDeletedIds_).
  // 시트의 실제 행 자체는 지우지 않고(위험도가 높은 작업이라 이번 범위에서는 제외. 점수 계산은 2027-01-01a부터 readLive_로 거름), 클라이언트가
  // 이 목록을 기준으로 화면에서 걸러내는 방식 — 머니트레일도 동일한 방식으로 동작함.
  let deletedWorkoutDates_ = [], tomb_ = {meals: [], inbody: []};
  if(data.deletedIds){
    // [2026-11-07d] 저장하기 전에(이전 목록과 비교해야 하므로) 새로 삭제된 운동 행을 시트에서 지운다. 실패해도 동기화는 계속한다.
    // 2026-12-31-d: 실패했으면 삭제 목록을 저장하지 않는다 — 저장하면 '이미 처리한 삭제'로 보여 시트 줄이 영영 남고 점수에 세어졌다(앱이 다음 저장 때 다시 보냄).
    let delOk_ = true;
    try{ deletedWorkoutDates_ = applyWorkoutTombstones_(ss, data.deletedIds); }catch(delErr){ delOk_ = false; Logger.log('운동 삭제 반영 실패(동기화는 정상): ' + delErr); }
    if(delOk_){
      const merged_ = mergeDeletedIds_(hcDeletedWorkouts_(ss), data.deletedIds, data); // 2027-01-01d
      tomb_ = tombScoreDates_(ss, merged_); // 2027-01-01a: 저장 전에 이전 목록과 비교
      setMeta_(ss, 'deletedIds', JSON.stringify(merged_));
    }
  }
  // [2026-09-19 기록, 20선 20번 — 보류, 코드 변경 없음] 알려진 한계: 이 삭제(tombstone) 시각은
  // Meta에만 저장되고, 삭제를 실행한 기기(A) 쪽에는 "다른 기기(B)가 다음 동기화 때 실제로 이
  // 삭제를 받아갔는지" 확인할 방법이 없다. A에서 볼 수 있는 유일한 피드백은 push 직전 뜨는
  // 데이터 급감 경고뿐인데, 이건 "내가 의도한 삭제가 맞다"는 확인이지 "B에도 반영됐다"는 확인이
  // 아니다. 지금은 한 사용자가 여러 기기를 번갈아 쓰는 패턴이라 실사용 임팩트가 작다고 판단해
  // 일부러 손대지 않고 기록만 남긴다 — 다기기 동시 사용이 늘면(예: 각 기기가 서로 다른 시점에
  // pull하는 상황이 잦아지면) 재검토할 것. 만약 구현한다면: 각 기기가 pull 시점에 "이 tombstone
  // 목록까지 반영 완료"라는 확인(ack)을 별도 Meta 키(기기별)에 남기고, A가 다음 조회 때 B의
  // ack를 확인하는 방식이 유력해 보인다.
  // [2026-09-19 추가, 개선안 20선 1번] 설정탭 목표값(goals)이 그동안 로컬(기기)에만 저장되고
  // 클라우드로 전혀 전송되지 않아, 기기를 바꾸면 커스텀 목표가 사라지는 문제가 있었음. aiAnalysis와
  // 동일하게 Meta에 JSON 문자열로 그대로 저장만 하면 되고, "더 최신 쪽 채택" 판단은 클라이언트가
  // updatedAt 필드로 이미 처리하고 보내므로 서버는 신뢰해서 저장만 한다.
  if(data.goals){
    setMeta_(ss, 'goals', typeof data.goals === 'string' ? data.goals : JSON.stringify(data.goals));
  }
  // [2026-09-19 추가, 개선안 20선 3번] 즐겨찾기(favorites)는 날짜가 없는 짧은 목록이라 시트 대신
  // goals와 동일한 Meta JSON blob 패턴({items, updatedAt})으로 저장 — "더 최신 쪽 채택" 판단은
  // 클라이언트가 updatedAt으로 이미 처리하고 보내므로 서버는 신뢰해서 저장만 한다.
  if(data.favorites){
    setMeta_(ss, 'favorites', typeof data.favorites === 'string' ? data.favorites : JSON.stringify(data.favorites));
  }
  // [2026-10-04 추가] 하루 점수 재계산(식단/운동/인바디가 들어온 날짜와 그 영향 구간). 점수 저장 실패가
  // 데이터 반영을 막으면 안 되므로 예외는 삼키고 로그만 남긴다(다음 데이터 수신 때 다시 계산됨).
  let scoresSkipped_ = false;
  // 2026-12-31-d: 시간 초과·오류로 다시 계산하지 못한 날짜는 속성 scorePending에 남겨 다음 저장 때 같이 계산한다(예전엔 그 날짜가 다시 바뀔 때까지 옛 점수였음).
  const todo_ = scorePendMerge_({meals: (chMeals_ || []).concat(tomb_.meals), inbody: (chInbody_ || []).concat(tomb_.inbody), workouts: (chWorkouts_ || []).concat(deletedWorkoutDates_.map(d => ({date: d})), tomb_.inbody)}); // tomb_.inbody를 운동에도: 기초대사가 뒤 6일 점수에 이어지므로
  if(data.deletedIds && !propGet_('tombScoreInit')){ scorePendSave_(todo_); propSet_('tombScoreInit', '1'); }
  try{
    // [2026-11-09c] 앱은 최근 14일을 매번 보내므로, 예전엔 매 동기화마다 14일+6일치 점수를 전부 다시 계산했다. 이제 실제로 바뀐 기록의 날짜 + 오늘(주간 점수가 날짜 경과에 따라 변하므로)만 계산한다.
    const todayKey_ = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    // [2026-11-11] 바뀐 기록이 없고 오늘(이 점수 버전으로) 이미 계산했다면 다시 계산하지 않는다. 날짜가 바뀌었거나 점수 버전이 바뀌면 첫 저장 때 한 번 계산한다.
    const nothingChanged_ = !todo_.meals.length && !todo_.inbody.length && !todo_.workouts.length;
    const refreshKey_ = todayKey_ + '|' + DAILY_SCORE_VERSION_ + '|' + WEEKLY_SCORE_VERSION_;
    const alreadyToday_ = propGet_('scoresRefreshedDay') === refreshKey_;
    if(nothingChanged_ && alreadyToday_){ scoresSkipped_ = true; /* 건너뜀 */ }
    else if(overBudget_()){ scorePendSave_(todo_); Logger.log('점수 재계산 보류: 저장에 ' + (Date.now() - REQ_T0_) + 'ms 걸려 시간 예산 초과(다음 저장 때 다시 계산됨)'); }
    else {
      refreshDailyScoresForPayload_(ss, {
        meals: todo_.meals.concat([{date: todayKey_}]),
        inbody: todo_.inbody,
        workouts: todo_.workouts
      });
      scorePendSave_(null);
      propSet_('scoresRefreshedDay', refreshKey_); // 계산이 예외 없이 끝났을 때만 표시
    }
  } catch(scoreErr){
    scorePendSave_(todo_);
    Logger.log('하루 점수 재계산 실패(데이터 반영은 정상): ' + scoreErr);
  }
  propsFlush_(); // [2026-11-11b] 모아 둔 속성(prSeen·scoresRefreshedDay·앱 본문 지문)을 한 번에 저장
  return {scoresSkipped: scoresSkipped_};
}
/**
 * [2026-09-16 추가] 인박스 폴더 접근/처리 관련 인프라성 오류(Drive 서비스 일시 장애 등)의
 * 텔레그램 알림을 상태 기반으로 다듬는 헬퍼.
 * 실사고(2026-09-16): 1분 간격 트리거(checkInboxTrigger)가 도는 동안 "Service error: Drive"가
 * 약 27분에 걸쳐 간헐적으로 발생했는데, 실패할 때마다 매번 알림을 보내던 기존 로직 때문에
 * 같은 장애 에피소드 하나에 대해 텔레그램 알림이 11건 넘게 연달아 쌓임 — 실제 문제(장애
 * 자체)보다 "알림 폭주"가 더 눈에 띄는 증상이 됨.
 * Script Properties에 마지막 상태(ok/error)와 마지막 알림 시각을 기록해서,
 * - 정상 → 실패로 "전환"되는 첫 순간에만 즉시 알림
 * - 같은 장애가 계속되면 15분에 한 번만 재알림(폭주 방지, 그래도 장기 장애는 계속 인지 가능)
 * - 실패 → 정상으로 "회복"되는 순간 별도로 "정상화" 알림 1건 발송(언제 풀렸는지 알 수 있도록)
 * 이 상태는 processInbox_를 호출하는 모든 경로(1분 트리거·앱 열림·수동 동기화)가 공유함.
 */
const INBOX_ALERT_COOLDOWN_MS_ = 15 * 60 * 1000; // 15분








function reportInboxHealth_(ok, errMsg){
  const props = PropertiesService.getScriptProperties();
  const prevStatus = props.getProperty('inboxHealthStatus') || 'ok';
  const now = Date.now();








  if(ok){
    if(prevStatus === 'error'){
      sendTelegramMessage_('✅ <b>인박스 폴더 정상화</b>\n일시적 장애가 해소되어 다시 정상 처리되고 있어요.');
    }
    if(prevStatus !== 'ok') props.setProperty('inboxHealthStatus', 'ok'); // 2026-12-04c: 이미 ok면 매분 다시 쓰지 않음
    return;
  }








  const lastAlertAt = Number(props.getProperty('inboxLastAlertAt') || 0);
  const isNewEpisode = prevStatus !== 'error';
  const cooldownPassed = (now - lastAlertAt) >= INBOX_ALERT_COOLDOWN_MS_;
  if(isNewEpisode || cooldownPassed){
    sendTelegramMessage_(
      `⚠️ <b>인박스 폴더 접근/처리 오류</b>\n오류: ${escapeHtml_(errMsg)}\n` +
      `(대부분 Google Drive 쪽 일시적 응답 지연이며 자동으로 재시도돼요. 같은 장애가 지속되는 ` +
      `동안은 15분에 한 번만 알려드리고, 복구되면 별도로 알려드려요.)`
    );
    props.setProperty('inboxLastAlertAt', String(now));
  }
  props.setProperty('inboxHealthStatus', 'error');
}
/**
 * Google Drive 수신함 처리
 * Claude가 "body-recomp-inbox" 폴더에 올려둔 JSON 파일을 찾아 시트에 반영하고,
 * 처리된 파일은 같은 폴더의 "processed" 하위 폴더로 옮겨 중복 반영을 막습니다.
 * doGet이 호출될 때마다(=앱이 열리거나 동기화될 때마다) + checkInboxTrigger 시간기반
 * 트리거(1분마다)로도 자동 실행됩니다.
 * [2026-08-04 추가] 파일 하나가 정상 처리될 때마다 notifyImmediate_로 텔레그램 즉시알림 발송.
 * [2026-08-06 추가(6번)] 파일 파싱/처리 실패 시 조용히 넘어가지 않고 텔레그램으로 실패 알림
 * 발송(파일명 + 오류 내용). 실패한 파일은 여전히 processed로 옮기지 않아 다음 실행 때 재시도됨.
 * [2026-09-16 추가] LockService로 동시 실행 방지 + reportInboxHealth_로 알림 폭주 방지.
 * 원인: doGet(앱 열림/수동 동기화)과 1분 간격 트리거가 동시에 이 함수를 호출할 수 있는데,
 * 락 없이 겹쳐 실행되면 같은 Drive 폴더에 동시 접근이 몰려 "Service error: Drive"가 발생하기
 * 쉬워짐(실제 관찰된 패턴: 짧은 간격으로 반복 실패). 락을 선점 못하면(=다른 실행이 이미 처리
 * 중) 조용히 건너뜀 — 최대 1분 후 다음 트리거나 다음 doGet 호출 때 다시 시도되므로 데이터
 * 유실은 없음(Drive 인박스 파일은 처리 전까지 그대로 남아있음).
 */
/* =========================================================
   [2026-12-05c] 인박스 처리 실패 알림 정리(정희님 "E·C 진행" 중 C).
   ① 예전엔 처리에 실패한 파일이 인박스에 남아 1분마다 다시 실패하며 같은 텔레그램이 매분 왔음
      → 파일마다 처음 실패했을 때 1번만(파일 이름 + 쉬운 이유). 그 파일이 처리되거나 사라지면 기록을 지움.
   ② 실패는 아니지만 10분 넘게 인박스에 남은 파일(락·시간 예산으로 계속 밀림 등)도 1번 알림.
   ③ 반영 전에 필수 칸을 확인(날짜 형식, 운동 이름, 부작용 증상, 인바디 체중) — 틀리면 시트에 반쯤 들어가기 전에 멈추고 이유를 알림.
   상태: 스크립트 속성 INBOX_FILE_ALERTS = {파일ID: {n:이름, f:처음 실패 시각, s:10분 알림 보냄}} (바뀔 때만 씀)
========================================================= */
const INBOX_STUCK_MS_ = 10 * 60 * 1000;
const INBOX_KNOWN_KEYS_ = ['inbody','workouts','meals','steps','waist','sideEffects','aiAnalysis','aiAnalysisDate','comprehensiveReport','comprehensiveReportDate','mounjaroDoses','deletedIds','goals','favorites'];
/** 채팅 업로드 JSON 필수 칸 확인. 문제가 있으면 쉬운 말 목록, 없으면 []. (앱이 보낸 doPost에는 쓰지 않음) */
function validateInboxData_(data){
  const probs = [];
  if(!data || typeof data !== 'object' || Array.isArray(data)) return ['파일 내용이 { … } 묶음이 아니에요'];
  if(!INBOX_KNOWN_KEYS_.some(k => data[k] != null && data[k] !== '')) return ['알아볼 수 있는 항목(inbody·meals·workouts·steps 등)이 하나도 없어요'];
  // 2026-12-31-d: 뒤에 시각이 붙거나(시트에서 같은 날을 못 찾아 새 줄이 생김) 달력에 없는 날짜도 막는다
  const isoDay = v => { const d = String(v || ''), t = new Date(d + 'T00:00:00Z'); return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; };
  const need = {inbody:['weight'], workouts:['name'], sideEffects:['symptom']};
  ['inbody','workouts','meals','steps','waist','sideEffects'].forEach(k => {
    if(data[k] == null) return;
    if(!Array.isArray(data[k])){ probs.push(`${k}가 목록([ … ])이 아니에요`); return; }
    data[k].forEach((r, i) => {
      const at = `${k} ${i + 1}번째`;
      if(!r || typeof r !== 'object'){ probs.push(`${at}: 내용이 비었어요`); return; }
      if(!isoDay(r.date)) probs.push(`${at}: 날짜가 YYYY-MM-DD 형식의 실제 날짜가 아니에요(${r.date == null ? '없음' : String(r.date).slice(0, 20)})`);
      (need[k] || []).forEach(c => {
        if(c === 'weight'){ if(r.weight == null || r.weight === '' || isNaN(Number(r.weight))) probs.push(`${at}: 체중(weight)이 없거나 숫자가 아니에요`); }
        else if(r[c] == null || String(r[c]).trim() === '') probs.push(`${at}: ${c} 칸이 비었어요`);
      });
    });
  });
  return probs.slice(0, 8);
}
/** 오류를 정희님이 읽을 수 있는 한 줄로. */
function inboxErrText_(e){
  const m = String((e && e.message) || e || '');
  if(/JSON|Unexpected token|Unexpected end/i.test(m)) return '파일 글이 JSON 형식이 아니에요(괄호·따옴표가 빠졌을 수 있어요)';
  return m.slice(0, 300);
}
function inboxAlertsGet_(){ try{ return JSON.parse(PropertiesService.getScriptProperties().getProperty('INBOX_FILE_ALERTS') || '{}') || {}; }catch(e){ return {}; } }
/** 인박스가 비었을 때: 남은 파일별 알림 기록이 있으면 지움(없으면 쓰지 않음). */
function inboxAlertsClearIfAny_(){ try{ const sp = PropertiesService.getScriptProperties(), v = sp.getProperty('INBOX_FILE_ALERTS'); if(v && v !== '{}') sp.deleteProperty('INBOX_FILE_ALERTS'); }catch(e){} }
function inboxAlertsSet_(m){ try{ PropertiesService.getScriptProperties().setProperty('INBOX_FILE_ALERTS', JSON.stringify(m)); }catch(e){ Logger.log('INBOX_FILE_ALERTS 저장 실패: ' + e); } }
// (POST/웹훅 도구 없이도, Drive 업로드 → 앱이 열릴 때 이 폴더를 스캔하는 방식으로 자동 반영합니다)
const INBOX_FOLDER_ID = '1Fwoah7SJyO0LWEJ6qw6dIaqsJjchovfU';








function processInbox_(ss, opts){
  const fromGet_ = !!(opts && opts.fromGet); // [2026-11-10] 앱 전체 조회에서 호출됐는지(시간 예산 적용)
  const lock = LockService.getScriptLock();
  if(!lock.tryLock(3000)){
    Logger.log('processInbox_: 다른 실행이 이미 처리 중이라 이번 호출은 건너뜀(락 선점 실패)');
    return;
  }
  try{
    let folder;
    // [2026-08-14 추가, 2026-09-16 백오프 강화] Drive 서비스가 일시적으로 응답하지 않는
    // 경우(Service error: Drive)를 곧장 실패 처리하지 않고, 대기 후 최대 3회까지 재시도한다.
    // 짧은 간격의 자동동기화 특성상 일시적 오류에 부딪힐 기회가 많으므로, 진짜 장애와 일시적
    // hiccup을 구분하기 위함. 기존 1초→2초 백오프가 27분간 지속된 실사고 장애를 넘기기엔
    // 너무 짧았던 것으로 보여 2초→4초로 늘림(그래도 트리거 6분 실행제한 안에서 여유 있음).
    const maxRetries = fromGet_ ? 1 : 3; // [2026-11-10] 앱 요청 중에는 대기 재시도 안 함(1분 트리거가 재시도)
    let lastErr;
    for(let attempt = 1; attempt <= maxRetries; attempt++){
      try{
        folder = DriveApp.getFolderById(INBOX_FOLDER_ID);
        lastErr = null;
        break;
      } catch(e){
        lastErr = e;
        if(attempt < maxRetries){
          Utilities.sleep(2000 * attempt); // 2초 → 4초 백오프
        }
      }
    }
    if(lastErr){
      // 3회 재시도 후에도 실패한 경우만 진짜 장애로 보고 알림(상태 기반 폭주 방지 포함)
      reportInboxHealth_(false, String(lastErr));
      return;
    }








    try{
      const files0_ = folder.getFiles(); // [2026-11-11b] 처리할 파일이 없으면 processed 폴더 조회를 생략(대부분의 동기화)
      if(!files0_.hasNext()){ inboxAlertsClearIfAny_(); reportInboxHealth_(true); return; }
      const pfIter = folder.getFoldersByName('processed');
      const processedFolder = pfIter.hasNext() ? pfIter.next() : folder.createFolder('processed');








      const files = files0_;
      const fileList = [];
      while(files.hasNext()){ fileList.push(files.next()); }
      fileList.sort((a,b) => a.getDateCreated().getTime() - b.getDateCreated().getTime());
      const alerts_ = inboxAlertsGet_(), alerts0_ = JSON.stringify(alerts_); // [2026-12-05c] 파일별 알림 기록
      const left_ = {}; // 처리 후에도 인박스에 남은 파일 id
      fileList.forEach(f => {
        const id_ = f.getId();
        if(fromGet_ && Date.now() - REQ_T0_ > 9000){ left_[id_] = f; return; } // [2026-11-10] 시간이 오래 걸렸으면 남은 파일은 1분 트리거가 처리(파일은 인박스에 그대로 남음)
        try{
          // 2026-12-31-d: 순서 = 반영 → 옮기기 → 알림. 예전엔 옮기기·알림이 실패하면 1분마다 같은 파일을 다시 반영하고 같은 알림을 보냈다.
          //  반영은 됐는데 옮기지 못한 파일은 a(반영한 파일의 수정 시각)를 남겨, 다음 실행은 옮기기만 다시 한다.
          const at_ = f.getLastUpdated().getTime();
          let data = null;
          if(!(alerts_[id_] && alerts_[id_].a === at_)){
            data = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
            const probs_ = validateInboxData_(data); // [2026-12-05c] 필수 칸 확인 — 틀리면 시트에 반쯤 들어가기 전에 멈춤
            if(probs_.length) throw new Error('필수 칸 확인 실패 — ' + probs_.join(' / '));
            applyIncoming_(ss, data);
          }
          let moved_ = true;
          try{ f.moveTo(processedFolder); }catch(mvErr){ moved_ = false; Logger.log('인박스 파일 옮기기 실패(다음 실행에서 다시): ' + mvErr); }
          if(!moved_){
            left_[id_] = f;
            (alerts_[id_] || (alerts_[id_] = {n: f.getName()})).a = at_;
            inboxAlertsSet_(alerts_); // 바로 저장(이번 실행이 도중에 끊겨도 다시 반영하지 않게)
          }
          if(data){ try{ notifyImmediate_(ss, data); }catch(ntErr){ Logger.log('반영 알림 실패(반영은 됨): ' + ntErr); } }
          if(moved_ && alerts_[id_]){
            if(alerts_[id_].f) sendTelegramMessage_(`✅ <b>인박스 파일 처리됨</b>\n파일: ${escapeHtml_(f.getName())}\n(앞서 실패로 알려 드린 파일이 이번에 정상 반영됐어요)`);
            delete alerts_[id_];
          }
        } catch(fileErr){
          left_[id_] = f;
          const a_ = alerts_[id_] || (alerts_[id_] = {n: f.getName()});
          if(!a_.f){ // [2026-12-05c] 파일마다 처음 실패 때 1번만(예전엔 1분마다 같은 알림)
            a_.f = Date.now();
            sendTelegramMessage_(
              `⚠️ <b>데이터 처리 실패</b> (이 파일은 1번만 알려요)\n` +
              `파일: ${escapeHtml_(f.getName())}\n` +
              `이유: ${escapeHtml_(inboxErrText_(fileErr))}\n` +
              `파일은 인박스에 남아 1분마다 다시 시도해요. Claude 채팅에 이 메시지를 보여 주시면 고친 파일로 다시 올려요.`
            );
          }
        }
      });
      // [2026-12-05c] 10분 넘게 남은 파일(실패 알림을 이미 보낸 파일 제외) 1번 알림 + 인박스에서 사라진 파일 기록 지우기
      Object.keys(left_).forEach(id_ => {
        const f = left_[id_], a_ = alerts_[id_] || {n: f.getName()};
        if(!a_.f && !a_.s && Date.now() - f.getDateCreated().getTime() > INBOX_STUCK_MS_){
          a_.s = Date.now(); alerts_[id_] = a_;
          sendTelegramMessage_(`⏳ <b>인박스 파일이 10분 넘게 처리되지 않았어요</b>\n파일: ${escapeHtml_(f.getName())}\n(${a_.a ? '내용은 반영됐고 파일만 옮기지 못하는 중' : '실패는 아니고 계속 뒤로 밀리는 중'} — 1번만 알려요. 오래 그대로면 Claude 채팅에 알려 주세요)`);
        }
      });
      Object.keys(alerts_).forEach(id_ => { if(!left_[id_]) delete alerts_[id_]; }); // 처리됐거나 인박스에서 지운 파일
      if(JSON.stringify(alerts_) !== alerts0_) inboxAlertsSet_(alerts_);
      reportInboxHealth_(true); // 폴더 접근+스캔이 정상 완료됨 — 직전까지 장애였다면 정상화 알림
    } catch(e){
      reportInboxHealth_(false, String(e));
    }
  } finally {
    lock.releaseLock();
  }
}
/**
 * [2026-09-18 추가] 시간 기반 트리거 자동 등록(self-installing).
 * 기존엔 checkInboxTrigger/sendEveningDigest/checkDailyReminders 전부 "Apps Script 편집기 >
 * 트리거 추가"를 사람이 매번 한 번씩 손으로 눌러줘야 등록됐음(정희님 요청: "트리거 등록 방법은
 * 머니트레일 프로젝트 참고해서 동일하게 앱에서 실행되게 수정해줘"). 실제로 머니트레일 등 기존
 * 프로젝트를 확인해본 결과 동일한 자동등록 사례는 없었지만(Apps Script 표준 패턴으로 새로 구현),
 * 요청 취지(수동 편집기 조작 없이 앱에서 자동으로 처리)에 맞춰 앱이 열릴 때(doGet 호출 시)마다
 * 이 함수가 "이미 등록된 트리거인지" getProjectTriggers()의 핸들러 함수명 기준으로 확인하고,
 * 없는 것만 새로 등록한다 — 배포 후 앱을 한 번 열기만 하면(또는 "지금 동기화"를 누르면) 편집기를
 * 열 필요 없이 전부 자동으로 셋업됨. 이미 등록된 트리거는 건드리지 않으므로 매번 호출해도
 * 중복 생성되지 않는다(멱등). Apps Script 트리거 총량 제한(스크립트당 20개)에 여유 있게 못 미침.
 */
function ensureTriggersInstalled_(){
  try{ if(CacheService.getScriptCache().get('trgChecked_')) return; }catch(cErr){} // [2026-11-10] 6시간에 한 번만 점검(ScriptApp.getProjectTriggers가 느릴 수 있음)
  try{
    const existing = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
    if(existing.indexOf('checkInboxTrigger') === -1){
      ScriptApp.newTrigger('checkInboxTrigger').timeBased().everyMinutes(1).create();
    }
    if(existing.indexOf('sendEveningDigest') === -1){
      ScriptApp.newTrigger('sendEveningDigest').timeBased().everyDays(1).atHour(21).create();
    }
    if(existing.indexOf('checkDailyReminders') === -1){
      ScriptApp.newTrigger('checkDailyReminders').timeBased().everyDays(1).atHour(9).create();
    }
    try{ CacheService.getScriptCache().put('trgChecked_', '1', 21600); }catch(cErr2){}
  } catch(e){
    // 트리거 생성 권한이 아직 승인되지 않은 경우 등 — 데이터 동기화(본 기능)를 막으면 안 되므로
    // 조용히 로그만 남기고 넘어감. 다음 번 doGet 호출(=다음 번 앱 오픈/동기화) 때 다시 시도됨.
    Logger.log('ensureTriggersInstalled_ 실패(다음 호출 때 재시도됨): ' + e);
  }
}








/**
 * [2026-09-19 추가, 09-19 재수정] 권한 승인 전용 수동 실행 함수.
 * 배경: ensureTriggersInstalled_는 이름 끝에 밑줄(_)이 있어 편집기 드롭다운에 안 나타나고, 게다가
 * 함수 내부에 자체 try/catch가 있어서(데이터 동기화를 막지 않으려는 의도) 권한 부족 예외를 조용히
 * 삼켜 Logger.log로만 남김. 정희님이 실제로 authorizeTriggerPermissions()가 ensureTriggersInstalled_()를
 * 호출하도록 만든 첫 버전을 편집기에서 실행했을 때, 실행 로그에 "정보" 레벨로만 예외가 찍히고
 * 권한 승인 팝업은 전혀 안 떴음(2026-09-19 정희님 실행 로그 스크린샷으로 실제 확인) — Apps Script
 * 편집기의 권한 승인 팝업은 예외가 아무 데서도 잡히지 않고 최상위까지 그대로 전파돼야 뜨는데,
 * 안쪽 try/catch가 그 신호를 가로채 일반 로그로 바꿔버린 게 원인. 그래서 이 함수는 절대 try/catch로
 * 감싸지 않고 ScriptApp API를 직접, 예외가 그대로 터지도록 호출한다 — 편집기에서 이 함수를 실행해
 * 권한 승인 팝업(계정 선택 → 고급 → 허용)을 완료하면, 이후 앱의 "등록"/"전체 상태 점검" 버튼도
 * 정상 동작한다(웹 앱은 같은 Google 계정의 승인 상태를 그대로 이어받으므로 재배포는 불필요).
 */
function authorizeTriggerPermissions(){
  var count = ScriptApp.getProjectTriggers().length; // 절대 try/catch로 감싸지 말 것 — 위 주석 참고
  Logger.log('현재 등록된 트리거 개수: ' + count + ' — 여기까지 오류 없이 도달했다면 권한 승인이 정상 완료된 것입니다.');
}








/**
 * [2026-09-18 추가] 앱 화면의 "트리거 상태 확인/등록" 버튼에서 호출하는 액션 2종.
 * 배경: doGet()에서 자동으로 ensureTriggersInstalled_()가 조용히 돌기는 하지만, 등록이 실제로
 * 됐는지 확인할 방법이 앱 화면에 전혀 없었음(성공해도 실패해도 아무 표시가 없었음) — 정희님이
 * 다른 프로젝트(자산관리 앱)에서 쓰던 "버튼 누르면 그 자리에서 등록되고 결과가 보이는" 패턴을
 * 그대로 적용. installTrigger는 특정 트리거 하나만 등록(이미 있으면 알려주기만 하고 건드리지
 * 않음), triggerStatus는 현재 등록 여부를 그대로 보여줌. 둘 다 doGet의 나머지 로직(인박스 처리,
 * 시트 전체 반환)보다 먼저 처리해서 즉시 응답하도록 함 — 버튼 클릭 시 불필요하게 무거운 응답을
 * 기다리지 않게.
 */
const INSTALLABLE_TRIGGERS_ = {
  checkInboxTrigger: () => ScriptApp.newTrigger('checkInboxTrigger').timeBased().everyMinutes(1).create(),
  sendEveningDigest: () => ScriptApp.newTrigger('sendEveningDigest').timeBased().everyDays(1).atHour(21).create(),
  checkDailyReminders: () => ScriptApp.newTrigger('checkDailyReminders').timeBased().everyDays(1).atHour(9).create(),
};
function handleInstallTrigger_(name){
  if(!INSTALLABLE_TRIGGERS_[name]){
    return ContentService.createTextOutput(JSON.stringify({ok:false, error:'알 수 없는 트리거명: ' + name})).setMimeType(ContentService.MimeType.JSON);
  }
  try{
    const already = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === name);
    if(!already) INSTALLABLE_TRIGGERS_[name]();
    return ContentService.createTextOutput(JSON.stringify({ok:true, alreadyInstalled: already})).setMimeType(ContentService.MimeType.JSON);
  } catch(e){
    return ContentService.createTextOutput(JSON.stringify({ok:false, error:String(e)})).setMimeType(ContentService.MimeType.JSON);
  }
}
function handleTriggerStatus_(){
  // [2026-09-18 수정] 기존엔 ScriptApp.getProjectTriggers()가 try/catch 없이 호출돼,
  // 예외 발생 시(예: 트리거 관리 권한이 아직 승인 전인 경우) doGet 밖으로 그대로 예외가
  // 전파되어 Apps Script가 CORS 헤더 없는 자체 오류 페이지를 반환 → 브라우저에서 "Failed to
  // fetch"로 표시되는 문제가 있었음(2026-09-18 정희님 실사용 중 실제 발생·발견). 같은 파일의
  // handleInstallTrigger_와 동일하게 try/catch로 감싸 항상 CORS 안전한 JSON을 반환하도록 수정.
  try{
    const handlers = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
    const triggers = {};
    Object.keys(INSTALLABLE_TRIGGERS_).forEach(name => { triggers[name] = handlers.indexOf(name) !== -1; });
    let inboxRun = null; try{ inboxRun = inboxRunStatInfo_(); }catch(irErr){} // 2026-12-04c
    return ContentService.createTextOutput(JSON.stringify({ok:true, triggers, inboxRun})).setMimeType(ContentService.MimeType.JSON);
  } catch(e){
    return ContentService.createTextOutput(JSON.stringify({ok:false, error:String(e)})).setMimeType(ContentService.MimeType.JSON);
  }
}








/**
 * [2026-10-16 추가] 내 앱 허브용 읽기 전용 요약. 호출: <웹앱 URL>?summary=1
 * 반환: {ok, asOf, inbody:{date,weight,muscle,fat,fatPct}, inbodyPrev:{같은 형식}|null, ma7:{weight,muscle,fat,fatPct}, ma7Count:{...},
 *        fatPctMA7(제외 확정분 건너뛴 유효 7건 평균), mealToday:{recorded,calories,protein,carbs,estimated}, scoreToday}
 * [2026-10-20] inbody에 muscle·fat, inbodyPrev, ma7, ma7Count 추가(마이라이프 오늘 화면의 어제/7회 평균 대비 표시용).
 * 쓰기·인박스 처리·트리거 설치는 하지 않는다(허브가 자주 불러도 시트가 바뀌지 않게).
 */
function hubNum_(v){
  if(v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}
function hubIb_(r){
  return r ? {date: r.date, weight: hubNum_(r.weight), muscle: hubNum_(r.muscle), fat: hubNum_(r.fat), fatPct: hubNum_(r.fatPct)} : null;
}
function handleHubSummary_(ss){
  const tz = Session.getScriptTimeZone();
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const ib = validInbody_(readLive_(ss, 'inbody')).filter(r => r.weight != null)
    .sort((a,b) => String(a.date).localeCompare(String(b.date)));
  const last = ib.length ? ib[ib.length-1] : null;
  const withFat = ib.filter(r => r.fatPct != null).slice(-7);
  const ma7 = withFat.length ? Math.round(withFat.reduce((s,r) => s + Number(r.fatPct), 0) / withFat.length * 100) / 100 : null;
  // [2026-10-20] 직전 유효 측정 + 필드별 최근 유효 7건 평균(최신 포함, 값이 있는 기록만 — computeInbodyMA7Compare_의 avgValid_와 같은 방식)
  const prevRec = ib.length > 1 ? ib[ib.length-2] : null;
  const ma7Obj = {}, ma7Count = {};
  ['weight','muscle','fat','fatPct'].forEach(k => {
    const vals = ib.map(r => hubNum_(r[k])).filter(x => x !== null).slice(-7);
    ma7Count[k] = vals.length;
    ma7Obj[k] = vals.length ? Math.round(vals.reduce((s,x) => s + x, 0) / vals.length * 100) / 100 : null;
  });
  const meals = readLive_(ss, 'meals').filter(m => m.date === today && Number(m.calories) > 0);
  const sum = k => meals.reduce((s,m) => s + (Number(m[k]) || 0), 0);
  const sc = readSheet_(ss, SHEETS.dailyScore).filter(r => r.date === today)[0] || null;
  const out = {
    ok: true,
    asOf: Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm:ssXXX"),
    inbody: hubIb_(last),
    inbodyPrev: hubIb_(prevRec),
    ma7: ma7Obj,
    ma7Count: ma7Count,
    fatPctMA7: ma7,
    fatPctMA7Count: withFat.length,
    mealToday: {recorded: meals.length > 0, calories: meals.length ? sum('calories') : null, protein: meals.length ? sum('protein') : null, carbs: meals.length ? sum('carbs') : null,
      estimated: meals.some(m => m.estimated === true || m.estimated === 'TRUE' || /추정/.test(String(m.note || '')))},
    scoreToday: sc && sc.score !== null && sc.score !== '' ? Number(sc.score) : null,
  };
  // [2026-12-05a] 앱3종 2차점검 E-5: 앱이 마지막으로 시트에 저장한 시각 · 서버 하루 백업 날짜(마이라이프 오늘 화면 '세 앱 백업' 줄)
  try{
    const pp = PropertiesService.getScriptProperties(), ms = Number(pp.getProperty('APP_POST_MS')) || 0;
    out.app = {savedAt: ms ? new Date(ms).toISOString() : '', backupDate: pp.getProperty('BODY_BACKUP_DATE') || ''};
  }catch(apErr){ /* 요약은 그대로 */ }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}


/**
 * [2026-11-22 추가] 채팅 분석용 숫자 요약 — ?brief=1&date=YYYY-MM-DD
 * 반환: {ok, inbody:[{date,weight,muscle,fat,fatPct,bmr,bodyType,exclude}](최근 45일),
 *        meals:[{date,calories,protein,carbs,specialDayType,errorPct,estimated}](최근 14일, note·items 제외),
 *        workouts:[{date,name,part,calories,durationMin,distanceKm,avgHR,treadmillSteps,ptSession}](최근 14일, note·exercises 제외),
 *        weeklyScore:[WeeklyScore 시트 행 전체](최근 4주), meta:{codeVersion,generatedAt,bytes}}
 * date 파라미터를 기준으로 "최근 N일"을 계산(없으면 서버 오늘 날짜). 날짜는 시트 행 순서와 무관하게 오름차순으로 정렬해서 반환.
 * 쓰기·인박스 처리·점수 재계산은 하지 않는다(summary=1과 동일하게 가볍게 응답).
 */
const BRIEF_INBODY_DAYS_ = 45;
const BRIEF_RECENT_DAYS_ = 14;
const BRIEF_WEEKLY_DAYS_ = 28; // 4주
const BRIEF_INBODY_FIELDS_ = ['date','weight','muscle','fat','fatPct','bmr','bodyType','exclude'];
const BRIEF_MEALS_FIELDS_ = ['date','calories','protein','carbs','specialDayType','errorPct','estimated'];
const BRIEF_WORKOUTS_FIELDS_ = ['date','name','part','calories','durationMin','distanceKm','avgHR','treadmillSteps','ptSession'];
function briefAddDays_(dateStr, delta, tz){
  const p = dateStr.split('-').map(Number);
  const d = new Date(p[0], p[1] - 1, p[2]);
  d.setDate(d.getDate() + delta);
  return Utilities.formatDate(d, tz, 'yyyy-MM-dd');
}
function briefPick_(r, fields){
  const o = {};
  fields.forEach(f => { o[f] = (r[f] === undefined) ? null : r[f]; });
  return o;
}
// fromDate~toDate(둘 다 포함) 구간만 남기고 날짜 오름차순 정렬 후 필요한 필드만 추림 — 시트 행 순서가 뒤바뀐 날이 있어도 날짜값 기준으로 정렬·필터하므로 안전.
function briefWindow_(rows, fromDate, toDate, fields){
  return rows
    .filter(r => r.date && String(r.date) >= fromDate && String(r.date) <= toDate)
    .sort((a,b) => String(a.date).localeCompare(String(b.date)))
    .map(r => briefPick_(r, fields));
}
function handleBrief_(ss, e){
  const tz = Session.getScriptTimeZone();
  const dateParam = (e.parameter && e.parameter.date) || '';
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const inbodyFrom = briefAddDays_(asOf, -(BRIEF_INBODY_DAYS_ - 1), tz);
  const recentFrom = briefAddDays_(asOf, -(BRIEF_RECENT_DAYS_ - 1), tz);
  const weeklyFrom = briefAddDays_(asOf, -(BRIEF_WEEKLY_DAYS_ - 1), tz);

  const inbody = briefWindow_(readSheet_(ss, SHEETS.inbody), inbodyFrom, asOf, BRIEF_INBODY_FIELDS_);
  const meals = briefWindow_(readSheetSince_(ss, SHEETS.meals, recentFrom), recentFrom, asOf, BRIEF_MEALS_FIELDS_);
  const workouts = briefWindow_(readSheetSince_(ss, SHEETS.workouts, recentFrom), recentFrom, asOf, BRIEF_WORKOUTS_FIELDS_);
  const weeklyScore = readSheet_(ss, SHEETS.weeklyScore)
    .filter(r => r.date && String(r.date) >= weeklyFrom && String(r.date) <= asOf)
    .sort((a,b) => String(a.date).localeCompare(String(b.date)));

  const out = {
    ok: true,
    inbody: inbody,
    meals: meals,
    workouts: workouts,
    weeklyScore: weeklyScore,
    meta: { codeVersion: CODE_VERSION_, generatedAt: Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm:ssXXX") },
  };
  // meta.bytes는 이 필드 자신을 채우기 전 기준으로 잰 크기(실제 응답보다 10여 바이트 작게 나올 수 있음) — 절감량 비교용이라 그 오차는 무시해도 됨.
  out.meta.bytes = Utilities.newBlob(JSON.stringify(out)).getBytes().length;
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * [2026-12-04b 추가, 앱3종 2차점검 4번 B-3] 서버 이전 버전 보관 — 하루 1번 시트 전체를 JSON으로 Drive에 남긴다.
 * 배경: 마이라이프·머니트레일은 서버가 저장 직전 상태를 보관하지만, 바디는 시트를 행 단위로 고쳐 쓰기만 해서
 *   잘못된 동기화·실수로 값이 바뀌면 되돌릴 서버 쪽 기록이 없었다(이 기기 백업 10개뿐).
 * 방식: checkInboxTrigger(1분마다)가 부를 때 "오늘(서울) 아직 안 했고 새벽 3시가 지났으면" 1번 실행.
 *   스프레드시트와 같은 폴더 아래 '바디리컴포지션 서버 백업' 폴더(id는 스크립트 속성 BODY_BACKUP_FOLDER_ID)에
 *   body-backup-YYYY-MM-DD.json(시트 이름 → 값 2차원 배열, 날짜 칸은 서울 시각 문자열) 1개, 30일 지난 파일은 휴지통.
 *   점수 시트(DailyScore·WeeklyScore, 다시 계산 가능)·ReportHistory(그 자체가 보관함)는 뺀다.
 *   되돌리기는 자동으로 하지 않는다 — 필요할 때 Claude가 이 파일을 읽어 시트와 비교해 고친다(CLAUDE.md 참고).
 * 실패해도 동기화·인박스 처리에는 영향 없음(호출부 try/catch).
 */
const BACKUP_FOLDER_NAME_ = '바디리컴포지션 서버 백업';
const BACKUP_KEEP_DAYS_ = 30;
const BACKUP_RETRY_MS_ = 30 * 60 * 1000;
const BACKUP_SKIP_SHEETS_ = ['DailyScore', 'WeeklyScore', 'ReportHistory', 'HC_Compare', 'HC_StepMin']; // HC_Compare는 하루 1번 다시 만드는 비교표(2026-12-08a)
const BACKUP_FILE_RE_ = /^body-backup-(\d{4}-\d{2}-\d{2})\.json$/;
function backupFolder_(){
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('BODY_BACKUP_FOLDER_ID');
  if(id){ try{ const f = DriveApp.getFolderById(id); if(!f.isTrashed()) return f; }catch(e){} }
  let parent = null;
  try{ const it = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getParents(); if(it.hasNext()) parent = it.next(); }catch(e){}
  const folder = parent ? parent.createFolder(BACKUP_FOLDER_NAME_) : DriveApp.createFolder(BACKUP_FOLDER_NAME_);
  props.setProperty('BODY_BACKUP_FOLDER_ID', folder.getId());
  return folder;
}
function dailyServerBackup_(ss, force){
  const tz = Session.getScriptTimeZone();
  const now = new Date();
  const today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const props = PropertiesService.getScriptProperties();
  if(!force){
    if(props.getProperty('BODY_BACKUP_DATE') === today) return null;
    if(Number(Utilities.formatDate(now, tz, 'H')) < 3) return null;
    if(now.getTime() - Number(props.getProperty('BODY_BACKUP_TRY_MS') || 0) < BACKUP_RETRY_MS_) return null; // 2026-12-31-d: 실패하면 30분 뒤 다시(예전엔 1분마다 시트 전체를 다시 읽음)
    props.setProperty('BODY_BACKUP_TRY_MS', String(now.getTime()));
  }
  const out = {app:'body-recomp', at: Utilities.formatDate(now, tz, "yyyy-MM-dd'T'HH:mm:ssXXX"), codeVersion: CODE_VERSION_, sheets:{}};
  const counts = {};
  ss.getSheets().forEach(sh => {
    const name = sh.getName();
    if(BACKUP_SKIP_SHEETS_.indexOf(name) !== -1) return;
    const values = sh.getDataRange().getValues().map(row => row.map(v => (Object.prototype.toString.call(v) === "[object Date]") ? Utilities.formatDate(v, tz, "yyyy-MM-dd'T'HH:mm:ss") : v));
    out.sheets[name] = values;
    counts[name] = Math.max(0, values.length - 1);
  });
  const folder = backupFolder_();
  const fname = 'body-backup-' + today + '.json';
  const old = [], oldIt = folder.getFilesByName(fname);
  while(oldIt.hasNext()) old.push(oldIt.next());
  const file = folder.createFile(fname, JSON.stringify(out), 'application/json');
  old.forEach(f => f.setTrashed(true)); // 같은 날 다시 만들면(지금 백업) 새 것만 남김 — 새 파일이 만들어진 뒤에 치운다(2026-12-31-d)
  file.setDescription(JSON.stringify(counts));
  props.setProperty('BODY_BACKUP_DATE', today);
  const cutoff = Utilities.formatDate(new Date(now.getTime() - BACKUP_KEEP_DAYS_ * 86400000), tz, 'yyyy-MM-dd');
  const it = folder.getFiles();
  while(it.hasNext()){
    const f = it.next(); const m = BACKUP_FILE_RE_.exec(f.getName());
    if(m && m[1] < cutoff) f.setTrashed(true);
  }
  return {name: fname, counts: counts};
}
function handleBackups_(now){
  const json = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  let made = null, makeError = null;
  if(now){
    const cache = CacheService.getScriptCache();
    if(cache.get('bkNow_')) makeError = '방금 백업했어요(10분에 한 번만)';
    else {
      try{ made = dailyServerBackup_(SpreadsheetApp.getActiveSpreadsheet(), true); cache.put('bkNow_', '1', 600); }
      catch(e){ makeError = String(e && e.message || e); }
    }
  }
  const list = [];
  try{
    const id = PropertiesService.getScriptProperties().getProperty('BODY_BACKUP_FOLDER_ID');
    if(id){
      const it = DriveApp.getFolderById(id).getFiles();
      while(it.hasNext()){
        const f = it.next(); const m = BACKUP_FILE_RE_.exec(f.getName());
        if(!m) continue;
        let counts = null; try{ counts = JSON.parse(f.getDescription() || 'null'); }catch(e){}
        list.push({date: m[1], size: f.getSize(), url: f.getUrl(), counts: counts});
      }
    }
  }catch(e){
    return json({ok:true, list:[], made: made, makeError: makeError, reason:'백업 폴더를 읽지 못함: ' + String(e)});
  }
  list.sort((a,b) => b.date.localeCompare(a.date));
  return json({ok:true, list: list, made: made, makeError: makeError, lastDate: PropertiesService.getScriptProperties().getProperty('BODY_BACKUP_DATE')});
}

/**
 * [2026-11-22 추가] 일일 레포트(Drive HTML 파일) 목록 — ?reports=1
 * Drive "바디리컴포지션 리포트" 폴더에서 가장 최근 수정된 30개 파일을 찾아, 같은 날짜 파일이 여러 개면
 * 날짜별로 묶어 그 안에서는 최신 수정본을 먼저 보여준다. 파일명이 REPORT_FILE_PATTERN_과 안 맞으면 날짜를 알 수 없어 건너뜀.
 * 폴더 접근 권한이 없거나 조회에 실패하면 빈 목록 + reason을 반환(ok는 true 그대로 — 앱이 에러 없이 빈 목록으로 표시할 수 있는 정상 상태).
 */
const REPORT_FOLDER_ID_ = '19wwPdR8JaT2d9nZ6GMTr_tn4l6YTHgEi';
const REPORT_FILE_PATTERN_ = /^inbody_daily_report_(\d{4}-\d{2}-\d{2})(?:_v\d+)?\.html$/;
function handleReports_(){
  const tz = Session.getScriptTimeZone();
  let folder;
  try{
    folder = DriveApp.getFolderById(REPORT_FOLDER_ID_);
  } catch(e){
    return ContentService.createTextOutput(JSON.stringify({ok:true, reports:[], reason:'레포트 폴더에 접근할 수 없음: ' + String(e)})).setMimeType(ContentService.MimeType.JSON);
  }
  const files = [];
  try{
    const it = folder.getFiles();
    while(it.hasNext()){
      const f = it.next();
      const m = REPORT_FILE_PATTERN_.exec(f.getName());
      if(!m) continue; // 레포트 파일명 규칙과 안 맞는 파일은 날짜를 알 수 없어 건너뜀
      files.push({
        name: f.getName(),
        date: m[1],
        id: f.getId(),
        webViewLink: f.getUrl(),
        modifiedTime: Utilities.formatDate(f.getLastUpdated(), tz, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      });
    }
  } catch(e){
    return ContentService.createTextOutput(JSON.stringify({ok:true, reports:[], reason:'레포트 폴더 파일 목록을 읽지 못함: ' + String(e)})).setMimeType(ContentService.MimeType.JSON);
  }
  files.sort((a,b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime))); // 전체 중 가장 최근 수정된 파일부터
  const recent = files.slice(0, 30);
  recent.sort((a,b) => { // 화면 표시용: 날짜별로 묶고, 같은 날짜면 최신 수정본을 먼저
    if(a.date !== b.date) return a.date < b.date ? 1 : -1;
    return String(b.modifiedTime).localeCompare(String(a.modifiedTime));
  });
  return ContentService.createTextOutput(JSON.stringify({ok:true, reports:recent, reason:null})).setMimeType(ContentService.MimeType.JSON);
}


function doGet(e){
  const t0_ = Date.now(); REQ_T0_ = t0_;
  const stages_ = []; const stage_ = label => stages_.push([label, Date.now() - t0_]); // [2026-11-10] 단계별 누적 소요(ms)
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  // [2026-11-09c] ?light=1: 앱이 저장 직후·화면 복귀·주기 확인 때 쓰는 가벼운 조회 — 인박스 확인·트리거 점검은 1분 트리거(checkInboxTrigger)가 이미 하므로 건너뛴다.
  // ?days=N: 운동·식단·걸음수·허리둘레·부작용을 최근 N일만 내려준다(인바디는 전부). 둘 다 없으면 예전과 똑같이 동작한다.
  const light_ = !!(e && e.parameter && e.parameter.light);
  const days_ = Number(e && e.parameter && e.parameter.days) || 0;
  if(e.parameter && e.parameter.installTrigger) return handleInstallTrigger_(e.parameter.installTrigger);
  if(e.parameter && e.parameter.triggerStatus) return handleTriggerStatus_();
  if(e.parameter && e.parameter.recomputeScores) return handleRecomputeScores_(); // 2026-10-05-b: 앱 설정탭 버튼
  if(e.parameter && e.parameter.summary) return handleHubSummary_(ss); // 2026-10-16: 앱 허브용 읽기 전용 요약(인박스 처리·트리거 확인 없이 가볍게 응답)
  if(e.parameter && e.parameter.brief) return handleBrief_(ss, e); // 2026-11-22: 채팅 분석용 숫자 요약(쓰기·인박스 처리·점수 재계산 없이 가볍게 응답)
  if(e.parameter && e.parameter.reports) return handleReports_();
  if(e.parameter && e.parameter.hcStatus){ let o; try{ o = hcStatusInfo_(); }catch(hsErr){ o = {ok:false, error:String(hsErr)}; } return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); } // 2026-12-08a 워치 수신 상태(설정 카드)
  if(e.parameter && e.parameter.hcReplay){ let o; try{ o = hcReplay_(e.parameter.reset === '1'); }catch(hrErr){ o = {ok:false, error:String(hrErr)}; } return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); } // 2026-12-08a 원본으로 다시 계산
  if(e.parameter && e.parameter.hcCompareNow){ let o; try{ o = {ok:true, done: hcDaily_(SpreadsheetApp.getActiveSpreadsheet(), true)}; }catch(hcErr){ o = {ok:false, error:String(hcErr)}; } return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); } // 2026-12-08a 비교표 지금 갱신
  if(e.parameter && e.parameter.monthlyCalc){ let o; try{ const l = LockService.getScriptLock(); if(!l.tryLock(20000)) throw new Error('다른 작업 중이에요. 잠시 뒤 다시 눌러 주세요.'); try{ o = insRun_(ss, hcKstDate_(Date.now())); }finally{ l.releaseLock(); } }catch(mcErr){ o = {ok:false, error:String(mcErr && mcErr.message || mcErr)}; } return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); } // 2026-12-09c 월 점검 숫자 지금 계산(설정 탭 버튼)
  if(e.parameter && e.parameter.backups) return handleBackups_(e.parameter.now); // 2026-12-04b: 서버 하루 백업 목록(읽기 전용, now=1이면 10분에 한 번 지금 백업) // 2026-11-22: 일일 레포트(Drive) 목록, 읽기 전용
  if(!light_){
    ensureTriggersInstalled_(); // 앱을 그냥 열기만 해도(=버튼을 누르지 않아도) 여전히 자동으로 한 번 더 확인(이중 안전장치)
    stage_('triggers');
    processInbox_(ss, {fromGet:true});
    stage_('inbox');
  }








  // Claude가 채팅에서 분석한 당일 데이터를 GET 쿼리(base64)로 밀어넣는 경로.
  // (참고: script.google.com은 자동화 접근을 차단하는 경우가 있어 Claude가 직접 호출하지 못할 수 있습니다.
  //  그 경우에도 위 Drive 수신함 처리로 동일하게 자동 반영됩니다.)
  if(e.parameter && e.parameter.push){
    try{
      const decoded = Utilities.newBlob(Utilities.base64Decode(e.parameter.push)).getDataAsString('UTF-8');
      const data = JSON.parse(decoded);
      if(withWriteLock_(() => applyIncoming_(ss, data)).busy) return ContentService.createTextOutput(JSON.stringify({ok:false, busy:true, error: WRITE_BUSY_MSG_})).setMimeType(ContentService.MimeType.JSON); // [2026-12-09d] 차례 지키기
    } catch(err){
      return ContentService.createTextOutput(JSON.stringify({ok:false, error:String(err)})).setMimeType(ContentService.MimeType.JSON);
    }
  }








  const cutoff_ = days_ > 0 ? Utilities.formatDate(new Date(Date.now() - days_ * 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd') : '';
  const recent_ = rows => cutoff_ ? rows.filter(r => !r.date || String(r.date) >= cutoff_) : rows;
  // [2026-11-11] 시트별 소요시간을 stageMs에 누적값으로 남긴다(앱 동기화 배지에 'r-시트이름 값'으로 표시). 끄려면 STAGE_DETAIL_ = false
  const rd_ = (label, fn) => { const v = fn(); if(STAGE_DETAIL_) stage_('r-' + label); return v; };
  const since_ = def => cutoff_ ? readSheetSince_(ss, def, cutoff_) : readSheet_(ss, def); // ?days=N이면 그 기간 행만 읽음(행이 많은 운동·식단 시트에만 사용 — 작은 시트는 호출 횟수가 늘어 오히려 느려질 수 있어 기존 방식)
  const out = {
    ok:true,
    codeVersion: CODE_VERSION_,
    inbody: rd_('inbody', () => readSheet_(ss, SHEETS.inbody)),
    workouts: rd_('workouts', () => recent_(since_(SHEETS.workouts))),
    meals: rd_('meals', () => recent_(since_(SHEETS.meals))),
    steps: rd_('steps', () => recent_(readSheet_(ss, SHEETS.steps))),
    waist: rd_('waist', () => recent_(readSheet_(ss, SHEETS.waist))),
    // [2026-09-19 추가, 개선안 20선 3번] 부작용 기록.
    sideEffects: rd_('side', () => recent_(readSheet_(ss, SHEETS.sideEffects))),
    aiAnalysis: getMeta_(ss, 'aiAnalysis'),
    aiAnalysisDate: getMeta_(ss, 'aiAnalysisDate'),
    comprehensiveReport: getMeta_(ss, 'comprehensiveReport'),
    comprehensiveReportDate: getMeta_(ss, 'comprehensiveReportDate'),
    mounjaroDoses: getMeta_(ss, 'mounjaroDoses'),
    mounjaroDosesDate: getMeta_(ss, 'mounjaroDosesDate'),
    // [2026-09-19 추가, 머니트레일 벤치마킹] 삭제 동기화(tombstone) — 위 applyIncoming_ 설명 참고.
    deletedIds: getMeta_(ss, 'deletedIds'),
    // [2026-09-19 추가, 개선안 20선 1번] 설정탭 목표값 — 위 applyIncoming_ 설명 참고.
    goals: getMeta_(ss, 'goals'),
    // [2026-09-19 추가, 개선안 20선 3번] 즐겨찾기 — 위 applyIncoming_ 설명 참고.
    favorites: getMeta_(ss, 'favorites'),
    // [2026-09-18 추가, 6번] 최근 30건만 내려줌 — 클라이언트가 매번 전체 히스토리를 받을
    // 필요는 없고(리포트탭 드롭다운 용도), payload 크기도 아낄 수 있음.
    // [2026-09-19 명확화, 20선 17번] ReportHistory 시트 자체(archiveReportBeforeOverwrite_)는
    // 별도 정리(pruning) 없이 무제한 누적된다 — 이 slice(0,30)은 응답 payload만 줄이는 것이고
    // 시트의 오래된 기록을 지우지 않는다. 30건이 넘어가면 그 이전 기록은 앱에서 더 이상 조회할
    // 수 없고(원본 시트를 직접 열어야 확인 가능) index.html 쪽에 이를 안내하는 문구를 추가해뒀다.
    // [2026-11-11] 시트는 위에서부터 쌓이므로 끝쪽 60행만 읽어 같은 최근 30건을 만든다(시트 전체를 읽지 않음).
    reportHistory: light_ ? null : rd_('report', () => readSheetTail_(ss, SHEETS.reportHistory, 60).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,30)),
    // [2026-10-04 추가] 하루 점수(최근 30일, 날짜 내림차순) — 앱은 이 값을 표시만 하고 직접 계산하지 않는다.
    dailyScores: rd_('daily', () => readSheet_(ss, SHEETS.dailyScore).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,30)),
    // [2026-11-07 추가] 주간 점수(최근 12주, 주 시작일 내림차순) — 앱은 표시만 한다.
    weeklyScores: rd_('weekly', () => readSheet_(ss, SHEETS.weeklyScore).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,12)),
    // [2026-12-09c] 월 점검 숫자(실제 소비 칼로리·효과 분석)·밤별 수면 요약 — 앱은 표시만, 계산은 서버(월 점검 스킬도 같은 Meta 값을 읽음). 실패해도 null.
    insights: (() => { try{ return insInsights_(ss); }catch(iErr){ return null; } })(),
    // [2026-12-21b] 워치 마지막 수신 시각·집계 중단 날짜(대시보드 한 줄·걸음 평균용). 받은 적 없으면 null.
    watch: (() => { try{ return hcWatchInfo_(); }catch(wErr){ return null; } })(),
  };
  stage_('read');
  out.stageMs = stages_; // [2026-11-10] 예: [["triggers",300],["inbox",1500],["read",4200]]
  try{ PropertiesService.getScriptProperties().setProperty('lastGetStages', JSON.stringify({at:new Date().toISOString(), light:light_, stages:stages_})); }catch(pErr){}
  out.serverMs = Date.now() - t0_; // [2026-11-09c] 서버가 쓴 시간(앱 동기화 배지에서 받기 소요시간과 비교용)
  hdrOkFlush_();
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}








/**
 * [2026-12-09d] 시트 쓰기 차례 지키기. 채팅 인박스(processInbox_)·워치(hcHandlePost_)·비교표(hcDaily_)는 이미
 * 스크립트 잠금을 쓰는데, 앱 저장(doPost)과 ?push만 잠금 없이 써서, 두 실행이 겹치면 upsertSheet_가 읽어 둔
 * 행 번호로 쓰는 탓에 새 행 하나가 사라지거나(같은 줄에 둘이 씀) 다른 날 행을 덮어쓸 수 있었다(가짜 시트로 재현,
 * 기준값 테스트 ⑦). 잠금을 못 얻으면 아무것도 쓰지 않고 busy로 답한다 → 앱은 실패로 보고 저장 대기를 유지한 채
 * 자동 재시도(20초·60초·180초)하고, 채팅 ?push는 인박스(1분 확인)로 다시 들어온다.
 * applyIncoming_ 안에서 잠그지 않는 이유: processInbox_가 이미 잠금을 잡은 채 applyIncoming_를 부른다.
 * 대기 5초: 앱의 저장 요청 시간 예산(30초 중 남은 시간, 최소 8초) 안에 들도록.
 */
const WRITE_LOCK_WAIT_MS_ = 5000;
/** 2026-12-31-d: 잠금을 기다리는 동안 다른 실행이 시트를 바꿨을 수 있으므로, 기다리기 전에 읽어 둔 것(시트·Meta)을 버리고 새로 읽게 한다. */
function freshRead_(){ invalidateSheetCache_(); META_CACHE_ = null; }
function withWriteLock_(fn, waitMs){
  const lock = LockService.getScriptLock();
  if(!lock.tryLock(waitMs || WRITE_LOCK_WAIT_MS_)) return {busy: true};
  freshRead_();
  try{ return {busy: false, value: fn()}; }
  finally{ try{ lock.releaseLock(); }catch(lErr){ Logger.log('잠금 해제 실패(무시): ' + lErr); } }
}
const WRITE_BUSY_MSG_ = '서버가 다른 기록을 정리하는 중이라 이번 저장은 쉬었어요. 잠시 뒤 자동으로 다시 저장해요.';
function doPost(e){
  if(e && e.parameter && e.parameter.hc) return hcHandlePost_(e); // [2026-12-08a] 워치 자동 수신 — 앱 동기화·APP_POST_MS와 섞지 않음
  const t0_ = Date.now(); REQ_T0_ = t0_;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const data = JSON.parse(e.postData.contents);
  const w_ = withWriteLock_(() => applyIncoming_(ss, data, {fromApp: true})); // [2026-12-09d] 차례 지키기
  if(w_.busy) return ContentService.createTextOutput(JSON.stringify({ok:false, busy:true, error: WRITE_BUSY_MSG_, serverMs: Date.now() - t0_})).setMimeType(ContentService.MimeType.JSON);
  const inInfo_ = w_.value;
  try{ PropertiesService.getScriptProperties().setProperty('APP_POST_MS', String(Date.now())); }catch(apErr){ Logger.log('앱 저장 시각 기록 실패(무시): ' + apErr); } // [2026-12-05a] E-5
  // [2026-10-05 추가] 방금 저장으로 다시 계산된 하루 점수를 응답에 실어 앱이 바로 표시하게 함(별도 재조회 불필요).
  // 점수 조회가 실패해도 저장 성공(ok:true)은 그대로 — dailyScores만 빠진다.
  // [2026-11-11b] 이번 저장에서 점수 재계산을 건너뛰었다면(바뀐 기록 없음) 점수가 그대로이므로 점수 시트 2개를 읽지 않고 생략한다(앱은 응답에 점수가 없으면 가지고 있던 값을 유지).
  let dailyScores, weeklyScores;
  if(!(inInfo_ && inInfo_.scoresSkipped)){
    try{
      dailyScores = readSheet_(ss, SHEETS.dailyScore).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,30);
      weeklyScores = readSheet_(ss, SHEETS.weeklyScore).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,12);
    } catch(scoreReadErr){
      Logger.log('doPost 점수 조회 실패(저장은 정상): ' + scoreReadErr);
    }
  }
  hdrOkFlush_();
  return ContentService.createTextOutput(JSON.stringify({ok:true, dailyScores: dailyScores, weeklyScores: weeklyScores, serverMs: Date.now() - t0_})).setMimeType(ContentService.MimeType.JSON);
}
function testTelegram(){
  sendTelegramMessage_('✅ 텔레그램 연동 테스트 메시지입니다. 이 메시지가 보이면 설정이 정상입니다.');
}








/**
 * [2026-08-04 추가] 앱을 열지 않아도 인박스를 자동으로 확인하기 위한 트리거 전용 함수.
 * doGet은 누군가 웹앱 URL을 호출해야만(=앱을 열거나 "지금 동기화"를 눌러야만) 실행되는
 * 구조라, Claude가 Drive에 파일을 올려도 그것만으로는 자동 처리되지 않음. 이 함수를
 * 시간 기반 트리거(1분마다)로 등록해두면, 앱을 안 열어도 최대 1분 이내에 자동으로
 * 인박스가 처리되고 텔레그램 즉시알림도 그만큼 빨리 온다("완전 실시간"은 아니지만
 * 가장 가까운 방식). doGet처럼 시트 전체를 JSON으로 응답할 필요가 없어 Drive 스캔만
 * 수행 — 처리할 파일이 없으면 사실상 즉시 종료되어 실행 비용도 낮음.
 * [2026-09-18 수정] 이 트리거 등록도 이제 사람이 손으로 할 필요 없음 — ensureTriggersInstalled_()가
 * doGet() 호출 시 자동으로 등록해준다(파일 상단 "텔레그램 연동 설정" 6번 참고).
 */
/** [2027-01-01c] 한 번만: 겹친 하루 거리 줄 정리, 식단을 고친 뒤 다시 계산되지 않았던 하루 점수 5일, 워치 비교표 다시 만들기. 실패하면 다음 1분에 다시(5번까지). */
const FIX_0101_DATES_ = ['2026-10-05', '2026-10-06', '2026-10-16', '2026-12-21', '2026-12-22'];
function fixOnce0101_(ss){
  const props = PropertiesService.getScriptProperties(), st = props.getProperty('FIX_20270101C') || '0';
  if(st === 'done' || Number(st) >= 5) return;
  const w = withWriteLock_(() => {
    props.setProperty('FIX_20270101C', String(Number(st) + 1));
    const t = hcRead_(ss, HC_SHEETS_.other), keep = hcOtherDedupe_(t.rows);
    if(keep.length !== t.rows.length) hcWriteAll_(t, HC_SHEETS_.other, keep);
    refreshDailyScoresForDates_(ss, FIX_0101_DATES_);
    props.deleteProperty('HC_COMPARE_DATE'); // 다음 1분 확인 때 hcDaily_가 새 짝짓기로 비교표를 다시 씀
    props.setProperty('FIX_20270101C', 'done');
  });
  if(w.busy) Logger.log('fixOnce0101_: 다른 저장 중 — 다음 1분에 다시');
}
function checkInboxTrigger(){
  const t0_ = Date.now();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  processInbox_(ss);
  try{ fixOnce0101_(ss); }catch(fxErr){ Logger.log('1번 정리 실패: ' + fxErr); } // 2027-01-01c: 한 번 끝나면 속성만 읽고 지나감
  try{ dailyServerBackup_(ss, false); }catch(bkErr){ Logger.log('하루 백업 실패: ' + bkErr); } // 2026-12-04b: 하루 1번(새벽 3시 이후 첫 실행), 실패해도 인박스 처리와 무관
  try{ hcStaleCheck_(ss, Date.now()); }catch(wsErr){ Logger.log('워치 수신 끊김 확인 실패: ' + wsErr); } // 2026-12-21b: 30분에 한 번
  try{ hcDaily_(ss, false); }catch(hcErr){ Logger.log('워치 비교표 갱신 실패: ' + hcErr); } // 2026-12-08a: 하루 1번(서울 4시 이후), 실패해도 인박스 처리와 무관
  try{ insDaily_(ss); }catch(insErr){ Logger.log('월 점검 숫자 계산 실패: ' + insErr); } // 2026-12-09c: 매월 20일 10시 이후 1번(실제 소비 칼로리·효과 분석 → Meta)
  try{ inboxRunStatAdd_(ss, Date.now() - t0_); }catch(stErr){ Logger.log('실행 시간 기록 실패: ' + stErr); } // 2026-12-04c
}

/**
 * [2026-12-04c 추가, 앱3종 2차점검 D-2] 1분 트리거의 실제 실행 시간 기록.
 * 배경: checkInboxTrigger는 하루 1,440번 돈다. 개인 구글 계정은 정기 실행(트리거) 시간 합계가
 * 하루 약 90분으로 제한돼, 한 번에 3.7초가 넘게 걸리면 한도에 닿아 저녁 요약 등 다른 알림까지
 * 멈출 수 있다. 실제 시간을 몰라(실행 기록은 Claude가 못 봄) 재 보고 정하기로 함.
 * - 스크립트 속성 INBOX_RUN_STAT = {d:서울 날짜, n:횟수, ms:합계, max:최대, slow:2초 넘은 횟수}
 * - 날짜가 바뀌면 전날 값을 INBOX_RUN_HIST(최근 7일)와 Meta 시트 'inboxRunStat'(한 줄 요약)에 남김
 * - 전날 합계가 45분(한도의 절반)을 넘으면 텔레그램 1번(주기를 5분으로 바꿀지 결정용)
 * 주기 자체는 바꾸지 않는다(텔레그램 즉시 알림이 1분 안에 오는 것을 유지).
 */
const INBOX_RUN_WARN_MIN_ = 45;
function inboxRunStatAdd_(ss, ms){
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  let st = null;
  try{ st = JSON.parse(props.getProperty('INBOX_RUN_STAT') || 'null'); }catch(pErr){ st = null; }
  if(st && st.d && st.d !== today){
    inboxRunStatClose_(ss, props, st);
    st = null;
  }
  if(!st || !st.d) st = {d: today, n: 0, ms: 0, max: 0, slow: 0};
  st.n++; st.ms += ms; if(ms > st.max) st.max = ms; if(ms > 2000) st.slow++;
  props.setProperty('INBOX_RUN_STAT', JSON.stringify(st));
}
function inboxRunStatLine_(st){
  const avg = st.n ? st.ms / st.n : 0;
  return st.d + ' · ' + st.n + '번 · 평균 ' + (avg/1000).toFixed(2) + '초 · 최대 ' + (st.max/1000).toFixed(1) + '초 · 2초 넘음 ' + st.slow + '번 · 합계 ' + Math.round(st.ms/60000) + '분';
}
function inboxRunStatClose_(ss, props, st){
  let hist = [];
  try{ hist = JSON.parse(props.getProperty('INBOX_RUN_HIST') || '[]'); }catch(hErr){ hist = []; }
  if(!Array.isArray(hist)) hist = [];
  hist = hist.filter(h => h && h.d !== st.d);
  hist.push(st);
  hist = hist.slice(-7);
  props.setProperty('INBOX_RUN_HIST', JSON.stringify(hist));
  try{ setMeta_(ss, 'inboxRunStat', inboxRunStatLine_(st)); }catch(mErr){ Logger.log('Meta 기록 실패: ' + mErr); }
  if(st.ms > INBOX_RUN_WARN_MIN_ * 60000){
    sendTelegramMessage_(
      `⚠️ <b>바디 서버 1분 확인이 오래 걸려요</b>\n` +
      `어제(${st.d}) 1분 확인이 모두 ${Math.round(st.ms/60000)}분 걸렸어요(${st.n}번, 평균 ${(st.ms/st.n/1000).toFixed(1)}초). ` +
      `구글 개인 계정은 정기 실행이 하루 약 90분까지라, 더 늘면 저녁 요약 등 다른 알림이 멈출 수 있어요.\n` +
      `할 일: Claude에게 "바디 1분 확인 5분으로"라고 알려 주세요.`
    );
  }
}
function inboxRunStatInfo_(){
  const props = PropertiesService.getScriptProperties();
  let st = null, hist = [];
  try{ st = JSON.parse(props.getProperty('INBOX_RUN_STAT') || 'null'); }catch(e1){}
  try{ hist = JSON.parse(props.getProperty('INBOX_RUN_HIST') || '[]'); }catch(e2){}
  return {today: st, hist: Array.isArray(hist) ? hist : []};
}








/**
 * [2026-10-02 추가] 텔레그램 "운동 등록" 알림에 붙일 요약 한 줄(볼륨·종목/세트/횟수·시간).
 * 구조화 필드(volume/exercises/durationMin)만 사용하고 note 텍스트는 파싱하지 않는다
 * (note 정규식 파싱이 이 프로젝트에서 반복적으로 값을 놓쳤던 패턴이라 의도적으로 배제).
 * 값이 하나도 없으면 빈 문자열을 반환해 기존 알림과 똑같이 나간다.
 */
function buildWorkoutSummaryLine_(r){
  const parts = [];
  const vol = parseVolume_(r.volume);
  if(vol > 0) parts.push('볼륨 ' + String(Math.round(vol)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + 'kg');
  if(Array.isArray(r.exercises) && r.exercises.length){
    let sets = 0, reps = 0;
    r.exercises.forEach(ex => {
      (Array.isArray(ex.sets) ? ex.sets : []).forEach(st => { sets++; reps += Number(st && st.reps) || 0; });
    });
    parts.push(r.exercises.length + '종목' + (sets ? '/' + sets + '세트' : '') + (reps ? '/' + reps + '회' : ''));
  }
  if(r.durationMin) parts.push(r.durationMin + '분');
  return parts.length ? '\n' + parts.join(' · ') : '';
}


/* =====================================================================================
 * [2026-12-08a] 워치 자동 수신 — 4주 비교 기록 모드 (정희님 2026-12-08 결정, 앱 2026-12-08-a 짝)
 * 헬스 커넥트 → 폰 앱 HC Webhook → 이 웹앱 주소 + ?hc=1&k=비밀키 (POST, 15분마다).
 * 지키는 것:
 *  - 기존 Steps·Workouts·점수 시트에는 한 줄도 쓰지 않는다(비교 기간). 새 탭 HC_Steps·HC_Workouts·Sleep·Vitals·HC_HR·HC_Compare에만.
 *  - 받자마자 원본을 Drive '바디리컴포지션 워치 원본' 폴더에 파일로 먼저 저장(14일 보관) → 정리 규칙이 틀려도 ?hcReplay=1로 다시 계산.
 *  - 정리 중 오류가 나도 응답은 성공(구글 서버가 오류 화면을 정상 응답처럼 돌려줄 수 있어, 폰 앱은 어차피 다시 안 보냄). 오류는 HC_STAT에 남김.
 *  - 기록마다 헬스 커넥트 고유번호(metadata.id)로 덮어쓰기 → 재전송(outbox)해도 줄이 늘지 않음. 하루 걸음은 날짜로 덮어쓰기.
 *  - 경고·점수·텔레그램 없음(참고용). 비밀키는 스크립트 속성 HC_WEBHOOK_KEY(없으면 ?hcStatus=1이 만듦).
 * 전환(정희님 "전환")은 이 코드 범위 밖 — CLAUDE.md '워치 자동 수신' 설계 메모 참고.
 * ===================================================================================== */
const HC_SHEETS_ = {
  steps:    {name:'HC_Steps',    key:'date', cols:['date','steps','source','receivedAt']},
  workouts: {name:'HC_Workouts', key:'hcId', cols:['date','hcType','name','start','end','durationMin','distanceKm','steps','avgHR','maxHR','hrZoneMin','adoptedKcal','hcId','receivedAt','kind','kcalBasis','source']},
  sleep:    {name:'Sleep',       key:'hcId', cols:['date','sleepMin','lightMin','deepMin','remMin','awakeMin','stages','minHR','start','end','hcId','source','receivedAt']},
  vitals:   {name:'Vitals',      key:'date', cols:['date','vo2max','source','receivedAt']},
  hr:       {name:'HC_HR',       key:'date', cols:['date','minutes','updatedAt']},
  stepMin:  {name:'HC_StepMin',  key:'date', cols:['date','minutes','updatedAt']}, // 2026-12-28a: 폰이 센 1분 안팎 걸음 {"시작 초(서울 0시부터)":[길이 초, 걸음]} — 일시정지한 걷기의 걸은 시간 추정용, 35일 보관
  other:    {name:'HC_Other',    key:'hcId', cols:['date','type','name','time','end','value','unit','detail','hcId','source','receivedAt']}, // 2026-12-08d: 위에서 정리하지 않는 종류 전부(총 칼로리·체중·체지방·기초대사·산소 포화도·거리, 앞으로 새로 켜는 종류도) — 저장만, 비교·점수엔 안 씀 // minutes = {"분(0~1439)":[평균,최저]} 서울 시각 기준, 35일 보관
};
const HC_TEXT_COLS_ = ['date','start','end','receivedAt','updatedAt','hcId','hcType','source','time','type'];
const HC_HANDLED_KEYS_ = ['steps','exercise','sleep','heart_rate','vo2_max','deleted'];
// 종류 → [이름, 단위, 값 칸, 바꾸기]. 표에 없는 종류도 저장(이름 = 종류, 값 = 처음 나오는 숫자 칸).
const HC_OTHER_INFO_ = {
  total_calories: ['총 칼로리', 'kcal', 'calories'], active_calories: ['활동 칼로리', 'kcal', 'calories'],
  weight: ['체중', 'kg', 'kilograms'], body_fat: ['체지방률', '%', 'percentage'], lean_body_mass: ['제지방량', 'kg', 'kilograms'],
  basal_metabolic_rate: ['기초대사', 'kcal/일', 'watts', w => w * 86400 / 4184], // 헬스 커넥트는 와트로 줌 → 하루 kcal
  oxygen_saturation: ['산소 포화도', '%', 'percentage'], distance: ['거리', 'km', 'meters', m => m / 1000],
  resting_heart_rate: ['안정 심박', 'bpm', 'bpm'], respiratory_rate: ['호흡수', '회/분', 'rate'], height: ['키', 'm', 'meters']
};
const HC_RAW_FOLDER_NAME_ = '바디리컴포지션 워치 원본';
const HC_RAW_KEEP_DAYS_ = 14, HC_HR_KEEP_DAYS_ = 35, HC_COMPARE_WEEKS_ = 4;
// 심박 구간(삼성 헬스 화면 표시값, 2026-12-06 골프 기록 메모 — 최대심박 설정의 60·70·80·90%로 보임). 설정이 바뀌면 이 4개만 고친다.
const HC_HR_ZONES_ = [105, 122, 140, 157]; // 105미만 | 체중조절 105~121 | 유산소 122~139 | 무산소 140~156 | 최대 157이상
// 헬스 커넥트 운동 종류 번호 → 이름·종류(비교 짝짓기용). 없는 번호는 '운동(번호 N)'·기타로 저장(원래 번호는 hcType에 남음).
const HC_TYPES_ = {
  '0':['기구 운동','strength'], '8':['자전거','cardio'], '9':['실내 자전거','cardio'], '13':['맨몸 운동','strength'], '25':['일립티컬','cardio'],
  '32':['골프','golf'], '36':['인터벌 운동','cardio'], '37':['등산','cardio'], '48':['필라테스','etc'], '54':['로잉머신','cardio'],
  '56':['달리기','cardio'], '57':['러닝머신','cardio'], '68':['계단 오르기','cardio'], '69':['계단 머신','cardio'], '70':['근력 운동','strength'],
  '71':['스트레칭','etc'], '74':['수영','cardio'], '79':['걷기','cardio'], '81':['웨이트','strength'], '83':['요가','etc']
};
// 운동 칼로리 상한용 2024 신체활동 컴펜디움 MET(분석 스킬 standards-2026-11-07·energy-logic-evidence에서 확인한 값만). 골프·달리기는 확인안됨 → 이력만.
const HC_MET_STRENGTH_ = [3.5, 6.0];
const HC_LOOKBACK_MS_ = 48 * 3600000; // HC Webhook 읽기 창(LOOKBACK_HOURS 48)
function hcWalkMet_(kmh){ // 걷기 속도별(마일/시): 2.0~2.4 2.8 / 2.5 3.0 / 2.8~3.4 3.8 / 3.5~3.9 4.8 — 속도 모르면 2.8~3.8, 4mph 이상은 확인안됨
  if(kmh === null || kmh === undefined || !(kmh > 0)) return [2.8, 3.8];
  const mph = kmh / 1.609344;
  if(mph < 2.5) return [2.8, 2.8];
  if(mph < 2.8) return [3.0, 3.0];
  if(mph < 3.5) return [3.8, 3.8];
  if(mph < 4.0) return [4.8, 4.8];
  return null;
}

/* ---------- 순수 계산(기준값 테스트 ⑥에서 직접 부름 — 시트·Drive를 쓰지 않음) ---------- */
const HC_KST_MS_ = 9 * 3600000; // 한국은 서머타임이 없어 고정
function hcMs_(s){ const t = new Date(s).getTime(); return isNaN(t) ? null : t; }
function hcKstDate_(ms){ return new Date(ms + HC_KST_MS_).toISOString().slice(0, 10); }
function hcKstIso_(ms){ return new Date(ms + HC_KST_MS_).toISOString().slice(0, 19) + '+09:00'; }
function hcKstMinute_(ms){ const d = new Date(ms + HC_KST_MS_); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
function hcNum_(v){ if(v === null || v === undefined || v === '') return null; const n = Number(v); return isFinite(n) ? n : null; }
function hcR1_(n){ return n === null ? null : Math.round(n * 10) / 10; }
function hcOrigin_(r){ return (r && r.metadata && r.metadata.data_origin) || ''; }
const HC_SAMSUNG_ORIGIN_ = 'com.sec.android.app.shealth';
/* [2026-12-28a] 일시정지한 걷기의 걸은 시간 추정. 워치 운동 기록엔 일시정지 구간이 없고 duration = 시작~종료라, 폰이 센 1분 안팎 걸음 기록을 씀.
 * 대조(12/26 쉼 없는 걷기 58.7분 = 58.7분, 12/28 일시정지 걷기 37.2분 ↔ 삼성 헬스 38:04). */
const HC_PHONE_STEPS_ORIGIN_ = 'com.android.healthconnect.phone', HC_PHONE_MAX_SEC_ = 300;
const HC_PHONE_MIN_SPM_ = 20, HC_ACTIVE_STEP_GAP_ = 0.1, HC_ACTIVE_PAUSE_MIN_ = 5;
/** (순수) days = {날짜: {시작 초: [길이 초, 걸음]}} → 구간 안에서 걸은 분·걸음 (분당 20보 미만 조각은 뺌) */
function hcActiveWalk_(days, startMs, endMs){
  let ms = 0, steps = 0;
  Object.keys(days).forEach(dt => {
    const base = hcMs_(dt + 'T00:00:00Z') - HC_KST_MS_;
    Object.keys(days[dt]).forEach(sec => {
      const len = days[dt][sec][0] * 1000, n = days[dt][sec][1], a = base + Number(sec) * 1000;
      const ov = Math.min(a + len, endMs) - Math.max(a, startMs);
      if(ov <= 0 || len <= 0 || n / (len / 60000) < HC_PHONE_MIN_SPM_) return;
      ms += ov; steps += n * ov / len;
    });
  });
  return {minutes: ms / 60000, steps: steps};
}
/**
 * (순수) 믿을 수 있을 때만 걸은 시간(분)을 돌려줌, 아니면 null(워치 전체 시간 그대로).
 * 조건: 걷기·러닝머신 / 폰 걸음 합이 워치 운동 걸음과 ±10% / 워치 걸음당 거리 0.4~1.3m(12/27 러닝머신처럼 손목 걸음이 빠지면 5m대)
 * / 걸은 동안 분당 60~180보·시속 8km 이하 / 쉰 시간이 5분 이상이거나 전체 시간으로는 속도 미달일 때만.
 */
function hcActiveMin_(h, days){
  const ty = String(h.hcType), dur = hcNum_(h.durationMin), km = hcNum_(h.distanceKm), steps = hcNum_(h.steps);
  if((ty !== '79' && ty !== '57') || !dur || !km || !steps) return null;
  const a = hcMs_(h.start), b = hcMs_(h.end); if(a === null || b === null) return null;
  const w = hcActiveWalk_(days || {}, a, b);
  if(!(w.minutes > 0) || Math.abs(w.steps - steps) / steps > HC_ACTIVE_STEP_GAP_) return null;
  const stride = km * 1000 / steps, spm = w.steps / w.minutes, kmh = km / (w.minutes / 60);
  if(stride < 0.4 || stride > 1.3 || spm < 60 || spm > 180 || kmh > 8 || w.minutes > dur) return null;
  if(dur - w.minutes < HC_ACTIVE_PAUSE_MIN_ && hcWalkPass_(dur, km, steps)) return null;
  return hcR1_(w.minutes);
}
function hcWalkPass_(min, km, steps){
  const speed = km ? Math.round(km / (min / 60) * 10) / 10 : 0;
  return speed >= CARDIO_WALK_MIN_KMH_ || (!!steps && steps / min >= CARDIO_WALK_MIN_SPM_);
}
/** 하루 걸음 출처 순위(2026-12-09): 삼성 헬스 하루 기록 2 > 다른 앱 하루 기록 1 > 헬스 커넥트 하루 합계(겹침 포함) 0 */
function hcStepsRank_(src){ return src === HC_SAMSUNG_ORIGIN_ ? 2 : (src && src !== 'healthconnect' ? 1 : 0); }
function hcTypeInfo_(type){
  const t = String(type === undefined || type === null ? '' : type).trim();
  const hit = HC_TYPES_[t];
  return hit ? {name: hit[0], kind: hit[1]} : {name: '운동(번호 ' + (t || '?') + ')', kind: 'etc'};
}
/** 정리하지 않는 종류를 HC_Other 줄로(순수). 고유번호 없는 날짜 합계(거리 등)는 걸음과 달리 읽기 창이 48시간보다 길게 오기도 해서(12/8 첫 전송: 거리 11/15부터)
 *  건너뛰지 않고, 같은 날 값은 더 큰 쪽을 남긴다(hcKeep_ — 잘린 날 합계는 늘 하루 전체보다 작음). winStart는 예전 호출 호환용으로만 받음. */
function hcParseOther_(d, receivedIso, winStart){
  const rows = [];
  Object.keys(d || {}).forEach(type => {
    if(HC_HANDLED_KEYS_.indexOf(type) !== -1 || !Array.isArray(d[type])) return;
    const info = HC_OTHER_INFO_[type] || [type, '', null];
    d[type].forEach(r => {
      if(!r || typeof r !== 'object') return;
      const a = hcMs_(r.time !== undefined ? r.time : r.start_time); if(a === null) return;
      const b = r.end_time !== undefined ? hcMs_(r.end_time) : null;
      const id = r.metadata && r.metadata.id;
      const nums = {}; Object.keys(r).forEach(k => { if(k !== 'metadata' && typeof r[k] === 'number') nums[k] = r[k]; });
      const field = (info[2] && nums[info[2]] !== undefined) ? info[2] : Object.keys(nums)[0];
      if(field === undefined) return;
      const raw = nums[field], v = info[3] ? info[3](raw) : raw;
      rows.push({date: hcKstDate_(a), type: type, name: info[0], time: hcKstIso_(a), end: b === null ? '' : hcKstIso_(b),
        value: Math.round(v * 100) / 100, unit: info[3] ? info[1] : (info[2] === field ? info[1] : field), detail: JSON.stringify(nums),
        hcId: id ? String(id) : hcOtherKey_(type, a, b), source: hcOrigin_(r), receivedAt: receivedIso});
    });
  });
  return rows;
}
/** 고유번호 없는 줄의 이름표. 그날 자정에 끝나는 하루 합계(거리)는 시작 시각과 상관없이 날짜당 하나 — 48시간 읽기 창에 잘린 날은 보낼 때마다 시작 시각이 밀려 줄이 계속 쌓였음(2027-01-01c). */
function hcOtherKey_(type, a, b){
  const day = hcKstDate_(a) + 'T00:00:00+09:00';
  return type + '|' + (b !== null && b === hcMs_(day) + 86400000 ? day : hcKstIso_(a));
}
/** (순수) 이미 겹쳐 쌓인 하루 합계 줄 → 날짜당 가장 큰 값 한 줄(같으면 자정에 시작한 줄). 고유번호가 있는 줄은 그대로. */
function hcOtherDedupe_(rows){
  const best = {}, out = [];
  rows.forEach(r => {
    const a = hcMs_(r.time), b = r.end ? hcMs_(r.end) : null;
    if(a === null || String(r.hcId).indexOf(r.type + '|') !== 0){ out.push(r); return; }
    const k = hcOtherKey_(r.type, a, b), o = best[k], v = x => hcNum_(x.value) === null ? -1 : hcNum_(x.value);
    if(!o || v(r) > v(o) || (v(r) === v(o) && hcMs_(r.time) < hcMs_(o.time))) best[k] = Object.assign({}, r, {hcId: k});
  });
  return out.concat(Object.keys(best).map(k => best[k]));
}
/** 받은 본문 → 시트에 넣을 행들(순수). 하루 걸음은 서울 자정에 시작하는 '하루 합계'만(첫 전송의 잘린 날·시간 단위 설정은 건너뜀).
 *  2026-12-09: 해상도 '전체'(원시 기록)면 앱이 적은 '하루 기록'(자정 시작·23~24시간)만 쓰고 1분 기록은 건너뜀 — 삼성 헬스는 화면 숫자를 하루 기록 1개로 적고,
 *  폰 자체 걸음(헬스 커넥트)도 따로 적어서 둘을 더한 헬스 커넥트 합계가 화면보다 큼. 같은 날은 삼성 헬스 하루 기록 > 다른 앱 하루 기록 > 하루 합계(해상도 '일일'). */
function hcParse_(d, receivedIso){
  const out = {steps: [], workouts: [], sleep: [], vitals: [], hr: {}, stepMin: {}, deleted: [], skippedSteps: 0, other: []};
  // HC Webhook은 보낸 시각부터 48시간 전까지만 읽는다. 1.9.x는 그 창의 첫날(잘린 날)도 시작을 자정으로 적어 보내므로(실제 2026-12-08 첫 전송: 12/6 21:55~24:00만 센 값),
  // 하루의 시작이 '보낸 시각 − 48시간'보다 앞이면 잘린 날로 보고 건너뛴다.
  const sentMs = hcMs_(d.timestamp), winStart = sentMs === null ? null : sentMs - HC_LOOKBACK_MS_ - 60000;
  (Array.isArray(d.steps) ? d.steps : []).forEach(s => {
    const a = hcMs_(s.start_time), b = hcMs_(s.end_time), c = hcNum_(s.count);
    if(a === null || c === null) return;
    const origin = hcOrigin_(s);
    // 2026-12-28a: 폰이 센 짧은 걸음 기록은 하루 걸음에는 안 쓰고(건너뜀 그대로) 따로 모음
    if(origin.indexOf(HC_PHONE_STEPS_ORIGIN_) === 0 && b !== null && b > a && b - a <= HC_PHONE_MAX_SEC_ * 1000){
      const dt = hcKstDate_(a), sec = Math.floor((a + HC_KST_MS_ - hcMs_(dt + 'T00:00:00Z')) / 1000);
      (out.stepMin[dt] || (out.stepMin[dt] = {}))[sec] = [Math.round((b - a) / 1000), Math.round(c)];
    }
    if(origin){ // 원시 기록: 앱의 하루 기록만(그날 전체를 앱이 센 값이라 48시간 창 앞에서 시작해도 잘린 값이 아님)
      if(hcKstMinute_(a) !== 0 || b === null || b - a < 23 * 3600000 || b - a > 86400000 + 60000){ out.skippedSteps++; return; }
    } else if(hcKstMinute_(a) !== 0 || (b !== null && b - a > 86400000 + 60000) || (winStart !== null && a < winStart)){ out.skippedSteps++; return; }
    const row = {date: hcKstDate_(a), steps: Math.round(c), source: origin || 'healthconnect', receivedAt: receivedIso};
    const i = out.steps.findIndex(r => r.date === row.date);
    if(i === -1) out.steps.push(row); else if(hcStepsRank_(row.source) >= hcStepsRank_(out.steps[i].source)) out.steps[i] = row;
  });
  (Array.isArray(d.exercise) ? d.exercise : []).forEach(x => {
    const a = hcMs_(x.start_time), b = hcMs_(x.end_time);
    if(a === null || b === null) return;
    const info = hcTypeInfo_(x.type);
    const durSec = hcNum_(x.duration_seconds) !== null ? hcNum_(x.duration_seconds) : (b - a) / 1000;
    const id = (x.metadata && x.metadata.id) || ('t' + a + '-' + String(x.type));
    out.workouts.push({date: hcKstDate_(a), hcType: String(x.type), name: x.title ? info.name + ' · ' + x.title : info.name,
      start: hcKstIso_(a), end: hcKstIso_(b), durationMin: hcR1_(durSec / 60),
      distanceKm: hcNum_(x.distance_meters) !== null ? Math.round(hcNum_(x.distance_meters)) / 1000 : null,
      steps: hcNum_(x.steps), avgHR: hcNum_(x.avg_heart_rate_bpm), maxHR: hcNum_(x.max_heart_rate_bpm),
      hrZoneMin: null, adoptedKcal: null, hcId: id, receivedAt: receivedIso, kind: info.kind, kcalBasis: null, source: hcOrigin_(x)});
  });
  (Array.isArray(d.sleep) ? d.sleep : []).forEach(s => {
    const b = hcMs_(s.session_end_time); const dur = hcNum_(s.duration_seconds);
    if(b === null || dur === null) return;
    const sum = hcSleepStages_(s.stages, dur);
    out.sleep.push(Object.assign({date: hcKstDate_(b), start: hcKstIso_(b - dur * 1000), end: hcKstIso_(b), minHR: null,
      hcId: (s.metadata && s.metadata.id) || ('e' + b), source: hcOrigin_(s), receivedAt: receivedIso}, sum));
  });
  (Array.isArray(d.vo2_max) ? d.vo2_max : []).forEach(v => {
    const a = hcMs_(v.time), n = hcNum_(v.ml_per_kg_per_min);
    if(a === null || n === null) return;
    out.vitals.push({date: hcKstDate_(a), vo2max: hcR1_(n), source: hcOrigin_(v), receivedAt: receivedIso});
  });
  const acc = {}; // 날짜 → 분 → [합, 개수, 최저, 최고]
  (Array.isArray(d.heart_rate) ? d.heart_rate : []).forEach(h => {
    const a = hcMs_(h.time); const avg = hcNum_(h.avg !== undefined ? h.avg : h.bpm); const mn = hcNum_(h.min !== undefined ? h.min : h.bpm);
    const mx = hcNum_(h.max !== undefined ? h.max : h.bpm);
    if(a === null || avg === null) return;
    const dt = hcKstDate_(a), m = hcKstMinute_(a);
    const day = acc[dt] || (acc[dt] = {}); const c = day[m] || (day[m] = [0, 0, Infinity, -Infinity]);
    c[0] += avg; c[1]++; c[2] = Math.min(c[2], mn === null ? avg : mn); c[3] = Math.max(c[3], mx === null ? avg : mx);
  });
  Object.keys(acc).forEach(dt => { const o = {}; Object.keys(acc[dt]).forEach(m => { const c = acc[dt][m]; o[m] = [Math.round(c[0] / c[1]), Math.round(c[2]), Math.round(c[3])]; }); out.hr[dt] = o; });
  (Array.isArray(d.deleted) ? d.deleted : []).forEach(x => { if(x && x.id) out.deleted.push({type: String(x.type || ''), id: String(x.id)}); });
  out.other = hcParseOther_(d, receivedIso, winStart);
  return out;
}
/** 수면 단계(헬스 커넥트 번호: 1 깸·2 수면(구분 없음)·3 침대 밖·4 얕은·5 깊은·6 렘·7 누워서 깸·0 모름; 이름으로 와도 처리) → 분 */
function hcSleepStages_(stages, durSec){
  const raw = {}; let light = 0, deep = 0, rem = 0, awake = 0, asleep = 0;
  (Array.isArray(stages) ? stages : []).forEach(g => {
    const key = String(g.stage); const min = (hcNum_(g.duration_seconds) || 0) / 60;
    raw[key] = (raw[key] || 0) + min;
    const k = key.toUpperCase();
    if(k === '4' || k.indexOf('LIGHT') !== -1){ light += min; asleep += min; }
    else if(k === '5' || k.indexOf('DEEP') !== -1){ deep += min; asleep += min; }
    else if(k === '6' || k.indexOf('REM') !== -1){ rem += min; asleep += min; }
    else if(k === '1' || k === '3' || k === '7' || k.indexOf('AWAKE') !== -1 || k.indexOf('OUT_OF_BED') !== -1){ awake += min; }
    else { asleep += min; } // 2(구분 없는 수면)·0(모름)
  });
  const has = Object.keys(raw).length > 0;
  Object.keys(raw).forEach(k => { raw[k] = Math.round(raw[k]); });
  return {sleepMin: Math.round(has ? asleep : durSec / 60), lightMin: has ? Math.round(light) : null, deepMin: has ? Math.round(deep) : null,
    remMin: has ? Math.round(rem) : null, awakeMin: has ? Math.round(awake) : null, stages: has ? JSON.stringify(raw) : null};
}
/** [시작, 끝) 분마다 1분 평균 심박으로 구간별 분. hrDays = {날짜: {분: [평균, 최저]}}. 심박이 하나도 없으면 null. */
function hcZones_(hrDays, startMs, endMs){
  const z = {'105미만': 0, '체중조절': 0, '유산소': 0, '무산소': 0, '최대': 0, '심박없음': 0}; let any = false;
  for(let t = Math.floor(startMs / 60000) * 60000; t < endMs; t += 60000){
    const v = (hrDays[hcKstDate_(t)] || {})[hcKstMinute_(t)];
    if(!v){ z['심박없음']++; continue; }
    any = true; const b = v[0];
    if(b < HC_HR_ZONES_[0]) z['105미만']++; else if(b < HC_HR_ZONES_[1]) z['체중조절']++; else if(b < HC_HR_ZONES_[2]) z['유산소']++; else if(b < HC_HR_ZONES_[3]) z['무산소']++; else z['최대']++;
  }
  return any ? z : null;
}
/** 운동 시간 동안 1분 심박의 평균(분 평균들의 평균)·최고(분 최고, 옛 줄은 분 평균). 심박이 없으면 null. 헬스 커넥트 운동 기록엔 평균·최고 심박이 안 와서(2026-12-08 확인) 이걸로 채움. */
function hcHrStats_(hrDays, startMs, endMs){
  let sum = 0, n = 0, mx = null;
  for(let t = Math.floor(startMs / 60000) * 60000; t < endMs; t += 60000){
    const v = (hrDays[hcKstDate_(t)] || {})[hcKstMinute_(t)];
    if(!v) continue;
    sum += v[0]; n++; const top = v[2] !== undefined ? v[2] : v[0]; if(mx === null || top > mx) mx = top;
  }
  return n ? {avg: Math.round(sum / n), max: mx, minutes: n} : null;
}
function hcMinHr_(hrDays, startMs, endMs){
  let mn = null;
  for(let t = Math.floor(startMs / 60000) * 60000; t < endMs; t += 60000){
    const v = (hrDays[hcKstDate_(t)] || {})[hcKstMinute_(t)];
    if(v && (mn === null || v[1] < mn)) mn = v[1];
  }
  return mn;
}
/**
 * 운동 칼로리 채택값 — 분석 스킬 calc.py exercise_kcal과 같은 규칙(워치값 없음):
 * 상한 = min(체중 × MET상한 × 시간, 같은 종류 과거 분당 칼로리 최대 × 분). 근거가 하나도 없으면 null(확인안됨).
 * 입력 {weightKg, minutes, met:[낮음,높음]|null, histPerMin:[...]} → {kcal, basis}
 */
function hcKcal_(inp){
  const w = hcNum_(inp.weightKg), mins = hcNum_(inp.minutes);
  if(!mins || mins <= 0) return {kcal: null, basis: '운동 시간 없음'};
  const uppers = [], basis = [];
  if(w && inp.met){ const hi = w * inp.met[1] * mins / 60; uppers.push(hi); basis.push('MET ' + inp.met[1] + '×' + w + 'kg×' + Math.round(mins / 60 * 100) / 100 + 'h=' + Math.round(hi)); }
  const hist = (inp.histPerMin || []).map(hcNum_).filter(x => x && x > 0);
  if(hist.length){ const mx = Math.max.apply(null, hist); uppers.push(mx * mins); basis.push('이력 최대 분당 ' + Math.round(mx * 100) / 100 + '×' + hcR1_(mins) + '분=' + Math.round(mx * mins)); }
  if(!uppers.length) return {kcal: null, basis: 'MET·이력 근거 없음(확인안됨)'};
  return {kcal: Math.round(Math.min.apply(null, uppers)), basis: basis.join(' / ')};
}
function hcExistingKind_(w){ // 기존 Workouts 행 → 비교용 종류
  if(/골프/.test(String(w.name || ''))) return 'golf';
  return String(w.part || '').trim() === '유산소' ? 'cardio' : 'strength';
}
/**
 * 비교표(순수). existingSteps/hcSteps: {날짜: 걸음}, existingW/hcW: 운동 행 배열(날짜·이름·종류·분·km·평균심박), from~to 날짜(포함).
 * 운동 짝: 같은 날짜 + 같은 종류(유산소·근력·골프) 안에서 거리 차 0.15km 이내를 먼저(2027-01-01c — 쉬었다 걸은 걷기는 시간이 크게 달라 엉뚱한 짝이 됨),
 *  나머지는 운동 시간이 가장 가까운 것끼리(기존 시트엔 시작 시각이 없어 시간대 겹침은 못 씀).
 */
function hcCompare_(existingSteps, hcSteps, existingW, hcW, from, to, todayStr){
  const dates = []; for(let t = hcMs_(from + 'T00:00:00Z'); t !== null && hcKstDate_(t - HC_KST_MS_) <= to; t += 86400000) dates.push(new Date(t).toISOString().slice(0, 10));
  const pct = (a, b) => Math.round((b - a) / a * 1000) / 10;
  const stepRows = [], diffs = [];
  dates.forEach(dt => {
    const a = hcNum_(existingSteps[dt]), b = hcNum_(hcSteps[dt]);
    const both = a !== null && b !== null && a > 0;
    if(both) diffs.push(pct(a, b));
    stepRows.push([dt, a !== null ? a : '기존 미기록', b !== null ? b : 'HC 미수신', both ? b - a : '', both ? pct(a, b) : '']);
  });
  const inRange = r => r.date >= from && r.date <= to;
  const ex = existingW.filter(inRange), hc = hcW.filter(inRange);
  const wRows = []; const tDiff = [], kDiff = [], hDiff = []; let paired = 0, onlyEx = 0, onlyHc = 0;
  const groups = {};
  ex.forEach(r => { const k = r.date + '|' + r.kind; (groups[k] = groups[k] || {ex: [], hc: []}).ex.push(r); });
  hc.forEach(r => { const k = r.date + '|' + r.kind; (groups[k] = groups[k] || {ex: [], hc: []}).hc.push(r); });
  Object.keys(groups).sort().forEach(k => {
    const g = groups[k]; const used = {};
    const pairs = [];
    g.ex.forEach((e, i) => g.hc.forEach((h, j) => {
      const ka = hcNum_(e.distanceKm), kb = hcNum_(h.distanceKm), km = ka && kb ? Math.abs(ka - kb) : null, near = km !== null && km <= HC_AUTO_KM_GAP_ + 1e-9;
      pairs.push([near ? km : Math.abs((hcNum_(e.durationMin) || 0) - (hcNum_(h.durationMin) || 0)), i, j, near ? 0 : 1]);
    }));
    pairs.sort((x, y) => x[3] - y[3] || x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
    const exUsed = {}, hcUsed = {};
    pairs.forEach(p => { if(exUsed[p[1]] || hcUsed[p[2]]) return; exUsed[p[1]] = true; hcUsed[p[2]] = true; used[p[1]] = p[2]; });
    const d = k.split('|')[0];
    g.ex.forEach((e, i) => {
      if(used[i] === undefined){ onlyEx++; wRows.push([d, e.name, '', '', '', '', '기존만']); return; }
      const h = g.hc[used[i]]; paired++;
      const dif = (x, y, r) => (hcNum_(x) !== null && hcNum_(y) !== null) ? Math.round((hcNum_(y) - hcNum_(x)) * r) / r : '';
      const t = dif(e.durationMin, h.durationMin, 10), km = dif(e.distanceKm, h.distanceKm, 100), hr = dif(e.avgHR, h.avgHR, 1);
      if(t !== '') tDiff.push(t); if(km !== '') kDiff.push(km); if(hr !== '') hDiff.push(hr);
      wRows.push([d, e.name, h.name, t, km, hr, '']);
    });
    g.hc.forEach((h, j) => { if(!Object.keys(used).some(i => used[i] === j)){ onlyHc++; wRows.push([d, '', h.name, '', '', '', 'HC만']); } });
  });
  const avg = a => a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length * 10) / 10 : '';
  const days = Math.round((hcMs_((todayStr || to) + 'T00:00:00Z') - hcMs_(from + 'T00:00:00Z')) / 86400000);
  const summary = [
    ['비교 시작일', from], ['경과 주', Math.round(Math.max(0, days) / 7 * 10) / 10],
    ['걸음 비교 일수', diffs.length], ['걸음 평균 차이%', avg(diffs)], ['걸음 최대 차이%', diffs.length ? diffs.reduce((m, x) => Math.abs(x) > Math.abs(m) ? x : m, 0) : ''],
    ['운동 짝 맞은 건수', paired], ['짝 없는 건수(기존만)', onlyEx], ['짝 없는 건수(HC만)', onlyHc],
    ['시간 평균 차이(분)', avg(tDiff)], ['거리 평균 차이(km)', kDiff.length ? Math.round(kDiff.reduce((s, x) => s + x, 0) / kDiff.length * 100) / 100 : ''], ['평균심박 평균 차이', avg(hDiff)]
  ];
  return {summary: summary, steps: stepRows, workouts: wRows};
}

/* ---------- 시트·Drive ---------- */
function hcSheet_(ss, def){
  let sh = ss.getSheetByName(def.name);
  if(!sh){
    sh = ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols]);
    def.cols.forEach((c, i) => { if(HC_TEXT_COLS_.indexOf(c) !== -1) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat('@'); });
    sh.setFrozenRows(1);
  }
  return sh;
}
function hcCell_(v){
  if(Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd');
  return v;
}
function hcRead_(ss, def){
  const sh = hcSheet_(ss, def);
  const values = sh.getDataRange().getValues();
  const header = values[0] || def.cols;
  return {sh: sh, header: header, rows: values.slice(1).filter(r => r[0] !== '' && r[0] !== null).map(r => { const o = {}; header.forEach((h, i) => { o[h] = hcCell_(r[i]); }); return o; })};
}
function hcWriteAll_(t, def, rows){
  const sh = t.sh; const n = sh.getLastRow();
  if(n > 1) sh.getRange(2, 1, n - 1, Math.max(sh.getLastColumn(), def.cols.length)).clearContent();
  if(!rows.length) return;
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.start || '').localeCompare(String(b.start || '')));
  sh.getRange(2, 1, rows.length, def.cols.length).setValues(rows.map(r => def.cols.map(c => (r[c] === null || r[c] === undefined) ? '' : r[c])));
}
function hcUpsert_(ss, def, incoming, removeIds){
  if(!incoming.length && !(removeIds && removeIds.length)) return 0;
  const t = hcRead_(ss, def);
  const map = {}; t.rows.forEach(r => { map[String(r[def.key])] = r; });
  incoming.forEach(r => { const k = String(r[def.key]); const old = map[k]; map[k] = old ? Object.assign({}, old, r, hcKeep_(old, r)) : r; });
  (removeIds || []).forEach(id => { delete map[id]; });
  hcWriteAll_(t, def, Object.keys(map).map(k => map[k]));
  return incoming.length;
}
function hcKeep_(old, r){ // 새로 받은 행에 비어 있는 계산 칸(구간·칼로리·최저심박)은 이미 계산된 값 유지
  const keep = {};
  ['hrZoneMin', 'adoptedKcal', 'kcalBasis', 'minHR'].forEach(c => { if((r[c] === null || r[c] === undefined || r[c] === '') && old[c] !== '' && old[c] !== undefined) keep[c] = old[c]; });
  // HC_Other의 날짜 합계(고유번호 없음, hcId = 종류|시각): 같은 날 더 작은 값(잘린 날)이 와도 큰 값 유지(2026-12-08e)
  if(String(r.hcId || '').indexOf('|') !== -1 && r.value !== undefined && hcNum_(old.value) !== null && hcNum_(r.value) !== null && hcNum_(old.value) >= hcNum_(r.value)){
    keep.value = old.value; keep.detail = old.detail; keep.end = old.end; keep.time = old.time;
  }
  // HC_Steps: 이미 앱 하루 기록(삼성 헬스 등) 값이 있는 날에 순위가 낮은 값(해상도 '일일'의 겹친 합계)이 오면 기존 값 유지(2026-12-09)
  if(r.steps !== undefined && r.hcId === undefined && old.source !== undefined && hcStepsRank_(String(old.source)) > hcStepsRank_(String(r.source || ''))){
    keep.steps = old.steps; keep.source = old.source;
    if(old.receivedAt) keep.receivedAt = old.receivedAt; // 2026-12-21b: 값이 안 바뀌면 받은 시각도 그대로(집계 중단 판정)
  }
  return keep;
}
function hcMergeHr_(ss, hrByDate, def){ // def: HC_HR(기본) 또는 HC_StepMin — 날짜별 JSON에 덧씀
  const dates = Object.keys(hrByDate); if(!dates.length) return 0;
  const sh = hcSheet_(ss, def || HC_SHEETS_.hr);
  const last = sh.getLastRow();
  const col = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => hcCell_(r[0])) : [];
  const now = hcKstIso_(Date.now()); let n = 0;
  dates.forEach(dt => {
    const i = col.indexOf(dt);
    let cur = {};
    if(i !== -1){ try{ cur = JSON.parse(sh.getRange(i + 2, 2).getValue() || '{}'); }catch(e){ cur = {}; } }
    Object.keys(hrByDate[dt]).forEach(m => { cur[m] = hrByDate[dt][m]; n++; });
    const row = [dt, JSON.stringify(cur), now];
    if(i !== -1) sh.getRange(i + 2, 1, 1, 3).setValues([row]);
    else { sh.appendRow(row); col.push(dt); }
  });
  return n;
}
function hcHrDays_(ss, dates, def){
  const out = {}; if(!dates.length) return out;
  const sh = hcSheet_(ss, def || HC_SHEETS_.hr); const last = sh.getLastRow(); if(last < 2) return out;
  const values = sh.getRange(2, 1, last - 1, 2).getValues();
  values.forEach(r => { const dt = hcCell_(r[0]); if(dates.indexOf(dt) !== -1){ try{ out[dt] = JSON.parse(r[1] || '{}'); }catch(e){} } });
  return out;
}
function hcRawFolder_(){
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('HC_RAW_FOLDER_ID');
  if(id){ try{ const f = DriveApp.getFolderById(id); if(!f.isTrashed()) return f; }catch(e){} }
  let parent = null;
  try{ const it = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getParents(); if(it.hasNext()) parent = it.next(); }catch(e){}
  const folder = parent ? parent.createFolder(HC_RAW_FOLDER_NAME_) : DriveApp.createFolder(HC_RAW_FOLDER_NAME_);
  props.setProperty('HC_RAW_FOLDER_ID', folder.getId());
  return folder;
}
function hcKey_(){
  const props = PropertiesService.getScriptProperties();
  let k = props.getProperty('HC_WEBHOOK_KEY');
  if(!k){ k = Utilities.getUuid().replace(/-/g, '') .slice(0, 24); props.setProperty('HC_WEBHOOK_KEY', k); }
  return k;
}
function hcStatLoad_(){ try{ return JSON.parse(PropertiesService.getScriptProperties().getProperty('HC_STAT') || '{}') || {}; }catch(e){ return {}; } }
function hcStatSave_(st){ try{ PropertiesService.getScriptProperties().setProperty('HC_STAT', JSON.stringify(st)); }catch(e){ Logger.log('HC_STAT 저장 실패: ' + e); } }

/* [2026-12-21b] 워치 수신 끊김 알림 — 마지막 수신(HC_STAT.lastRecv)이 12시간 넘게 그대로면 텔레그램 1번, 다시 들어오면 1번.
 * HC_STALE_ALERTED(알린 시점의 lastRecv)가 있는 동안은 반복하지 않는다. HC_COMPARE_START가 없으면(받은 적 없음) 검사 안 함. */
const HC_STALE_HOURS_ = 12, HC_STALE_EVERY_MIN_ = 30, HC_PARTIAL_HOUR_ = 21, HC_PARTIAL_KEEP_DAYS_ = 60;
function hcStaleCheck_(ss, nowMs){
  const props = PropertiesService.getScriptProperties();
  if(!props.getProperty('HC_COMPARE_START')) return null;
  const prev = Number(props.getProperty('HC_STALE_CHECK_MS') || 0);
  if(nowMs - prev < HC_STALE_EVERY_MIN_ * 60000 - 30000) return null;
  props.setProperty('HC_STALE_CHECK_MS', String(nowMs));
  try{ hcPartialSave_(ss, nowMs); }catch(pErr){ Logger.log('집계 중단 날짜 갱신 실패: ' + pErr); }
  const last = hcStatLoad_().lastRecv, lastMs = hcMs_(last);
  if(lastMs === null) return null;
  const stale = nowMs - lastMs > HC_STALE_HOURS_ * 3600000;
  const alerted = props.getProperty('HC_STALE_ALERTED');
  const when = String(last).slice(5, 16).replace('T', ' ').replace('-', '/');
  if(stale && !alerted){
    sendTelegramMessage_(`⌚ <b>워치 기록이 안 들어와요</b>\n마지막 수신: ${when} (${HC_STALE_HOURS_}시간 넘음)\n폰에서 HC Webhook 앱을 한 번 열어 주세요.`);
    props.setProperty('HC_STALE_ALERTED', String(last));
    return 'alert';
  }
  if(!stale && alerted){
    sendTelegramMessage_(`⌚ <b>워치 기록을 다시 받는 중이에요</b>\n마지막 수신: ${when}`);
    props.deleteProperty('HC_STALE_ALERTED');
    return 'recover';
  }
  return null;
}
/** (순수) 하루가 끝나기 전 값에서 멈춘 날 = 그 날짜 HC_Steps를 마지막으로 받은 시각이 그날 21시 이전. {날짜: 걸음} — 앱은 저장된 걸음이 이 값과 같을 때만 '집계 중단'(직접 고친 값은 제외하지 않음). */
function hcPartialSteps_(rows, todayStr){
  const from = dsDateMinus_(todayStr, HC_PARTIAL_KEEP_DAYS_), out = {};
  rows.forEach(r => {
    const d = String(r.date).slice(0, 10), recv = hcMs_(r.receivedAt), n = hcNum_(r.steps);
    if(d < from || d >= todayStr || recv === null || n === null || hcStepsRank_(String(r.source || '')) < 1) return;
    if(recv < hcMs_(d + 'T' + HC_PARTIAL_HOUR_ + ':00:00+09:00')) out[d] = Math.round(n);
  });
  return out;
}
function hcPartialSave_(ss, nowMs){
  const v = JSON.stringify(hcPartialSteps_(hcRead_(ss, HC_SHEETS_.steps).rows, hcKstDate_(nowMs)));
  const props = PropertiesService.getScriptProperties();
  if(props.getProperty('HC_PARTIAL_STEPS') !== v) props.setProperty('HC_PARTIAL_STEPS', v);
}
/** 앱 전체 조회 응답용 — 받은 적 없으면 null. */
function hcWatchInfo_(){
  const props = PropertiesService.getScriptProperties();
  if(!props.getProperty('HC_COMPARE_START')) return null;
  let partial = {}; try{ partial = JSON.parse(props.getProperty('HC_PARTIAL_STEPS') || '{}') || {}; }catch(e){}
  return {lastRecv: hcStatLoad_().lastRecv || null, partialSteps: partial};
}

/** 받은 본문 1개를 새 탭에 반영(원본 다시 계산 ?hcReplay=1도 이 함수를 씀). */
function hcApply_(ss, d, receivedIso){
  const p = hcParse_(d, receivedIso);
  const delW = p.deleted.filter(x => x.type === 'exercise').map(x => x.id), delS = p.deleted.filter(x => x.type === 'sleep').map(x => x.id);
  hcUpsert_(ss, HC_SHEETS_.steps, p.steps);
  hcUpsert_(ss, HC_SHEETS_.vitals, p.vitals);
  hcUpsert_(ss, HC_SHEETS_.workouts, p.workouts, delW);
  hcUpsert_(ss, HC_SHEETS_.sleep, p.sleep, delS);
  hcUpsert_(ss, HC_SHEETS_.other, p.other, p.deleted.filter(x => x.type !== 'exercise' && x.type !== 'sleep').map(x => x.id));
  if(p.steps.length || p.other.some(r => r.type === 'distance')) hcWriteSteps_(ss, p.steps.map(r => r.date).concat(p.other.filter(r => r.type === 'distance').map(r => r.date)));
  const hrN = hcMergeHr_(ss, p.hr);
  hcMergeHr_(ss, p.stepMin, HC_SHEETS_.stepMin);
  const touched = {}; Object.keys(p.hr).forEach(x => { touched[x] = 1; }); p.workouts.concat(p.sleep).forEach(r => { touched[r.date] = 1; });
  if(Object.keys(touched).length) hcFill_(ss, Object.keys(touched));
  if(p.sleep.length || delS.length || hrN){ try{ insSaveNights_(ss); }catch(nErr){ Logger.log('밤별 수면 요약 실패: ' + nErr); } } // 2026-12-09c: 앱 근력 추천일용
  if(p.steps.length || p.workouts.length || p.sleep.length || hrN){
    const props = PropertiesService.getScriptProperties();
    if(!props.getProperty('HC_COMPARE_START')) props.setProperty('HC_COMPARE_START', hcKstDate_(Date.now()));
  }
  return {steps: p.steps.length, exercise: p.workouts.length, sleep: p.sleep.length, vo2: p.vitals.length, hrMin: hrN, deleted: p.deleted.length, skippedSteps: p.skippedSteps, other: p.other.length};
}
/** 2026-12-08f 걸음 먼저 전환(정희님 "가"): HC 하루 걸음을 기존 Steps 시트에 updatedAt과 함께 덮어쓰기 — 채팅 걸음 입력 없이 앱·분석이 바로 씀.
 *  km·kcal·floors는 손대지 않음(keepCols). 2026-12-08g: 헬스 커넥트 '거리'는 삼성 헬스가 운동 기록에만 적어 하루 전체 거리가 아님(12/7: 걷기 두 번 합만) →
 *  km에 쓰지 않고, 08f가 이미 적은 km(= 그날 HC 거리와 같은 값)만 지움. 잘린 날은 HC_Steps에 없으므로 쓰지 않음. */
// 2026-12-08h: 멈춤 — 헬스 커넥트 하루 걸음 합계가 삼성 헬스 화면보다 훨씬 큼(정희님 캡처 12/7·12/8 — 화면이 HC의 6할 정도) → 원인 확인 전까지 Steps 시트에 쓰지 않음(HC_Steps 비교만). 다시 켜려면 true.
// 2026-12-09b: 다시 켬(정희님 확인 — 12/7·12/8 삼성 헬스 하루 기록이 화면 최종값과 같음). 겹친 '일일' 합계(source healthconnect)는 Steps에 쓰지 않고 앱 하루 기록만.
const HC_WRITE_STEPS_ = true;
function hcWriteSteps_(ss, dates){
  if(!HC_WRITE_STEPS_) return;
  const want = {}; dates.forEach(d => { want[d] = 1; });
  const steps = hcRead_(ss, HC_SHEETS_.steps).rows.filter(r => want[r.date] && hcStepsRank_(String(r.source || '')) > 0);
  const dist = hcRead_(ss, HC_SHEETS_.other).rows.filter(r => r.type === 'distance' && want[r.date]);
  let cur = []; try{ cur = readSheet_(ss, SHEETS.steps).filter(r => want[String(r.date).slice(0, 10)]); }catch(e){}
  const recs = hcStepsRecords_(steps, dist, cur, hcKstIso_(Date.now()));
  if(recs.length) upsertSheet_(ss, SHEETS.steps, recs, null, ['km', 'kcal', 'floors'], ['updatedAt']); // 2026-12-31-d: 걸음 수가 그대로면 수정 시각도 그대로(재전송 때마다 새 기록처럼 보여 앱에서 지우거나 고친 값이 되돌아가지 않게)
}
/** (순수) HC_Steps 줄 → Steps 레코드. km은 보내지 않아 시트 값 유지, 단 시트 km이 그날 HC 거리(소수 둘째 자리)와 같으면 08f가 잘못 적은 값이라 null로 지움. */
function hcStepsRecords_(stepRows, distRows, curRows, nowIso){
  const km = {}; distRows.forEach(r => { const v = hcNum_(r.value); if(v !== null) (km[r.date] = km[r.date] || []).push(Math.round(v * 100) / 100); });
  const curKm = {}; (curRows || []).forEach(r => { curKm[String(r.date).slice(0, 10)] = hcNum_(r.km); });
  return stepRows.filter(r => hcNum_(r.steps) !== null).map(r => {
    const rec = {date: r.date, steps: Math.round(hcNum_(r.steps)), updatedAt: nowIso};
    const ck = curKm[r.date];
    if(ck !== null && ck !== undefined && (km[r.date] || []).indexOf(Math.round(ck * 100) / 100) !== -1) rec.km = null;
    return rec;
  });
}
/** 워치 운동 1건을 minutes분 했을 때의 채택 칼로리(속도별 MET·같은 종류 최근 90일 분당 이력) */
function hcWorkoutKcal_(r, minutes, weightKg, hist){
  const kmh = (hcNum_(r.distanceKm) && minutes) ? hcNum_(r.distanceKm) / (minutes / 60) : null;
  const ty = String(r.hcType);
  const met = (ty === '79' || (ty === '57' && (kmh === null || kmh < 6.4))) ? hcWalkMet_(kmh) : (r.kind === 'strength' ? HC_MET_STRENGTH_ : null);
  const from = new Date(hcMs_(r.date + 'T00:00:00Z') - 90 * 86400000).toISOString().slice(0, 10);
  const walkLike = /걷기|산책|워킹|러닝머신|트레드밀/;
  const histPerMin = hist.filter(h => String(h.date).slice(0, 10) >= from && String(h.date).slice(0, 10) <= r.date && hcExistingKind_(h) === r.kind
      && ((ty !== '79' && ty !== '57') || walkLike.test(String(h.name || ''))))
    .map(h => (hcNum_(h.calories) && hcNum_(h.durationMin)) ? hcNum_(h.calories) / hcNum_(h.durationMin) : null).filter(x => x);
  return hcKcal_({weightKg: weightKg, minutes: minutes, met: met, histPerMin: histPerMin});
}
/** 해당 날짜(와 전날)의 운동·수면에 심박 구간·칼로리·수면 최저심박을 채운다(심박이 늦게 와도 하루 1번 정리 때 다시 채움). */
function hcFill_(ss, dates){
  const want = {}; dates.forEach(dt => { want[dt] = 1; const p = new Date(hcMs_(dt + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10); want[p] = 1; });
  const tw = hcRead_(ss, HC_SHEETS_.workouts), ts = hcRead_(ss, HC_SHEETS_.sleep);
  const ws = tw.rows.filter(r => want[r.date]), sl = ts.rows.filter(r => want[r.date]);
  if(!ws.length && !sl.length) return;
  const hrDates = {}; ws.concat(sl).forEach(r => { const a = hcMs_(r.start); hrDates[r.date] = 1; if(a !== null) hrDates[hcKstDate_(a)] = 1; });
  const hrDays = hcHrDays_(ss, Object.keys(hrDates));
  let inbody = [], hist = [];
  if(ws.length){
    try{ inbody = readSheet_(ss, SHEETS.inbody).filter(r => hcNum_(r.weight) && !(r.exclude === true || String(r.exclude).toUpperCase() === 'TRUE')); }catch(e){}
    try{ hist = readSheet_(ss, SHEETS.workouts); }catch(e){}
  }
  ws.forEach(r => {
    const a = hcMs_(r.start), b = hcMs_(r.end);
    if(a !== null && b !== null){
      const z = hcZones_(hrDays, a, b); if(z) r.hrZoneMin = JSON.stringify(z);
      if(r.avgHR === '' || r.avgHR === null || r.avgHR === undefined){ const hs = hcHrStats_(hrDays, a, b); if(hs){ r.avgHR = hs.avg; r.maxHR = hs.max; } }
    }
    const wRow = inbody.filter(x => String(x.date).slice(0, 10) <= r.date).sort((x, y) => String(x.date).localeCompare(String(y.date))).pop();
    const k = hcWorkoutKcal_(r, hcNum_(r.durationMin), wRow ? hcNum_(wRow.weight) : null, hist);
    r.adoptedKcal = k.kcal; r.kcalBasis = k.basis;
  });
  sl.forEach(r => { const a = hcMs_(r.start), b = hcMs_(r.end); if(a !== null && b !== null){ const m = hcMinHr_(hrDays, a, b); if(m !== null) r.minHR = m; } });
  if(ws.length) hcWriteAll_(tw, HC_SHEETS_.workouts, tw.rows);
  if(sl.length) hcWriteAll_(ts, HC_SHEETS_.sleep, ts.rows);
}

/** doPost 맨 앞에서 ?hc=1 이면 여기로(앱 동기화·APP_POST_MS와 섞지 않음). */
function hcHandlePost_(e){
  const json = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  const nowIso = hcKstIso_(Date.now());
  const st = hcStatLoad_();
  const today = hcKstDate_(Date.now());
  if(st.d !== today){ st.d = today; st.n = 0; st.bytes = 0; }
  const k = e && e.parameter && e.parameter.k;
  if(!k || k !== PropertiesService.getScriptProperties().getProperty('HC_WEBHOOK_KEY')){
    st.rejected = (st.rejected || 0) + 1; st.rejectedAt = nowIso; hcStatSave_(st);
    return json({ok: false, error: 'key'});
  }
  const body = (e.postData && e.postData.contents) || '';
  let file = null;
  try{ file = hcRawFolder_().createFile('hc-' + nowIso.slice(0, 19).replace(/[-:]/g, '').replace('T', '-') + '-' + Math.floor(Math.random() * 1000) + '.json', body, 'application/json'); }
  catch(fErr){ st.lastError = '원본 저장 실패: ' + String(fErr).slice(0, 200); st.lastErrorAt = nowIso; }
  const lock = LockService.getScriptLock(); let locked = false;
  try{
    locked = lock.tryLock(25000);
    const d = JSON.parse(body);
    const r = hcApply_(SpreadsheetApp.getActiveSpreadsheet(), d, nowIso);
    r.types = Object.keys(d).filter(key => Array.isArray(d[key]) && d[key].length).join(','); // 실제로 온 데이터 종류(심박이 빠졌는지·안 받기로 한 종류가 오는지 확인용)
    st.last = r; st.lastOkAt = nowIso; st.skippedSteps = (st.skippedSteps || 0) + r.skippedSteps;
    // 2026-12-27a: 유산소 자동 등록 — 잠금을 잡았을 때만(못 잡으면 다음 15분 전송 때 HC_Workouts에서 다시 봄). 실패해도 수신은 성공.
    if(locked){ try{ hcRegisterCardio_(SpreadsheetApp.getActiveSpreadsheet(), Date.now()); }catch(rgErr){ st.lastError = '자동 등록 실패: ' + String(rgErr).slice(0, 280); st.lastErrorAt = nowIso; } }
  }catch(err){
    st.lastError = String(err).slice(0, 300); st.lastErrorAt = nowIso;
    try{ if(file) file.setDescription('정리 실패: ' + String(err).slice(0, 400)); }catch(dErr){}
  }finally{ if(locked) try{ lock.releaseLock(); }catch(lErr){} }
  st.lastRecv = nowIso; st.n = (st.n || 0) + 1; st.bytes = (st.bytes || 0) + body.length;
  hcStatSave_(st);
  return json({ok: true});
}

/* [2026-12-27a] 워치 유산소 자동 등록(정희님 요청, 4주 비교를 기다리지 않음) — HC_Workouts → Workouts.
 *  대상: 12/27 이후 유산소·골프 중 30분 이상 또는 3km 이상. 걷기·러닝머신은 평균 4.0km/h 이상 또는 분당 100보 이상도 필요. 근력은 등록 안 함.
 *  칼로리: adoptedKcal, 골프만 3.5MET × 최근 체중 × 시간(워치 값·이력은 크게 나옴).
 *  중복: 같은 날·같은 종류에서 거리 차 0.15km 이내(거리가 없으면 시간 차 7분 이내)면 이미 있는 것. 기존 줄 하나는 워치 기록 하나에만 짝.
 *  한 번 처리한 hcId는 속성 HC_AUTO_REG에 남겨, 앱에서 지우거나 고친 기록을 다시 만들지 않는다. 과거 기록은 건드리지 않는다. */
const HC_AUTO_FROM_ = '2026-12-27', HC_AUTO_DAYS_ = 3, HC_AUTO_KEEP_DAYS_ = 14, HC_AUTO_MARK_ = '워치 자동 등록';
const HC_AUTO_KM_GAP_ = 0.15, HC_AUTO_MIN_GAP_ = 7, HC_AUTO_GOLF_MET_ = 3.5;
function hcAutoKind_(w){ // Workouts 행 → 'golf' | 'cardio' | ''
  if(/골프/.test(String(w.name || ''))) return 'golf';
  return String(w.part || '').trim() === '유산소' ? 'cardio' : '';
}
function hcAutoKm_(w){
  const v = hcNum_(w.distanceKm); if(v !== null && v > 0) return v;
  const m = String(w.name || '').match(/(\d+(?:\.\d+)?)\s*km/i); return m ? Number(m[1]) : null;
}
function hcSameSession_(a, b){
  const ka = hcAutoKm_(a), kb = hcAutoKm_(b);
  if(ka !== null && kb !== null) return Math.abs(ka - kb) <= HC_AUTO_KM_GAP_ + 1e-9;
  const da = hcNum_(a.durationMin), db = hcNum_(b.durationMin);
  if(da !== null && db !== null) return Math.abs(da - db) <= HC_AUTO_MIN_GAP_;
  return true; // 견줄 칸이 없으면 같은 것으로 봄(두 줄보다 안 적는 쪽)
}
function hcSessionGap_(a, b){
  const ka = hcAutoKm_(a), kb = hcAutoKm_(b);
  if(ka !== null && kb !== null) return Math.abs(ka - kb);
  return Math.abs((hcNum_(a.durationMin) || 0) - (hcNum_(b.durationMin) || 0));
}
function hcAutoTarget_(h){
  if(h.kind !== 'cardio' && h.kind !== 'golf') return false;
  const dur = hcNum_(h.activeMin) || hcNum_(h.durationMin), km = hcNum_(h.distanceKm), steps = hcNum_(h.steps);
  if(!((dur !== null && dur >= 30) || (km !== null && km >= 3))) return false;
  const ty = String(h.hcType);
  if(ty !== '79' && ty !== '57') return true;
  if(!dur) return false;
  return hcWalkPass_(dur, km, steps);
}
/** 걷기·러닝머신 3km 이상인데 속도 미달 → 임의로 적지 않고 알림 대상 */
function hcAutoHeld_(h){
  const ty = String(h.hcType), km = hcNum_(h.distanceKm);
  return (ty === '79' || ty === '57') && km !== null && km >= 3 && !hcAutoTarget_(h);
}
function hcAutoName_(h){
  if(h.kind === 'golf') return '골프 연습';
  const km = hcNum_(h.distanceKm), ty = String(h.hcType);
  const base = ty === '79' ? '걷기' : (ty === '57' ? '러닝머신' : hcTypeInfo_(ty).name);
  return km ? base + ' ' + (Math.round(km * 100) / 100).toFixed(2) + 'km' : base;
}
function hcAutoRecord_(h, weightKg, nowIso){
  const act = hcNum_(h.activeMin), dur = act || hcNum_(h.durationMin), km = hcNum_(h.distanceKm), hr = hcNum_(h.avgHR), steps = hcNum_(h.steps);
  let kcal = hcNum_(h.adoptedKcal);
  if(h.kind === 'golf') kcal = (weightKg && dur) ? Math.round(HC_AUTO_GOLF_MET_ * weightKg * dur / 60) : null;
  return {date: h.date, name: hcAutoName_(h), part: '유산소', calories: kcal, avgHR: hr, durationMin: dur,
    distanceKm: km === null ? null : Math.round(km * 100) / 100, treadmillSteps: String(h.hcType) === '57' ? steps : null,
    note: HC_AUTO_MARK_ + ' · ' + String(h.start || '').slice(11, 16) + ' 시작' + (act ? ' · 걸은 시간 ' + Math.round(act) + '분으로 계산(전체 ' + Math.round(hcNum_(h.durationMin)) + '분, 폰 걸음 기록)' : '') + ' · hcId ' + h.hcId, updatedAt: nowIso};
}
/** (순수) 무엇을 새로 적을지. reg = {hcId:[날짜, 이름]}, weightOn(날짜) = 그날까지 최근 체중, deleted = 삭제 표시 {키:시각} */
function hcAutoPlan_(hcRows, existing, reg, weightOn, deleted, nowIso){
  const claims = Object.assign({}, reg), inserts = [];
  const day = v => String(v || '').slice(0, 10), key = (d, n) => d + '|' + String(n || '').trim();
  const taken = {}; Object.keys(claims).forEach(id => { taken[key(claims[id][0], claims[id][1])] = true; });
  const todo = hcRows.filter(h => h.hcId && !claims[h.hcId] && hcAutoTarget_(h)).sort((a, b) => String(a.start).localeCompare(String(b.start)));
  todo.forEach(h => { // 먼저 note에 같은 hcId가 있는 줄
    const e = existing.filter(x => String(x.note || '').indexOf(String(h.hcId)) !== -1)[0];
    if(e){ claims[h.hcId] = [day(e.date), e.name]; taken[key(day(e.date), e.name)] = true; }
  });
  todo.filter(h => !claims[h.hcId]).forEach(h => {
    const hit = existing.filter(x => day(x.date) === h.date && hcAutoKind_(x) === h.kind && !taken[key(h.date, x.name)] && hcSameSession_(x, h))
      .sort((a, b) => hcSessionGap_(a, h) - hcSessionGap_(b, h))[0];
    if(hit){ claims[h.hcId] = [h.date, hit.name]; taken[key(h.date, hit.name)] = true; return; }
    const rec = hcAutoRecord_(h, weightOn(h.date), nowIso);
    const used = n => !!deleted['k:' + key(h.date, n)] || existing.concat(inserts).some(x => key(day(x.date), x.name) === key(h.date, n));
    const base = rec.name; for(let i = 2; used(rec.name); i++) rec.name = base + ' (' + i + ')'; // 같은 날 같은 이름은 덮어쓰기가 되므로
    inserts.push(rec); claims[h.hcId] = [h.date, rec.name]; taken[key(h.date, rec.name)] = true;
  });
  // 판정 보류: 이미 적힌 운동(같은 hcId·같은 거리)이면 알리지 않고 처리한 것으로 남김
  const holds = [];
  hcRows.filter(h => h.hcId && !claims[h.hcId] && hcAutoHeld_(h)).forEach(h => {
    const e = existing.filter(x => String(x.note || '').indexOf(String(h.hcId)) !== -1)[0]
      || existing.filter(x => day(x.date) === h.date && hcAutoKind_(x) === h.kind && !taken[key(h.date, x.name)] && hcSameSession_(x, h))[0];
    if(e){ claims[h.hcId] = [day(e.date), e.name]; taken[key(day(e.date), e.name)] = true; }
    else holds.push(h);
  });
  return {inserts: inserts, claims: claims, holds: holds};
}
function hcHoldText_(h){
  const dur = hcNum_(h.activeMin) || hcNum_(h.durationMin), km = hcNum_(h.distanceKm);
  return '⌚ 판정 보류: ' + Number(h.date.slice(5, 7)) + '/' + Number(h.date.slice(8, 10)) + ' ' + String(h.start || '').slice(11, 16) + ' '
    + hcAutoName_(h) + ' · ' + Math.round(dur) + '분(시속 ' + (km / (dur / 60)).toFixed(1) + 'km)\n'
    + '속도 기준에 못 미쳐 등록하지 않았어요. 중간에 쉬었다면 삼성 헬스 운동 화면을 채팅에 올려 주세요.';
}
function hcAutoRegLoad_(){ try{ return JSON.parse(PropertiesService.getScriptProperties().getProperty('HC_AUTO_REG') || '{}') || {}; }catch(e){ return {}; } }
function hcAutoRegSave_(reg, todayStr){
  const cut = dsDateMinus_(todayStr, HC_AUTO_KEEP_DAYS_), out = {};
  Object.keys(reg).forEach(id => { if(reg[id][0] >= cut) out[id] = reg[id]; });
  PropertiesService.getScriptProperties().setProperty('HC_AUTO_REG', JSON.stringify(out));
}
function hcDeletedWorkouts_(ss){
  try{ const raw = getMeta_(ss, 'deletedIds'); const o = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {}; return o || {}; }catch(e){ return {}; }
}
/** 판정 보류 알림은 운동 1건에 1번(속성 HC_AUTO_HOLD = {hcId: 날짜}). 뒤에 걸음 기록이 더 와서 기준을 넘으면 그때 등록됨. */
function hcAutoHoldNew_(holds, todayStr){
  if(!holds.length) return [];
  const props = PropertiesService.getScriptProperties();
  let sent = {}; try{ sent = JSON.parse(props.getProperty('HC_AUTO_HOLD') || '{}') || {}; }catch(e){}
  const fresh = holds.filter(h => !sent[h.hcId]);
  if(!fresh.length) return [];
  const cut = dsDateMinus_(todayStr, HC_AUTO_KEEP_DAYS_), out = {};
  Object.keys(sent).forEach(id => { if(sent[id] >= cut) out[id] = sent[id]; });
  fresh.forEach(h => { out[h.hcId] = h.date; });
  props.setProperty('HC_AUTO_HOLD', JSON.stringify(out));
  return fresh;
}
/** 잠금을 잡은 채 부른다(hcHandlePost_). */
function hcRegisterCardio_(ss, nowMs){
  const today = hcKstDate_(nowMs);
  let from = dsDateMinus_(today, HC_AUTO_DAYS_); if(from < HC_AUTO_FROM_) from = HC_AUTO_FROM_;
  const hcRows = hcRead_(ss, HC_SHEETS_.workouts).rows.filter(r => r.date >= from);
  const reg = hcAutoRegLoad_();
  if(!hcRows.some(h => h.hcId && !reg[h.hcId] && (hcAutoTarget_(h) || hcAutoHeld_(h) || (h.kind === 'cardio' && hcNum_(h.durationMin) >= 30)))) return 0; // 짧은 걷기만 있으면 시트를 더 읽지 않음
  // 2026-12-28a: 쉰 시간이 섞인 걷기는 폰 걸음 기록으로 걸은 시간을 구해 판정·시간·칼로리에 씀
  const open = hcRows.filter(h => h.hcId && !reg[h.hcId] && h.kind === 'cardio');
  const dates = {}; open.forEach(h => { [h.start, h.end].forEach(t => { const ms = hcMs_(t); if(ms !== null) dates[hcKstDate_(ms)] = 1; }); });
  const stepDays = hcHrDays_(ss, Object.keys(dates), HC_SHEETS_.stepMin);
  open.forEach(h => { const m = hcActiveMin_(h, stepDays); if(m !== null) h.activeMin = m; });
  const all = readSheet_(ss, SHEETS.workouts);
  const existing = all.filter(r => wsDate_(r.date) >= from);
  const inbody = validInbody_(readSheet_(ss, SHEETS.inbody)).filter(r => hcNum_(r.weight)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const weightOn = d => { const r = inbody.filter(x => wsDate_(x.date) <= d).pop(); return r ? hcNum_(r.weight) : null; };
  open.forEach(h => { if(h.activeMin) h.adoptedKcal = hcWorkoutKcal_(h, h.activeMin, weightOn(h.date), all).kcal; });
  const plan = hcAutoPlan_(hcRows, existing, reg, weightOn, hcDeletedWorkouts_(ss).workouts || {}, new Date(nowMs).toISOString());
  if(plan.inserts.length) upsertSheet_(ss, SHEETS.workouts, plan.inserts, 'name');
  const held = hcAutoHoldNew_(plan.holds, today);
  if(held.length) sendTelegramMessage_(held.map(h => escapeHtml_(hcHoldText_(h))).join('\n\n'));
  hcAutoRegSave_(plan.claims, today);
  if(!plan.inserts.length) return 0;
  try{ refreshDailyScoresForPayload_(ss, {workouts: plan.inserts}); }catch(sErr){ scorePendSave_(scorePendMerge_({workouts: plan.inserts})); propsFlush_(); Logger.log('자동 등록 뒤 점수 다시 계산 실패: ' + sErr); }
  sendTelegramMessage_(plan.inserts.map(r => '⌚ 유산소 등록: ' + Number(r.date.slice(5, 7)) + '/' + Number(r.date.slice(8, 10)) + ' ' + escapeHtml_(r.name)
    + (r.durationMin ? ' · ' + Math.round(r.durationMin) + '분' : '') + (r.calories ? ' · ' + r.calories + 'kcal' : '')).join('\n'));
  return plan.inserts.length;
}
/** 채팅 업로드가 자동 등록 줄과 같은 운동을 다른 이름으로 올리면, 그 줄의 이름을 바꿔 덮어쓰게 한다(빠진 칸은 워치 값 유지).
 *  옛 이름은 삭제 표시를 남겨, 이미 받아 간 앱이 옛 줄을 다시 올리지 않게 한다. */
function hcAdoptAuto_(ss, workouts){
  const mine = workouts.filter(w => w && w.name && wsDate_(w.date) >= HC_AUTO_FROM_ && hcAutoKind_(w));
  if(!mine.length) return workouts;
  const sh = getOrCreateSheet_(ss, SHEETS.workouts.name, SHEETS.workouts.cols);
  const values = sh.getDataRange().getValues(), header = values[0];
  const ni = header.indexOf('name');
  const rows = values.slice(1).map((v, i) => { const o = {row: i + 2}; header.forEach((h, c) => { o[h] = hcCell_(v[c]); }); return o; });
  const sameName = (r, w, n) => wsDate_(r.date) === wsDate_(w.date) && String(r.name).trim() === String(n).trim();
  const used = {}; const renamed = [];
  const out = workouts.map(w => {
    if(mine.indexOf(w) === -1 || rows.some(r => sameName(r, w, w.name))) return w;
    const hit = rows.filter(r => !used[r.row] && wsDate_(r.date) === wsDate_(w.date) && String(r.note || '').indexOf(HC_AUTO_MARK_) === 0
        && hcAutoKind_(r) === hcAutoKind_(w) && hcSameSession_(r, w) && !workouts.some(o => o && sameName(r, o, o.name)))
      .sort((a, b) => hcSessionGap_(a, w) - hcSessionGap_(b, w))[0];
    if(!hit) return w;
    used[hit.row] = true; renamed.push({date: wsDate_(w.date), from: hit.name, to: w.name});
    sh.getRange(hit.row, ni + 1).setValue(w.name);
    const m = Object.assign({}, w);
    ['calories', 'avgHR', 'durationMin', 'distanceKm', 'treadmillSteps'].forEach(c => { if(m[c] === undefined && hit[c] !== '' && hit[c] !== undefined) m[c] = hit[c]; });
    return m;
  });
  if(!renamed.length) return out;
  invalidateSheetCache_(SHEETS.workouts.name);
  const del = hcDeletedWorkouts_(ss); del.workouts = del.workouts || {};
  const reg = hcAutoRegLoad_();
  renamed.forEach(x => {
    del.workouts['k:' + x.date + '|' + String(x.from).trim()] = new Date().toISOString();
    Object.keys(reg).forEach(id => { if(reg[id][0] === x.date && reg[id][1] === x.from) reg[id] = [x.date, x.to]; });
  });
  setMeta_(ss, 'deletedIds', JSON.stringify(del));
  hcAutoRegSave_(reg, hcKstDate_(Date.now()));
  return out;
}

/** 앱 설정 카드용(읽기 전용 + 비밀키가 없으면 만듦). */
function hcStatusInfo_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const today = hcKstDate_(Date.now());
  const start = props.getProperty('HC_COMPARE_START') || '';
  let todaySteps = null, todayWorkouts = 0, rows = {};
  try{ const s = hcRead_(ss, HC_SHEETS_.steps).rows.filter(r => r.date === today)[0]; todaySteps = s ? hcNum_(s.steps) : null; }catch(e){}
  try{ todayWorkouts = hcRead_(ss, HC_SHEETS_.workouts).rows.filter(r => r.date === today).length; }catch(e){}
  const weeks = start ? Math.round((hcMs_(today + 'T00:00:00Z') - hcMs_(start + 'T00:00:00Z')) / 86400000 / 7 * 10) / 10 : null;
  return {ok: true, key: hcKey_(), stat: hcStatLoad_(), today: today, todaySteps: todaySteps, todayWorkouts: todayWorkouts,
    start: start, weeks: weeks, compareWeeks: HC_COMPARE_WEEKS_, compareAt: props.getProperty('HC_COMPARE_DATE') || ''};
}

/** 하루 1번(서울 4시 이후 첫 1분 확인): 최근 3일 구간·칼로리 다시 채우기 → 비교표 → 원본 14일·심박 35일 넘은 것 정리. */
function hcDaily_(ss, force){
  const props = PropertiesService.getScriptProperties();
  const today = hcKstDate_(Date.now());
  if(!force){
    if(props.getProperty('HC_COMPARE_DATE') === today) return null;
    if(new Date(Date.now() + HC_KST_MS_).getUTCHours() < 4) return null;
  }
  const start = props.getProperty('HC_COMPARE_START');
  if(!start){ props.setProperty('HC_COMPARE_DATE', today); return null; } // 아직 받은 적 없음
  const lock = LockService.getScriptLock();
  if(!lock.tryLock(10000)) return null; // 워치 전송을 정리하는 중이면 다음 1분 확인 때 다시
  props.setProperty('HC_COMPARE_DATE', today); // 실패해도 하루 1번만 시도(1분마다 반복하지 않게)
  try{
  const back = [1, 2, 3].map(n => hcKstDate_(Date.now() - n * 86400000));
  hcFill_(ss, back);
  hcBuildCompare_(ss, start, hcKstDate_(Date.now() - 86400000), today);
  try{ insSaveNights_(ss); }catch(nErr){ Logger.log('밤별 수면 요약 실패: ' + nErr); } // 2026-12-09c: 다시 채운 최저 심박 반영
  try{ // 원본 14일
    const cut = new Date(Date.now() - HC_RAW_KEEP_DAYS_ * 86400000).toISOString().slice(0, 19);
    const it = hcRawFolder_().searchFiles("modifiedDate < '" + cut + "'"); let n = 0;
    while(it.hasNext() && n < 500){ it.next().setTrashed(true); n++; }
  }catch(rErr){ Logger.log('워치 원본 정리 실패: ' + rErr); }
  try{ // 심박·폰 걸음 35일
    [HC_SHEETS_.hr, HC_SHEETS_.stepMin].forEach(def => {
    const t = hcRead_(ss, def); const cutD = hcKstDate_(Date.now() - HC_HR_KEEP_DAYS_ * 86400000);
    if(t.rows.some(r => r.date < cutD)){
      const sh = t.sh; const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().filter(r => hcCell_(r[0]) >= cutD).map(r => [hcCell_(r[0]), r[1], r[2]]);
      sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
      if(vals.length) sh.getRange(2, 1, vals.length, 3).setValues(vals);
    }
    });
  }catch(hErr){ Logger.log('심박 정리 실패: ' + hErr); }
  }finally{ try{ lock.releaseLock(); }catch(lErr){} }
  return true;
}

/* =====================================================================================
 * [2026-12-09c] 워치 데이터 활용 3종(정희님 요청서, 답 "1가 2가 3그대로")
 *  - 실제 소비 칼로리(Meta monthlyEnergy): 최근 28일 평균 섭취 − (체지방 변화×9,400 + 제지방 변화×1,800) ÷ 28.
 *    몸 변화는 '최근 7번 평균'(제외 확정 뺌) 기간 처음 vs 끝. 범위 = 인바디 흔들림(앞뒤 7번 평균에서 벗어난 정도)으로 구한
 *    두 평균 차이의 흔들림 × 2. 식단은 기록 있는 날 전부(질병일 제외, 정희님 답 1가). 식단 20일·인바디 12회 미만이면 계산 보류.
 *    목표(2,050)는 자동으로 바꾸지 않고 나란히 보여 주기만 한다.
 *  - 나에게 효과 있었던 것(Meta whatWorked): 주(월~일)마다 행동 숫자와 다음 주 골격근·체지방률 변화(그 주 유효 인바디 평균 → 다음 주 평균).
 *    항목마다 '좋은 주 절반 vs 나머지'로 나눠 비교, 8주 미만이면 쌓는 중. 원인 단정 없이 '경향'까지만.
 *    서버가 계산해 Meta에 적고 앱 월 점검 칸과 월 점검 스킬이 같은 값을 읽는다(정희님 답 2가 — 앱·레포트 숫자 어긋남 방지).
 *  - 근력 추천일: 서버는 밤별 수면 요약(Meta sleepNights)만 적고, 표시 여부는 앱(strengthHint_)이 정한다.
 *  자동 계산: 매월 20일 서울 10시 이후 첫 1분 확인 때 1번(11시 월 점검 예약 작업이 읽도록). 지금 계산: ?monthlyCalc=1(설정 탭 버튼).
 *  걸음은 4주 비교가 끝난 2027-01-05 이후 값만 쓴다. 경고·텔레그램·점수 변경 없음.
 * ===================================================================================== */
const INS_FAT_KCAL_ = 9400, INS_LEAN_KCAL_ = 1800, INS_DAYS_ = 28;
const INS_MIN_MEAL_DAYS_ = 20, INS_MIN_IB_ = 12, INS_STEPS_FROM_ = '2027-01-05', INS_WW_MIN_WEEKS_ = 8, INS_NIGHTS_KEEP_ = 40;
const INS_DRINK_RE_ = /(소주|맥주|와인|막걸리|회식|음주|술자리|하이볼|위스키|양주|(^|[^가-힣])술)/; // 식단 메모의 술·회식 단어(요청서) — '기술·수술'은 제외
function insMs_(v){ if(Object.prototype.toString.call(v) === '[object Date]') return v.getTime(); const t = Date.parse(String(v || '')); return isFinite(t) ? t : NaN; }
function insMean_(a){ const b = a.filter(x => x !== null && x !== undefined && isFinite(x)); return b.length ? b.reduce((s, x) => s + x, 0) / b.length : null; }
function insR_(v, nd){ if(v === null || v === undefined || !isFinite(v)) return null; const p = Math.pow(10, nd || 0); return Math.round(v * p) / p; }
function insTrue_(v){ return v === true || String(v).trim().toLowerCase() === 'true'; }
function insIbValid_(inbody){
  return (inbody || []).map(r => ({date: wsDate_(r.date), w: dsNum_(r.weight), m: dsNum_(r.muscle), f: dsNum_(r.fat), p: dsNum_(r.fatPct), ex: insTrue_(r.exclude)}))
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !r.ex && r.w !== null && r.f !== null && r.w > 0)
    .map(r => Object.assign(r, {p: r.p !== null ? r.p : r.f / r.w * 100}))
    .sort((a, b) => a.date.localeCompare(b.date));
}
/** Sleep 시트 조각 → 밤별 {d: 깬 날짜, min: 잔 시간(분), hr: 수면 중 최저 심박}.
 *  깬 날짜 = 끝난 시각 + 6시간의 서울 날짜(저녁 9시대에 시작한 조각도 그날 밤으로 묶임). 낮 10~18시에 시작한 조각(낮잠)은 뺀다.
 *  하룻밤 안의 겹친 조각(같은 시각에 시작한 긴 조각·짧은 조각 등)은 '서로 겹치지 않는 조각들의 수면 합이 가장 큰 조합'만 센다. */
function insSleepNights_(rows){
  const by = {};
  (rows || []).forEach(r => {
    const s = insMs_(r.start), e = insMs_(r.end); if(!isFinite(s) || !isFinite(e) || e <= s) return;
    const sh = new Date(s + HC_KST_MS_).getUTCHours(); if(sh >= 10 && sh < 18) return;
    const d = hcKstDate_(e + 6 * 3600000);
    (by[d] = by[d] || []).push({s: s, e: e, min: Math.max(0, hcNum_(r.sleepMin) || 0), hr: hcNum_(r.minHR)});
  });
  return Object.keys(by).sort().map(d => {
    const ps = by[d].sort((a, b) => a.e - b.e || a.s - b.s), best = [0];
    for(let i = 0; i < ps.length; i++){
      let j = i - 1; while(j >= 0 && ps[j].e > ps[i].s + 60000) j--;
      best.push(Math.max(best[i], best[j + 1] + ps[i].min));
    }
    const hrs = ps.map(p => p.hr).filter(v => v !== null && v > 0);
    return {d: d, min: Math.round(best[ps.length]), hr: hrs.length ? Math.min.apply(null, hrs) : null};
  }).filter(n => n.min >= 60);
}
function insSleepRows_(ss){
  const sh = hcSheet_(ss, HC_SHEETS_.sleep), v = sh.getDataRange().getValues(), h = v[0] || HC_SHEETS_.sleep.cols;
  return v.slice(1).filter(r => r[0] !== '' && r[0] !== null).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i]; }); return o; });
}
function insSaveNights_(ss){
  const n = insSleepNights_(insSleepRows_(ss)).slice(-INS_NIGHTS_KEEP_);
  setMeta_(ss, 'sleepNights', JSON.stringify({v: 1, nights: n.map(x => [x.d, x.min, x.hr])}));
  return n.length;
}
/** 실제 소비 칼로리(asof = 계산하는 날, 기간 = 그 전날까지 28일). */
function insEnergy_(inbody, meals, steps, asof){
  const end = dsDateMinus_(asof, 1), start = dsDateMinus_(end, INS_DAYS_ - 1);
  const byDay = {};
  (meals || []).forEach(m => {
    const d = wsDate_(m.date); if(d < start || d > end || String(m.specialDayType || '') === 'illness') return;
    const c = dsNum_(m.calories) || 0; if(c > 0) byDay[d] = (byDay[d] || 0) + c;
  });
  const mealDays = Object.keys(byDay).length;
  const ib = insIbValid_(inbody).filter(r => r.date <= asof);
  const ibCount = ib.filter(r => r.date >= start).length;
  const base = {v: 1, asof: asof, from: start, to: end, mealDays: mealDays, ibCount: ibCount, target: KCAL_TARGET_MID_, calcAt: new Date().toISOString()};
  const need = [];
  if(mealDays < INS_MIN_MEAL_DAYS_) need.push('식단 기록 ' + mealDays + '일(' + INS_MIN_MEAL_DAYS_ + '일 필요)');
  if(ibCount < INS_MIN_IB_) need.push('인바디 ' + ibCount + '회(' + INS_MIN_IB_ + '회 필요)');
  const before = ib.filter(r => r.date <= start).slice(-7), after = ib.slice(-7);
  if(!need.length && before.length < 7) need.push('기간 앞 인바디 ' + before.length + '회(7회 필요)');
  if(need.length) return Object.assign(base, {ok: false, reason: need.join(', ')});
  const intake = Object.keys(byDay).reduce((s, d) => s + byDay[d], 0) / mealDays;
  const avg = (a, k) => a.reduce((s, r) => s + r[k], 0) / a.length;
  const f0 = avg(before, 'f'), l0 = avg(before, 'w') - f0, f1 = avg(after, 'f'), l1 = avg(after, 'w') - f1;
  const store = ((f1 - f0) * INS_FAT_KCAL_ + (l1 - l0) * INS_LEAN_KCAL_) / INS_DAYS_;
  const tdee = intake - store;
  // 흔들림: 측정마다 (체지방×9,400 + 제지방×1,800)이 앞뒤 7번 평균에서 벗어난 정도 → 7번 평균 두 개 차이의 흔들림 × 2(약 95%)
  const win = ib.filter(r => r.date >= dsDateMinus_(start, 10));
  const en = win.map(r => r.f * INS_FAT_KCAL_ + (r.w - r.f) * INS_LEAN_KCAL_);
  const res = en.map((v, i) => { const s = en.slice(Math.max(0, i - 3), i + 4); return v - s.reduce((a, b) => a + b, 0) / s.length; });
  const rm = res.length ? res.reduce((a, b) => a + b, 0) / res.length : 0;
  const sd = res.length > 1 ? Math.sqrt(res.reduce((a, b) => a + (b - rm) * (b - rm), 0) / res.length) : 0;
  const half = 2 * sd * Math.sqrt(2 / 7) / INS_DAYS_;
  const r10 = v => Math.round(v / 10) * 10;
  const out = Object.assign(base, {ok: true, intake: Math.round(intake), dFat: insR_(f1 - f0, 2), dLean: insR_(l1 - l0, 2),
    storePerDay: Math.round(store), tdee: r10(tdee), lo: r10(tdee - half), hi: r10(tdee + half), half: Math.round(half),
    diff: r10(tdee) - KCAL_TARGET_MID_, maFrom: [before[0].date, before[before.length - 1].date], maTo: [after[0].date, after[after.length - 1].date]});
  const st = (steps || []).filter(s => { const d = wsDate_(s.date); return d >= start && d <= end && d >= INS_STEPS_FROM_ && (dsNum_(s.steps) || 0) > 0; });
  out.steps = st.length >= 14 ? {avg: Math.round(insMean_(st.map(s => dsNum_(s.steps)))), days: st.length} : null; // 4주 비교 끝(2027-01-05) 뒤부터
  return out;
}
// 항목: [키, 이름, 클수록 좋은가, 단위, 소수, 좋은 쪽 이름]
const INS_WW_ITEMS_ = [
  ['sleepH', '수면 시간', true, '시간', 1, '잠을 많이 잔 주'],
  ['minHR', '수면 중 최저 심박', false, 'bpm', 0, '수면 중 최저 심박이 낮은 주'],
  ['drink', '회식·음주한 날', false, '일', 1, '술자리가 적은 주'],
  ['steps', '걸음 수', true, '보', 0, '많이 걸은 주'],
  ['strength', '근력', true, '회', 1, '근력을 많이 한 주'],
  ['cardio', '인정 유산소', true, '일', 1, '유산소를 많이 한 주'],
  ['protein', '단백질 기준 이상(하한 120→140g)', true, '일', 1, '단백질을 잘 챙긴 주'],
  ['kcal', '평균 섭취', false, 'kcal', 0, '적게 먹은 주'],
];
/** 나에게 효과 있었던 것: 주별 표 + 항목별 '좋은 주 절반 vs 나머지' 비교. */
function insWhatWorked_(inbody, meals, workouts, steps, nights, asof){
  const ib = insIbValid_(inbody);
  const mealRows = (meals || []).filter(m => (dsNum_(m.calories) || 0) > 0 && String(m.specialDayType || '') !== 'illness');
  if(!mealRows.length || !ib.length) return {v: 1, asof: asof, ok: false, reason: '식단 또는 인바디 기록이 없어요.', weeks: 0, items: [], rows: []};
  const first = mealRows.map(m => wsDate_(m.date)).filter(d => /^\d{4}-/.test(d)).sort()[0];
  const lastStart = dsDateMinus_(wsWeekStart_(asof), 14); // 다음 주까지 끝난 마지막 주
  const rows = [];
  for(let ws = wsWeekStart_(first); ws <= lastStart; ws = dsDateMinus_(ws, -7)){
    const we = dsDateMinus_(ws, -6), nws = dsDateMinus_(ws, -7), nwe = dsDateMinus_(ws, -13);
    const now = ib.filter(r => r.date >= ws && r.date <= we), nxt = ib.filter(r => r.date >= nws && r.date <= nwe);
    if(now.length < 3 || nxt.length < 3) continue;
    const dSmm = insMean_(nxt.map(r => r.m)) - insMean_(now.map(r => r.m)), dPct = insMean_(nxt.map(r => r.p)) - insMean_(now.map(r => r.p));
    const wm = mealRows.filter(m => { const d = wsDate_(m.date); return d >= ws && d <= we; });
    const recDays = {}; wm.forEach(m => { recDays[wsDate_(m.date)] = 1; });
    const rec = Object.keys(recDays).length;
    const drinkDays = {}; wm.forEach(m => { if(String(m.specialDayType || '') === 'alcohol' || INS_DRINK_RE_.test(String(m.note || ''))) drinkDays[wsDate_(m.date)] = 1; });
    const sc = rec >= 4 ? computeWeeklyScore_(ws, workouts || [], meals || [], dsDateMinus_(we, -1)) : null;
    const c = sc ? sc.counts : null;
    const nn = (nights || []).filter(n => n.d >= ws && n.d <= we);
    const hrs = nn.filter(n => n.hr !== null && n.hr > 0);
    const st = (steps || []).filter(s => { const d = wsDate_(s.date); return d >= ws && d <= we && d >= INS_STEPS_FROM_ && (dsNum_(s.steps) || 0) > 0; });
    rows.push({ws: ws, dSmm: insR_(dSmm, 2), dPct: insR_(dPct, 2),
      sleepH: nn.length >= 4 ? insR_(insMean_(nn.map(n => n.min)) / 60, 2) : null,
      minHR: hrs.length >= 4 ? insR_(insMean_(hrs.map(n => n.hr)), 1) : null,
      drink: rec >= 4 ? Object.keys(drinkDays).length : null,
      steps: st.length >= 4 ? Math.round(insMean_(st.map(s => dsNum_(s.steps)))) : null,
      strength: c ? (c.gymDays || 0) + (c.homeTier || 0) : null, cardio: c ? c.cardioDays : null,
      protein: c ? c.proteinDays : null, kcal: c ? c.avgKcal : null});
  }
  const items = INS_WW_ITEMS_.map(it => {
    const key = it[0], up = it[2];
    const ws = rows.filter(r => r[key] !== null && r[key] !== undefined);
    const o = {key: key, label: it[1], unit: it[3], n: ws.length, need: INS_WW_MIN_WEEKS_};
    if(key === 'steps' && asof < INS_STEPS_FROM_){ o.status = 'wait'; o.text = '4주 비교가 끝난 뒤(2027-01-05)부터 쌓아요'; return o; }
    if(ws.length < INS_WW_MIN_WEEKS_){ o.status = 'collecting'; o.text = '데이터 쌓는 중(' + ws.length + '/' + INS_WW_MIN_WEEKS_ + '주)'; return o; }
    const srt = ws.slice().sort((a, b) => up ? b[key] - a[key] : a[key] - b[key]);
    const k = Math.floor(srt.length / 2), good = srt.slice(0, k), rest = srt.slice(k);
    const gv = insMean_(good.map(r => r[key])), rv = insMean_(rest.map(r => r[key]));
    o.good = {n: good.length, value: insR_(gv, it[4]), dSmm: insR_(insMean_(good.map(r => r.dSmm)), 2), dPct: insR_(insMean_(good.map(r => r.dPct)), 2)};
    o.rest = {n: rest.length, value: insR_(rv, it[4]), dSmm: insR_(insMean_(rest.map(r => r.dSmm)), 2), dPct: insR_(insMean_(rest.map(r => r.dPct)), 2)};
    if(gv === rv){ o.status = 'flat'; o.text = '주마다 값이 거의 같아 나눠 볼 수 없어요'; return o; }
    const dm = o.good.dSmm - o.rest.dSmm, dp = o.good.dPct - o.rest.dPct;
    const mw = dm >= 0.1 ? '골격근 변화가 더 좋았음' : (dm <= -0.1 ? '골격근 변화가 덜 좋았음' : '골격근은 비슷');
    const pw = dp <= -0.2 ? '체지방률이 더 내려감' : (dp >= 0.2 ? '체지방률이 덜 내려감' : '체지방률은 비슷');
    o.status = 'ok'; o.text = it[5] + '에 다음 주 ' + mw + ', ' + pw + '(경향)';
    const sorted = ws.map(r => r.ws).sort(), mid = sorted[Math.floor(sorted.length / 2)];
    const early = good.filter(r => r.ws < mid).length;
    if(early * 3 >= good.length * 2) o.early = '좋은 주 ' + good.length + '주 중 ' + early + '주가 기간 앞쪽이라 시기 차이일 수 있어요';
    return o;
  });
  return {v: 1, asof: asof, ok: true, weeks: rows.length, minWeeks: INS_WW_MIN_WEEKS_, items: items,
    cols: ['ws', 'dSmm', 'dPct', 'sleepH', 'minHR', 'drink', 'steps', 'strength', 'cardio', 'protein', 'kcal'],
    rows: rows.map(r => ['ws', 'dSmm', 'dPct', 'sleepH', 'minHR', 'drink', 'steps', 'strength', 'cardio', 'protein', 'kcal'].map(c => r[c])),
    rule: '이번 주 행동 → 다음 주 유효 인바디 평균 변화(제외 확정 뺌). 항목마다 좋은 주 절반 vs 나머지. 원인 단정 아님', calcAt: new Date().toISOString()};
}
/** 계산해서 Meta에 저장(월 점검 자동·설정 버튼). 실제 소비 칼로리는 달마다 최근 12번을 hist로 남긴다. */
function insRun_(ss, asof){
  const inbody = readLive_(ss, 'inbody'), meals = readLive_(ss, 'meals'), workouts = readSheet_(ss, SHEETS.workouts), steps = readLive_(ss, 'steps');
  let nights = [];
  try{ nights = insSleepNights_(insSleepRows_(ss)); }catch(e){ Logger.log('수면 읽기 실패: ' + e); }
  const en = insEnergy_(inbody, meals, steps, asof);
  let hist = [];
  try{ const old = JSON.parse(getMeta_(ss, 'monthlyEnergy') || '{}'); hist = Array.isArray(old.hist) ? old.hist : []; }catch(e){}
  if(en.ok){
    hist = hist.filter(h => String(h.asof).slice(0, 7) !== asof.slice(0, 7));
    hist.push({asof: asof, tdee: en.tdee, lo: en.lo, hi: en.hi, intake: en.intake, steps: en.steps ? en.steps.avg : null});
    hist.sort((a, b) => String(a.asof).localeCompare(String(b.asof))); hist = hist.slice(-12);
  }
  const prev = hist.filter(h => h.asof < asof.slice(0, 7)).slice(-1)[0] || null;
  en.prev = prev; en.hist = hist;
  setMeta_(ss, 'monthlyEnergy', JSON.stringify(en));
  const ww = insWhatWorked_(inbody, meals, workouts, steps, nights, asof);
  setMeta_(ss, 'whatWorked', JSON.stringify(ww));
  try{ setMeta_(ss, 'sleepNights', JSON.stringify({v: 1, nights: nights.slice(-INS_NIGHTS_KEEP_).map(x => [x.d, x.min, x.hr])})); }catch(e){}
  return {ok: true, asof: asof, energy: en, whatWorked: {ok: ww.ok, weeks: ww.weeks, items: (ww.items || []).map(i => i.label + ': ' + i.text)}};
}
/** doGet 응답용: Meta 3칸(JSON). 밤별 수면 요약이 아직 없으면 1번 만들어 둔다. */
function insInsights_(ss){
  const pj = k => { const v = getMeta_(ss, k); if(!v) return null; try{ return JSON.parse(v); }catch(e){ return null; } };
  let nights = pj('sleepNights');
  if(!nights){ try{ insSaveNights_(ss); nights = pj('sleepNights'); }catch(e){} }
  return {monthlyEnergy: pj('monthlyEnergy'), whatWorked: pj('whatWorked'), sleepNights: nights};
}
/** 1분 확인에서: 매월 20일 서울 10시 이후 하루 1번. */
function insDaily_(ss){
  const k = new Date(Date.now() + HC_KST_MS_);
  if(k.getUTCDate() !== 20 || k.getUTCHours() < 10) return null;
  const props = PropertiesService.getScriptProperties(), today = hcKstDate_(Date.now());
  if(props.getProperty('INS_CALC_DATE') === today) return null;
  props.setProperty('INS_CALC_DATE', today); // 실패해도 하루 1번만 시도
  return insRun_(ss, today);
}
function hcBuildCompare_(ss, from, to, today){
  const exSteps = {}; readSheet_(ss, SHEETS.steps).forEach(r => { if(hcNum_(r.steps) !== null) exSteps[String(r.date).slice(0, 10)] = hcNum_(r.steps); });
  const hSteps = {}; hcRead_(ss, HC_SHEETS_.steps).rows.forEach(r => { hSteps[r.date] = hcNum_(r.steps); });
  const exW = readSheet_(ss, SHEETS.workouts).filter(r => String(r.note || '').indexOf(HC_AUTO_MARK_) !== 0).map(r => ({date: String(r.date).slice(0, 10), name: r.name, kind: hcExistingKind_(r), durationMin: r.durationMin, distanceKm: r.distanceKm, avgHR: r.avgHR}));
  // 2026-12-27a: 자동 등록한 줄은 워치 값 그대로라 비교에서 양쪽 다 뺀다
  const autoNotes = readSheet_(ss, SHEETS.workouts).map(r => String(r.note || '')).filter(n => n.indexOf(HC_AUTO_MARK_) === 0);
  const auto_ = h => autoNotes.some(n => n.indexOf(String(h.hcId)) !== -1);
  const hW = hcRead_(ss, HC_SHEETS_.workouts).rows.filter(r => r.kind !== 'etc' && !auto_(r));
  const c = hcCompare_(exSteps, hSteps, exW, hW, from, to, today);
  let sh = ss.getSheetByName('HC_Compare'); if(!sh){ sh = ss.insertSheet('HC_Compare'); }
  sh.clearContents(); sh.getRange(1, 1, sh.getMaxRows(), 1).setNumberFormat('@');
  const W = 7, pad = r => r.concat(Array(W).fill('')).slice(0, W);
  const out = [pad(['요약', '갱신 ' + hcKstIso_(Date.now()).slice(0, 16).replace('T', ' ')])]
    .concat(c.summary.map(pad), [pad([])], [pad(['걸음'])], [pad(['날짜', '기존 Steps 값', 'HC_Steps 값', '차이', '차이%'])], c.steps.map(pad),
            [pad([])], [pad(['운동'])], [pad(['날짜', '기존 Workouts 행 이름', 'HC 행 이름', '시간 차이(분)', '거리 차이(km)', '평균심박 차이', '짝 없음'])], c.workouts.map(pad));
  sh.getRange(1, 1, out.length, W).setValues(out);
}

/** ?hcReplay=1 — 원본 파일(최근 14일)을 오래된 순서로 다시 반영. 한 번에 80초까지, 남으면 more:true(앱이 다시 부름). 시트를 비우지 않고 덮어쓰기만. */
/** 원본 파일 이름(hc-YYYYMMDD-HHmmss-…) → 받은 시각(서울). */
function hcReplayRec_(nm){
  const m = /^hc-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(nm);
  return m ? m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + '+09:00' : hcKstIso_(Date.now());
}
/** HC_Steps에서 받은 시각(receivedAt)이 sinceMs 이후인 줄만 지운다(다시 계산 처음에만). */
function hcDropStepsSince_(ss, sinceMs){
  const t = hcRead_(ss, HC_SHEETS_.steps);
  const keep = hcStepsKeep_(t.rows, sinceMs);
  if(keep.length !== t.rows.length) hcWriteAll_(t, HC_SHEETS_.steps, keep);
}
function hcStepsKeep_(rows, sinceMs){ return rows.filter(r => { const ms = hcMs_(r.receivedAt); return ms === null || ms < sinceMs; }); }
function hcReplay_(reset){
  const props = PropertiesService.getScriptProperties();
  const t0 = Date.now();
  if(reset) props.deleteProperty('HC_REPLAY_CURSOR');
  const cursor = props.getProperty('HC_REPLAY_CURSOR') || '';
  const files = []; const it = hcRawFolder_().getFiles();
  while(it.hasNext()){ const f = it.next(); const nm = f.getName(); if(/^hc-.*\.json$/.test(nm) && nm > cursor) files.push(f); }
  files.sort((a, b) => a.getName().localeCompare(b.getName()));
  const ss = SpreadsheetApp.getActiveSpreadsheet(); let done = 0, fail = 0, last = cursor;
  if(reset && files.length){ // 하루 걸음은 날짜로 덮어쓰기라, 규칙이 바뀌어 '건너뜀'이 된 날은 옛 값이 남는다 → 남아 있는 원본이 만든 줄만 지우고 다시 쌓기(원본이 지워진 옛 날짜는 그대로)
    const oldest = hcMs_(hcReplayRec_(files[0].getName()));
    if(oldest !== null && withWriteLock_(() => hcDropStepsSince_(ss, oldest - 1000), 20000).busy) return {ok: false, error: '서버가 다른 기록을 정리하는 중이에요. 잠시 뒤 다시 눌러 주세요.'};
  }
  for(let i = 0; i < files.length; i++){
    if(Date.now() - t0 > 80000) break;
    const f = files[i]; const nm = f.getName();
    const rec = hcReplayRec_(nm);
    // 2026-12-31-d: 파일마다 잠금(워치 전송·앱 저장과 겹치면 줄이 사라짐). 못 얻으면 여기까지만 하고 남은 것은 다음 호출이 이어서.
    let busy_ = false;
    try{ busy_ = withWriteLock_(() => hcApply_(ss, JSON.parse(f.getBlob().getDataAsString('UTF-8')), rec), 20000).busy; if(!busy_) done++; }catch(err){ fail++; }
    if(busy_) break;
    last = nm; props.setProperty('HC_REPLAY_CURSOR', last);
  }
  const more = files.length > done + fail;
  if(!more) props.deleteProperty('HC_REPLAY_CURSOR');
  return {ok: true, done: done, fail: fail, left: Math.max(0, files.length - done - fail), more: more};
}
