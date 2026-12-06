# B-011 `DRIFT SURVEY` — AAA 레퍼런스 기반 전체 재개발 마스터 플랜

- **기준 소스**: `tau-breath/b011-overhaul` `main` = v20 제출본 `992a9ed`의 깨끗한 스냅숏 (`e209353`)
- **설계**: Gemini 4 Neon (계정 `paxxcloud50`, Pro · 2026-12-07 08:40~09:10 KST, 무맥락 신규 대화, GitHub 커넥터·첨부 없이 텍스트만)
- **근거 자료**: `pick-eco/practice/2026-12-07-B011-v20-10panel-review.md` (10인 블라인드, 평균 74.0)
- **마감**: 2026-12-07 21:00 KST · **실구현 예산**: 140~200분, `git worktree` 4~5개 병렬
- **원칙**: 상용 게임의 이름·캐릭터·아트·음악·레벨은 차용하지 않는다. 시스템·감각·구조만 참조한다. 구현 코드는 **opencode recorded 세션**에서 작성한다(handed_over 금지).

---

## 1. 진단

현재 v20이 74점에 머문 근본 원인은 관성 비행의 쾌감과 정지 상태를 강제하는 채굴 로직(1.5초 대기)이 정면 충돌해 플레이 흐름이 단절되기 때문이다. 정적인 천체와 직관성 떨어지는 텍스트 가이드는 '탐험'의 생동감을 죽이고, 모호한 자원 키(F/R)와 연료 후청구가 리스크 관리의 긴장을 훼손한다.

| 기존 경로 | 결정 | 사유·조치 |
|---|---|---|
| `main.ts`, `vendor/makefun-game.ts`, `serve.ts`, `shots.json`, `LICENSE` | **유지(불변)** | 게이트·제출 규격. 손대지 않는다. |
| `game/index.html` | 유지·리팩토링 | 엔트리 포인트. DOM HUD를 최소화하고 캔버스 HUD로 이동. |
| `game/src/config.js` | 유지·전면 개편 | 밸런스·팔레트·물리 상수의 단일 출처. |
| `game/src/input.js`, `game/src/main.js` | 유지·리팩토링 | F(연료)/R(수리) 완전 분리, 가이드 무적 상한, 화면 상태기계. |
| `game/src/audio.js`, `noise.js`, `random.js` | 유지·확장 | WebAudio 절차합성, 궤도·성운 노이즈 재사용. |
| `game/src/world.js`, `celestial.js` | **전면 폐기** | 정적 천체 폐기. 실시간 케플러 궤도·동적 섹터로 재작성. |
| `game/src/ship.js`, `scan.js` | **전면 폐기** | 정지 채굴 폐기. 슬링샷 궤도 역학 + 플라이바이 채굴/스캔. |
| `game/src/render.js`, `screens.js`, `hud.js` | **전면 폐기** | 텍스트 의존 탈피. 형상·아이콘·고대비 실루엣 파이프라인. |
| `game/src/hangar.js` | **전면 폐기** | 적립금 4종 → 액티브 모듈 장착 + 노드 항로 지도. |

## 2. 레퍼런스 선정

두 게임을 축으로 삼고, Elite Dangerous는 채굴·열 리스크의 **메커니즘 사전**으로만 참조한다. IP·아트·음악·명칭은 원천 배제.

**① Outer Wilds — 비행 손맛·동적 우주·발견 (게임의 '몸')**
- 가져올 것: 실시간 뉴턴 중력, 천체의 자전·공전에 맞춘 동적 세계, 슬링샷(근지점 통과)으로 얻는 가속 감각, 정보가 다음 목적지를 결정하는 발견 구조. 2.5D 탑다운 평면에 투사.
- 버릴 것: 3D 카메라, 타임루프 서사, 텍스트록 중심 진행.

