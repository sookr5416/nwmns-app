# 🏸 배드민턴 클럽 관리 시스템 (badminton-app)

배드민턴 소모임의 **실시간 코트/대기 배정**, **정모 일정 및 출석 기록 관리**, **회원/탈퇴자 명단 관리**, **관리자 보안·활동 로그 추적**을 한 곳에서 운영하는 웹 애플리케이션입니다.

---

## 1. 프로젝트 목적

- **현장 운영 자동화**: 정모 현장에서 수기·엑셀로 하던 코트 배정, 대기 순번 관리, 경기 시간 타이머, 게스트 현장 등록을 실시간 웹 화면으로 전환합니다.
- **공정한 게임 배분**: 누적 게임 수, 마지막 경기 종료 시각(휴식 시간), 급수·성별 밸런스, 중복 파트너 횟수를 고려한 **4인 추천 매칭**으로 편중 없는 게임 운영을 돕습니다.
- **회원 및 출석 데이터 통합**: 정모 종료(마감) 시 현장 참여 데이터를 기반으로 정회원·게스트 출석을 자동 집계하고, 월별 출석 통계·탈퇴 복구 이력을 체계적으로 관리합니다.
- **안전한 관리자 운영**: `httpOnly` 쿠키 기반 세션 인증, 미들웨어 접근 차단, 브루트포스 방어, 모든 주요 CRUD 활동 로그 기록을 통해 운영 보안을 강화합니다.

---

## 2. 기술 스택 (Tech Stack)

| 구분 | 사용 기술 / 버전 | 용도 |
| :--- | :--- | :--- |
| **Framework** | Next.js `16.2.12` (App Router) | 풀스택 웹 프레임워크 및 API Route Handlers |
| **Language** | TypeScript `5` | 정적 타입 정의 (`Player`, `Court` 등) |
| **UI / Styling** | React `19.2.4`, Tailwind CSS `4` | 반응형 UI 및 컴포넌트 기반 화면 구성 |
| **Database / Realtime** | Supabase (`@supabase/supabase-js ^2.110.9`) | PostgreSQL 데이터 저장 및 `postgres_changes` 실시간 구독 |
| **Auth / Security** | `bcryptjs ^3.0.3`, `httpOnly` Cookie, Next.js Middleware | 비밀번호 해시 검증, 세션 토큰 관리, 관리자 경로 보호 |

---

## 3. 프로젝트 디렉토리 구조

```text
badminton-app/
├── app/
│   ├── page.tsx                       # 사용자용 실시간 코트 현황판 & 관리자 로그인 모달
│   ├── layout.tsx                     # 루트 레이아웃 (Geist 폰트, 글로벌 CSS)
│   ├── globals.css                    # Tailwind CSS 설정
│   ├── types/
│   │   └── index.ts                   # 공통 타입 (Player, Court)
│   ├── components/
│   │   ├── CourtSection.tsx           # 코트/대기/레슨/종료 슬롯 보드 (관리자/사용자 공용)
│   │   ├── LobbyPanel.tsx             # 게스트 현장 등록 폼 & 로비 대기 선수 패널
│   │   ├── CustomPopup.tsx            # 공통 알림/확인 팝업 모달
│   │   └── AdminActivityTracker.tsx   # 브라우저 창 닫기(WINDOW_CLOSE) 감지 컴포넌트
│   ├── admin/
│   │   ├── layout.tsx                 # 관리자 공통 레이아웃 (세션 검증, 사이드바, 로그아웃)
│   │   ├── courts/page.tsx            # 코트 및 대기 배정 (드래그&드롭, 실행 취소, 추천 매칭, 정모 마감)
│   │   ├── members/page.tsx           # 회원 명단 관리 (다중 검색, 즐겨찾기, 등록/수정/삭제)
│   │   ├── attendance/page.tsx        # 정모 일정 관리 (일정 CRUD, 참석 명단 조회/수정)
│   │   ├── member-attendance/page.tsx # 회원별 월간 출석 현황 (달력 팝업, CSV 엑셀 다운로드)
│   │   ├── member-delete/page.tsx     # 탈퇴 회원 관리 (단일/일괄 복구, 영구 삭제)
│   │   └── access-logs/page.tsx       # 관리자 접속 및 활동 로그 통합 조회
│   └── api/
│       └── admin/
│           ├── login/route.ts         # 관리자 로그인 (bcrypt 검증, 5회 실패 잠금, 쿠키 발급)
│           ├── auth/route.ts          # 세션 유효성 검증(GET) 및 로그아웃(POST)
│           └── log/route.ts           # 관리자 활동 로그 기록
├── lib/
│   ├── supabase.ts                    # 클라이언트용 Supabase (Anon Key)
│   └── supabaseAdmin.ts               # 서버 API 전용 Supabase (Service Role Key)
└── middleware.ts                      # /admin/:path* 경로 미들웨어 보호
```