**② FTL: Faster Than Light — 항로 결정·자원 긴장·UI (게임의 '골격')**
- 가져올 것: 연료·선체를 깎으며 항로를 고르는 긴장, 아이콘·게이지 중심의 한눈에 읽히는 2D 화면 분할, 런 단위 리셋과 메타 성장.
- 버릴 것: 승무원 관리, 실시간 정지 전투.

**③ Elite Dangerous — 참조만 (메커니즘 사전)**
- 프로스펙터 채굴(핫스팟 판정), 항성 scoop의 열 리스크, 조종석 HUD의 정보 위계. 이름·선체 디자인·사운드는 가져오지 않는다.

**역할 분담**: 구조·경제·항로 = FTL / 비행·중력·발견 = Outer Wilds / 채굴·열 판정 = Elite. 한 화면에 두 축이 동시에 보여야 한다(항로 노드 + 실제 비행).

## 3. 아트 디렉션

**컨셉**: "심우주 항해일지 — 칠흑 같은 공간 속 기하학적 궤도선과 형광빛 발견의 강렬한 대비"

**HEX 팔레트 (6색 제한)**

| 용도 | HEX | 쓰임 |
|---|---|---|
| Space Black | `#0B0C10` | 배경. PNG 압축 효율·축소 시트 대비 확보 |
| Star Gold | `#F2A900` | 항성, 열 피해 구역, 경고 |
| Thrust Cyan | `#00FFFF` | 플레이어 선체 윤곽, 추력 궤적, 긍정 UI |
| Gravity Purple | `#9D4EDD` | 중력장 범위, 슬링샷 유효 밴드 |
| Hull Red | `#FF3366` | 피격, 선체 손상, 치명 UI |
| Mineral Green | `#00FF9D` | 플라이바이 핫스팟, 화물 |

**렌더링 규칙**
- 카메라: 2.5D 탑다운. 함선은 행성 대비 과장(약 1:100), 속도에 비례한 동적 줌(고속에서 줌아웃).
- 재질·광원: Canvas2D `shadowBlur` + `globalCompositeOperation='lighter'`의 네온 블룸. 텍스처 없이 벡터 도형의 선·채우기만.
- 실루엣(768×480 축소 대응): 함선은 뚜렷한 델타, 행성은 단색 원판 + 끊어지는 링, 라벨 대신 아이콘. HUD 최소 글자 12px(캔버스 기준 14px).

**스크린샷 3장 연출**
1. **커버**: 거대 가스 행성의 보라 중력장을 타고 도는 함선, 길게 뻗은 시안 추력 궤적, `+2.5x SLINGSHOT` 팝업.
2. **플레이**: 소행성 띠의 초록 핫스팟을 고속 통과하며 화물 입자가 튀는 순간, 연료·화물 게이지가 차오르는 HUD, 발견 로그 3줄.
3. **격납고/정산**: FTL식 노드 항로 예측도(LEG A/B), 장착 모듈 아이콘, 정산 영수증.

## 4. 코어 루프 재설계

정지 채굴을 폐기하고 모든 행동이 '속도'와 '궤도' 위에서 일어나게 한다.

**1 런 타임라인 (45~90초)**
| 구간 | 초 | 내용 |
|---|---|---|
| 발진·스캔 | 0~5 | 게이트 발진 직후 능동 스캔(2 연료). 천체의 실시간 궤도선(미래 5초)과 핫스팟 공개 |
| 슬링샷 진입 | 5~20 | A행성 중력 밴드에 비스듬히 진입, 엔진을 꺼도 가속되는 중력 어시스트 획득 |
| 플라이바이 채굴 | 20~35 | 슬링샷 가속으로 B 소행성 핫스팟을 상대속도 창 안에서 통과, 정지 없이 광물 화물 획득 |
| 위험 돌파 | 35~55 | 항성 플레어(열 반경 팽창)를 스칠듯 회피하며 귀환 항로 확보 |
| 귀환·정산 | 55~75 | 게이트 70u 안에서 ENTER 정산 → 격납고에서 모듈·다음 항로 노드 선택 |

**핵심 상호작용**
- **플라이바이 채굴**: 감속·정지 없음. 핫스팟 반경 `r ≤ 34u`를 **빠른 속도로** 통과할 때 판정한다. v20 실측 기준 순항 평형속도는 `190/0.42 ≈ 450u/s`이므로, 창은 `120 ≤ v ≤ 320u/s`(핫스팟별 이상 속도 `v*`에서 ±80)로 둔다 — 20~50u/s 같은 저속 창은 '감속 요구'를 되살리므로 금지. 통과 1회당 화물 `4 + 4×precision`(최대 8), 핫스팟 쿨다운 6초. `v > 380`이거나 링 안 체류 0.1초 미만이면 스침 피해 2.5 hull. 창을 못 맞히면 그냥 지나간다 — 다음 패스 비용은 연료와 시간이다.
- **발견이 행동을 바꾼다**: 스캔으로 숨은 혜성이 드러나면 그 타원 궤도를 슬링샷으로 써서 기존 예산으로는 못 가던 고가치 지대에 닿는다. 발견 로그가 다음 LEG 후보를 갱신한다.
- **리스크/리워드**: 빠를수록 연료·시간이 줄고 채굴 창이 넓어지지만, 충돌·열 피해 위험이 급증한다.
- **실패와 회복**: hull 0 또는 연료 0으로 표류하면 게임오버 대신 '비상 견인' — 화물 50%를 잃고 격납고 귀환. 흐름은 끊기지 않는다.

## 5. 시스템 명세

모든 수치는 `dt` 기반(고정 스텝 1/60).

**비행·중력**
- 추력 최대 190u/s², 회전 2.6rad/s, 감쇠 0.42/s (중력장 안에서는 0.10/s — 완전 0은 조작 불능이라 금지).
- 중력: `a += mu/r² · r̂`, 별 `mu=6.0e5`, 행성 `1.8e4`, 상한 60u/s², 우물 경계 별 620u·행성 260u.
- **슬링샷**: 근지점 거리 `rp`와 입사각 `θin`으로 Δv를 계산한다(배율 곱연산 금지).
  `Δv_max = v_inf · (2·rp / (rp + R_body))^0.5 − v_inf`를 0~`SLING_MAX(80u/s)`로 클램프, `band = |rp − r_ideal| < 60u`일 때만 성립. 성립 시 `SLINGSHOT +{Δv}` 팝업과 연료 1 환급.

**스캔·발견**
- 발동 2 연료 **선청구**. 반경 0→800u를 0.5초에 확장, 반경 내 천체의 궤도 예측선(5초)과 핫스팟 활성화, 은폐 이벤트 100% 식별.
- 발견 로그: 천체명·등급·자원·거리·잔여 량. 화면 우하단 3줄 + 전체 로그는 정산 화면.

**채굴·인양**
- 판정 `r ≤ 34u` AND `120 ≤ v ≤ 320u/s` AND `|v − v*| ≤ 80`(핫스팟별 이상 속도). 통과 1회당 화물 `4 + 4×precision` (precision = `1 − |v−v*|/80`, 고가 핫스팟 1.6배). 핫스팟 쿨다운 6초. `v > 380` 또는 체류 0.1초 미만이면 스침 피해 2.5 hull.
- 연료는 컷 시도 시점에 선청구(후청구 버그 폐기). 화물은 크레딧으로만 환산(연료가 아니다). 과적 시 기동 저하(추력 −15%).
- HUD에 `VELOCITY WINDOW` 바를 띄워 현재 속도와 `v*` 구간을 실시간 표시한다 — 판정이 눈에 보여야 손맛이 된다.