---

## 4. 주요 기능 상세

### ① 사용자 화면 (`/`)
- **실시간 코트 현황**: Supabase Realtime 구독을 통해 게임 코트와 대기 코트 배정 현황을 실시간으로 표시합니다.
- **경과 시간 알림**: 진행 중인 게임의 타이머를 표시하며, 15분 경과(`15분+`) 및 20분 경과(`교대`) 상태를 색상 배지로 안내합니다.
- **내 이름 검색**: 검색어 입력 시 코트 내부의 해당 선수 박스만 강조 표시되어 본인 차례를 빠르게 찾을 수 있습니다.
- **관리자 로그인 진입**: 우측 하단 `⚙️` 버튼을 통해 관리자 로그인 모달을 호출합니다.

### ② 코트 및 대기 배정 (`/admin/courts`)
- **코트/대기 관리**: 게임 코트·대기 코트 추가 및 삭제(최소 2개 유지, 최대 8개), 코트 이름 실시간 수정.
- **게스트 현장 등록 & 회원 불러오기**: 게스트는 이름/성별/급수만으로 간편 등록하며, 기존 정회원은 검색 및 즐겨찾기 드로어에서 즉시 로비로 추가합니다.
- **대기 선수 정렬 및 배정**: 경기 수 오름차순 / 대기 시간 내림차순 / 이름순 정렬, 드래그 앤 드롭 및 클릭 기반 배정.
- **추천 4인 매칭(`⭐`)**: 대기 상위 풀(최대 10명)에서 성별 균형(남2/여2 우선), 2:2 팀 평균 급수 차이, 중복 파트너 횟수, 누적 경기 수를 계산해 최적 4인 조합을 추천하고 빈 대기 코트에 자동 배정합니다.
- **대기 코트 단체 이동**: 대기 코트 인원을 게임 코트로 일괄 이동하며, 앞 대기 코트가 비어 있을 때만 뒷 대기 코트 인원을 순차적으로 당깁니다.
- **실행 취소(Undo)**: 최대 15단계까지 상태 스냅샷을 저장해 코트 추가/삭제, 선수 이동, 추천 배정, 경기 종료 등을 되돌립니다.
- **경기 타이머 및 정모 마감**: 경기 시작/종료 시 누적 게임 수와 마지막 종료 시각, 중복 파트너 카운트를 갱신합니다. 정모 마감 시 `gatherings`, `attendances`, `guest_attendances`에 자동 기록하고 당일 `players` 데이터를 비웁니다.

### ③ 회원·정모·출석·탈퇴 관리 (`/admin/*`)
- **회원 명단 관리 (`/admin/members`)**: 이름/생일(월)/성별/급수/가입월/비고/즐겨찾기 다중 검색, 컬럼 정렬, 페이지네이션, 회원 등록·수정·권한(운영진/일반) 변경·즐겨찾기 토글, 삭제(출석 이력이 있으면 `del_type='Y'` 비활성화 처리).
- **정모 일정 관리 (`/admin/attendance`)**: 정모 일정 등록·수정·삭제, 정모별 참석 정회원/게스트 명단 확인 및 2단 분할 명단 수정 모드.
- **회원별 출석 관리 (`/admin/member-attendance`)**: 월별 참석 횟수 조회, 지정 횟수 이하 저참석자 필터, 회원별 참석 달력 팝업, 한글 깨짐 방지 BOM 포함 **CSV(엑셀) 다운로드**.
- **탈퇴 회원 관리 (`/admin/member-delete`)**: 탈퇴자 조회, 단일/체크박스 일괄 복구(재등록 가입일자 지정), 출석 기록 포함 영구 삭제.
- **로그 관리 (`/admin/access-logs`)**: 로그인/로그아웃/창 닫기/회원·정모 변경 이력 다중 검색, 접속 IP 및 기기 환경, 변경 상세 내역 조회.

---

## 5. 데이터베이스(Supabase) 테이블 구성

| 테이블명 | 주요 역할 및 컬럼 |
| :--- | :--- |
| **`players`** | 당일 현장 참여 선수 (`id`, `name`, `age`, `gender`, `grade`, `count`, `status`, `role`, `last_game_end_time`) |
| **`courts`** | 코트 및 슬롯 정보 (`id`, `title`, `type`[`game`/`wait`/`lesson`/`end`], `order_idx`, `start_time`) |
| **`members`** | 정회원 마스터 (`id`, `name`, `age`, `gender`, `grade`, `role`, `created_at`, `del_type`, `del_reason`, `att_reason`, `is_favorite`) |
| **`gatherings`** | 정모 일정 (`id`, `gathering_date`, `location`, `start_time`, `memo`) |
| **`attendances`** | 정회원 출석 기록 (`id`, `gathering_id`, `member_id`, `attended_date`) |
| **`guest_attendances`** | 게스트 출석 기록 (`id`, `name`, `age`, `gender`, `grade`, `gathering_id`, `attended_date`) |
| **`admin`** | 관리자 계정 및 세션 (`admin_id`, `admin_pw`[bcrypt], `session_token`, `token_expires_at`) |
| **`admin_access_logs`** | 접속·활동 감사 로그 (`id`, `admin_id`, `status`, `action_type`, `path`, `ip_address`, `user_agent`, `failure_reason`, `created_at`) |

---

## 6. 보안 아키텍처

* **1. 미들웨어 1차 접근 차단 (`middleware.ts`)**
  * 정상 로그인 시 발급되는 `admin_session` 쿠키가 없으면 관리자 페이지(`/admin/:path*`)로 진입할 수 없도록 서버 단계에서 리다이렉트 처리합니다.
  * 클라이언트 화면이 먼저 렌더링되거나 소스 코드가 불필요하게 전달되는 것을 1차적으로 방지합니다.

* **2. `httpOnly` 쿠키 기반 세션 관리**
  * 기존 `sessionStorage`는 브라우저 개발자 도구나 악성 스크립트(XSS)를 통해 토큰이 노출·탈취될 수 있다는 단점이 있습니다.
  * 자바스크립트에서 직접 접근할 수 없는 `httpOnly` 쿠키로 전환해 토큰 노출을 막고, 서버에서 DB 토큰 일치 및 만료 시간(12시간)을 검증합니다.

* **3. 무차별 대입(브루트포스) 및 계정 유추 방어**
  * 무작위 비밀번호 대입 공격을 막기 위해 5분 내 5회 연속 로그인 실패 시 요청을 차단(`429`)합니다.
  * 존재하지 않는 아이디에도 더미 해시(`DUMMY_HASH`) 비교를 수행해 응답 시간 차이를 줄입니다.

* **4. 클라이언트 / 서버 Supabase 키 분리**
  * 기존 클라이언트(`anon`) 키만 사용하면 브라우저에 노출되는 환경 특성상 민감한 정보 보호에 한계가 있습니다.
  * 관리자 인증·세션 검증·활동 로그 기록 등 권한이 필요한 처리는 서버 전용 키(`SUPABASE_SERVICE_ROLE_KEY`, `supabaseAdmin`)로 분리해 API 라우트 내부에서만 실행합니다.

---

## 7. 환경 변수 설정 (`.env.local`)

실제 키 값은 저장소에 커밋하지 않고 `.env.local`에만 보관합니다.

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

---

## 8. 실행 방법

```bash
npm install
npm run dev
```

브라우저에서 `http://localhost:3000`으로 접속합니다.