**항로·연료·시간**
- `F` = 연료 전용(2 CR/단위 즉시 구매, 게이트 140u 안), `R` = 수리 전용(2.5 CR/pt, 게이트 140u 안). `fuelFirst` 폴백 폐기.
- 유지비 −0.5 CR/s. 게이트 무료 급유 폐기. 항성 scoop은 위치 기준: 120u 안에서 초당 12 연료, 동시에 열 피해 5.8 hull/s (`F` 입력과 무관).
- LEG A/B 예측: 연료·시간·예상 화물·위험도를 함께 표시. 미탐사 천체의 실제 값은 숨기고 추정 구간으로만.

**이벤트·위험**
- 항성 플레어: 런당 15% 확률, 3초간 열 반경 50→120u. 사전 1.5초 경고음·링 점멸.
- 전선(storm): 이동하는 위험 구역, 초당 6 hull. 통과하면 시간 이득.

**진행·격납고**
- 정산 후 순수익 10%를 격납고 크레딧으로 적립(점수 불변).
- 액티브 모듈 4종: `HeatShield`(런당 1회 열 피해 5초 무효) · `GravAnchor`(중력장 내 감속 2배) · `CargoClamp`(과적 패널티 무시) · `SlingTuner`(슬링 밴드 +40u). 각 모듈은 내구도 3런, 손실 위험 10%.
- `localStorage` 1키. 저장 실패·차단 시에도 런은 정상 진행(메타만 초기화).

**점수·정산**
- `score = (24 + 탐사 천체×60 + 계약 완수×150) × hull% − 시간 패널티(0.5 CR/s)`. 정산은 게이트 70u에서 ENTER 1회.
- 시간 패널티는 가이드 중 0(무적 대신), 자유 비행에서는 즉시 적용. 가이드는 2회차부터 스킵.

**오디오**
- 100% WebAudio 절차 합성. 추력 = White Noise + Lowpass(출력에 따라 주파수 상승), 중력장 진입 = 60Hz 이하 Sine 서브베이스 페이드인, 플라이바이 성공 = High-pass 핑 시퀀스, 실패 = Sawtooth 파열.

## 6. 모듈 아키텍처

**렌더 파이프라인 결정: Canvas2D 유지, WebGL 기각.** 심사자는 160KiB로 잘린 '첫 선언부'를 읽는다. WebGL은 셰이더·버퍼 보일러플레이트가 선언부를 덮어 게임 로직을 가린다. Canvas2D `shadowBlur` + `'lighter'`로 1280×800에서 네온 블룸을 달성한다. (프레임 위험 시 블룸부터 강등)

```
main.ts                          (불변) 게임/스크린샷을 /output으로, dossier 생성
game/index.html                  진입점: 캔버스 1장 + module script 1개 (DOM HUD 최소)
game/src/config.js               CFG — 물리·경제·팔레트·모듈 상수 (단일 출처)
game/src/state.js                런타임 상태 트리 + localStorage 메타 (단일 진실 공급원)
game/src/math.js                 vec2, clamp, lerp, seededRandom, valueNoise2 (v20 noise/random 흡수)
game/src/orbit.js                케플러 궤도 위치/미래 경로, 중력장, 슬링샷 Δv
game/src/world.js                섹터 생성(게이트·항성·행성·혜성·핫스팟·계약), 궤도 틱, 플레어·전선
game/src/flight.js               추력·감쇠·연료·선체·충돌·비상 견인
game/src/scan.js                 스캔 펄스, 공개·발견 로그, 계약 마커
game/src/mining.js               플라이바이 판정, 화물, 인양, 과적
game/src/economy.js              LEG A/B 예측, 정산 점수, 격납고 적립·모듈
game/src/render/space.js         성운·항성·행성·궤도선·플레어·전선
game/src/render/ship.js          함선 델타, 추력 궤적, 슬링 밴드, 파티클
game/src/ui/hud.js               캔버스 HUD(게이지·아이콘·로그 3줄)
game/src/ui/screens.js           타이틀, 가이드, 디브리핑(정산), 견인 화면
game/src/ui/hangar.js            격납고 모듈 장착 + FTL식 노드 항로 지도
game/src/audio.js                WebAudio 신디사이저
game/src/main.js                 부트스트랩, rAF 루프, 입력, 화면 상태기계
```

**공개 인터페이스 (동결 대상)**

```js
// orbit.js
export function orbitPos(orbit, t) -> {x, y}
export function orbitPath(orbit, t, seconds, samples) -> Array<{x, y}>
export function gravityAt(celestials, p) -> {ax, ay, inWell}
export function slingshotDeltaV(ship, body, rp, thetaIn) -> {dv, banded}

// world.js
export function buildSector(seed) -> {gate, bodies[], hotspots[], contracts[]}
export function stepWorld(world, dt) -> void
export function routeOptions(world) -> [{id:'A', fuel, time, cargo, risk}, {id:'B', ...}]

// flight.js
export function stepFlight(ship, input, world, dt) -> {events[]}
export function applyDamage(ship, amount) -> void
export function tow(ship, world) -> void

// scan.js / mining.js
export function fireScan(world) -> {revealed[], cost}
export function stepScan(world, dt) -> void
export function stepMining(ship, world, dt) -> {hit, cargoGain, collision}

// economy.js
export function settle(world, ship) -> {rows[], total}
export function bankHangar(state, total) -> void
export function buyModule(state, id) -> boolean

// render/*, ui/*
export function drawSpace(ctx, world, cam, t) -> void
export function drawShip(ctx, ship, cam, t) -> void
export function drawHUD(ctx, state) -> void
export function drawScreen(ctx, state) -> void   // title|guide|debrief|tow|hangar
```

**데이터 흐름**: `main.js` 입력 → `flight.stepFlight` → `world.stepWorld`(궤도·이벤트) → `scan/mining` 판정 → `state` 갱신 → `render/*` + `ui/*` → rAF.

## 7. 워크트리 분업 (5개)

**0~15분: 통합 관리자가 공유 파일을 동결한다.** `config.js`, `state.js`, `index.html`, `main.js`, `CONTRACTS.md`(위 시그니처 사본) 5개를 먼저 커밋하고 `freeze/v1` 태그를 찍는다. 이후 어떤 워크트리도 이 5개를 수정하지 않는다(필요하면 통합 관리자에게 요청, 통합 단계에서만 반영).

| 워크트리 | 브랜치 / 경로 | 소유 파일 (수정 허용) | 읽기 전용 의존 | 목표 | 수용 기준 (측정) | 예상 |
|---|---|---|---|---|---|---|
| **WT1 core** | `wt/core` · `/data/home/b011-wt-core` | `game/src/math.js`, `orbit.js`, `flight.js` | `config.js`, `state.js` | 케플러 궤도·중력장·슬링샷 Δv·비행 적분 | `node probe-core.mjs`: ①원궤도 60초 후 위치 오차 <1u ②근지점 60u 통과 시 Δv 20~80 ③연료 100으로 풀추력 62±2초 ④dt 1/30·1/120에서 결과 편차 <2% | 90분 |
| **WT2 world** | `wt/world` · `/data/home/b011-wt-world` | `world.js`, `economy.js` | `config.js`, `state.js`, `orbit.js`(시그니처) | 동적 섹터·플레어·전선·LEG 예측·정산·격납고 | `node probe-world.mjs`: 시드 5개에서 ①천체 7~9 ②LEG A≠B ③예측 연료 오차 <5% ④정산 합계 = 행 합 ⑤모듈 4종 구매·적용 | 100분 |
| **WT3 interact** | `wt/interact` · `/data/home/b011-wt-interact` | `scan.js`, `mining.js` | `config.js`, `state.js` | 스캔 펄스·발견 로그·플라이바이 판정·충돌·과적 | `node probe-interact.mjs`: ①v=220·r=25 통과 시 화물 6~8 ②v=400 통과 시 hull −2.5 ③v=60 통과 시 화물 0(창 밖) ④스캔 2 연료 선차감·3회 로그 중복 0 ⑤쿨다운 6초 내 재판정 0 | 80분 |
| **WT4 art** | `wt/art` · `/data/home/b011-wt-art` | `render/space.js`, `render/ship.js` | `config.js`, `state.js` | 네온 블룸 성운·행성 링·궤도선·플레어·함선 델타·파티클 | `node probe-art.mjs`(헤드리스 캡처): ①색이 팔레트 6종 밖 0건 ②블룸 호출 ≤40/프레임 ③768×480 축소본에서 함선 실루엣 식별 ④100프레임 평균 <8ms | 100분 |
| **WT5 ui** | `wt/ui` · `/data/home/b011-wt-ui` | `ui/hud.js`, `ui/screens.js`, `ui/hangar.js`, `audio.js` | `config.js`, `state.js` | HUD·타이틀·디브리핑·격납고·사운드 | `node probe-ui.mjs`: ①타이틀→가이드→플레이→정산→격납고 상태 전이 ②HUD 글자 ≥14px ③F/R 문구가 HUD·타이틀 동일 ④AudioContext 노드 수 안정 | 100분 |

**충돌 방지 규칙**
1. 소유 파일 외 수정 금지. 위반은 머지 거부.
2. 새 파일이 필요하면 `CONTRACTS.md`에 등록하고 통합 관리자 승인 후에만 추가.
3. 공유 파일에 새 상수가 필요하면 `config.js` 대신 자기 파일 안 `const LOCAL = {...}`로 두고, 통합 때 승격 여부를 결정.
4. 모든 워크트리는 `git diff --stat main`으로 소유 파일만 바뀌었는지 자체 확인 후 PR.

## 8. 통합·검증

| 단계 | 규칙 | 실패 시 |
|---|---|---|
| 머지 순서 | `main` ← WT1 → WT2 → WT3 → WT4 → WT5 (각 머지 후 스모크) | 소유 밖 파일을 건드린 브랜치는 리베이스 후 재제출 |
| 스모크 | 방향키 가속→행성 근접(WT1) → 스캔으로 핫스팟 공개(WT3) → 고속 통과 화물 증가(WT3) → 네온 렌더(WT4) → 게이트 ENTER 정산(WT2) → 격납고 구매(WT5) | 해당 워크트리 즉시 핫픽스, 30분 내 미해결이면 그 브랜치 revert |
| 게이트 | `node main.ts` → `makefun check --kit … --repo …` **0 failed**(transcripts 제외 항목 포함) | 실패 항목의 파일만 롤백 |
| 스크린샷 | 1280×800, 3장, 각 ≤256KiB, `shots.json` 스테이징으로 결정론적 캡처 | 256KiB 초과 시 JPEG 품질 0.8→0.7 |
| 롤백 지점 | ①`freeze/v1` ②각 머지 직전 `main` ③v20 `e209353` | 최악의 경우 v20으로 복귀해 최소 수정만 얹고 제출 |

**머지 후 필수 확인**: 콘솔 에러 0, 네트워크 요청 0(DevTools offline), 100프레임 평균 프레임 <8ms, `game/` 파일 수 <60·총 <5MiB.

## 9. 일정 (T+200분, 마감 21:00)

| 시간 | 페이즈 | 체크포인트 | Cut line |
|---|---|---|---|
| 0~15 | 계약 동결 | `freeze/v1` 태그, 워크트리 5개 생성 | 15분 초과 시 워크트리 4개로 축소(WT3를 WT1에 흡수) |
| 15~105 | 병렬 구현 | 60분 중간 sync(인터페이스 이탈 점검) | WT1이 90분에 미완이면 단순 오일러 적분·중력만으로 강등 |
| 105~150 | 순차 통합 | 머지마다 스모크, 120분에 첫 플레이어블 | 150분에 플레이 불가면 마지막 정상 `main`으로 동결 |
| 150~180 | 검수·스크린샷 | `makefun check` 0 fail, 3장 캡처·육안 확인 | 180분에 캡처 실패 시 v20 스크린샷 재사용 금지 — 현재 빌드로만 |
| 180~200 | 마무리 | 10인 요구 체크(채굴·슬링샷·F/R·가이드), 제출 | 190분에 기능 동결, 안정성 우선 |

## 10. 리스크

| 위험 | 확률 | 영향 | 완화 |
|---|---|---|---|
| Canvas2D 프레임 예산 초과 | 높음 | 치명(게임성) | 파티클 ≤50, `shadowBlur`는 핵심 객체만, 8ms 예산 초과 시 블룸 강등 |
| 5개 워크트리 통합 실패 | 중간 | 높음 | 공유 파일 동결 + 소유권 규칙 + 머지마다 스모크 + 2단계 cut line |
| 소스 160KiB 캡 | 낮음 | 중간(구조 점수) | 파일당 ≤400줄, 선언부 상단 배치, 주석 최소 |
| 축소 시트 가독성 미달 | 중간 | 높음(첫인상) | 배경 `#0B0C10`, HUD 200% 확대, 768×480 리허설 캡처 |
| 채굴 루프가 다시 지루해짐 | 중간 | 치명(10/10 지적) | 플라이바이 속도 창을 HUD에 실시간 표시, 실패해도 다음 패스가 자연스럽게 이어짐 |
| transcript 게이트 | 낮음 | 치명(수상 자격) | 코드 작성은 opencode recorded 세션에서만, Gemini는 설계·검수 |
| 제출 시 레포 비공개 | 확정 | 치명(제출 불가) | 제출 전 `repo_public` 전환 또는 소스 번들 경로 결정 (§12) |

## 11. 워크트리 생성 명령 (1호기)

```bash
cd /data/home/b011-overhaul
git pull --ff-only
git tag freeze/v1 && git push origin freeze/v1
for w in core world interact art ui; do
  git worktree add -b wt/$w /data/home/b011-wt-$w freeze/v1
done
git worktree list
```

각 워크트리 작업자는 자기 디렉터리에서 opencode recorded 세션을 시작한다:
`opencode run --auto --model opencode/iceman-free --dir /data/home/b011-wt-<name> "$(cat /data/home/b011-prep/wt-<name>.txt)"`

## 12. 제출 제약 (통합 관리자 필독)

- `makefun check`가 `repo_public`을 **at submission** 항목으로 검사한다: 제출 시점에 저장소가 공개여야 한다. 현재 `tau-breath/b011-overhaul`은 비공개이므로, 제출 전에 (a) 공개 전환 또는 (b) 공개 레포/소스 번들 중 하나를 사장님이 결정해야 한다. `repo_created_after_open`은 통과(2026-12-07 생성), 마감 `2026-12-07T12:00:00Z`.
- `transcripts_present`는 번들 없이는 항상 실패한다. 제출 파이프라인: `bundle --repo … --opencode-dir /data/home/.local/share/opencode --out …` → `check --transcripts …`.
- `main.ts` 저자 줄, `vendor/makefun-game.ts` 불변, 스크린샷 3장 규격(≤256KiB, 1280×800)은 v20과 동일.

## 13. 수용 체크리스트 (마감 전)

- [ ] 1 런에서 정지 없이 채굴이 성립한다 (플라이바이 속도 창 HUD 표시)
- [ ] 슬링샷이 실제로 Δv를 주고 `SLINGSHOT +n`이 화면에 뜬다
- [ ] F=연료 / R=수리 완전 분리, 자동 폴백 없음
- [ ] 항성 열 피해가 위치 기준으로 발생한다
- [ ] 가이드가 정산에서 끝나고 무적 구간이 유한하다 (2회차 스킵)
- [ ] LEG A/B가 항상 다른 천체이고 미탐사 값이 새지 않는다
- [ ] 격납고 모듈이 점수와 무관하게 빌드만 바꾼다
- [ ] 스크린샷 3장이 768×480에서 읽힌다
- [ ] `makefun check` 0 failed(번들 포함)
