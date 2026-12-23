# 정모 마감 구조 및 운영 가이드 (HELP)

이 문서는 **badminton-app**의 수동 마감(`MANUAL_CLOSE`)과 자동 마감(`AUTO_CLOSE`)을 별도 진입점(API 라우트)으로 분리해 설계한 이유와, 카카오 토큰 DB 저장 구조, `cron_run_logs` 진단 로깅 및 운영 시 확인 사항을 정리한 가이드입니다.

## 1. 핵심 구조 요약

실제 마감 데이터 처리 로직(중복 정모 확인, 출석 집계, 당일 선수 초기화, 감사/진단 로그 기록, 카카오 알림)은 공통 코어 함수에 하나로 모아 두고, 외부 진입점(API 라우트)만 분리한 구조입니다.

- **공통 코어 로직**: `lib/gathering-close.ts` (`executeGatheringClose`)
- **알림 발송 및 갱신**: `lib/kakao-notify.ts` (`sendKakaoCloseNotificationWithMeta`, `notifyCloseWithMeta`, `sendKakaoCloseNotification`, `notifyCloseSafe`)
- **동적 토큰 저장소**: `lib/kakao-token-store.ts` (`loadKakaoTokens`, `saveKakaoTokens`)
- **자동 마감 진단 로그**: `lib/cron-run-log.ts` (`insertCronRunLog`, `formatKstTimestamp`)
- **수동 마감 진입점**: `app/api/admin/close-gathering/route.ts` (`/admin/courts` 화면의 **오늘의 정모 종료** 버튼)
- **자동 마감 진입점**: `app/api/cron/auto-close/route.ts` (`vercel.json`의 22:00 KST Cron 스케줄)

## 2. 수동 마감과 자동 마감을 분리한 이유

### ① 인증 및 보안 경계 분리

- **수동 마감 (`MANUAL_CLOSE`)**: 브라우저에서 요청하므로 `admin_session` 쿠키와 DB 세션 만료 여부를 검증합니다.
- **자동 마감 (`AUTO_CLOSE`)**: 브라우저 세션이 없는 서버 스케줄러(Vercel Cron)가 호출하므로 `Authorization: Bearer ${CRON_SECRET}` 토큰으로 인증합니다.

### ② 마감 정책과 예외 처리 차이

- **수동 마감**: 진행 중인 코트(`activeCourts.length > 0`)가 있으면 `409 active_games_exist`를 반환해 운영자가 경기 종료 여부를 직접 확인하도록 막습니다.
- **자동 마감**: `lobby` 대기 상태 필터를 쓰지 않고(`requireLobbyPlayers: false`), `players` 테이블에 선수가 1명 이상 존재하면 남아 있는 진행 중 코트와 선수를 선종료 처리하고 당일 정모를 마감합니다.

### ③ 감사 로그 및 진단 로그 분리

- **`admin_access_logs` (감사 로그)**: 기존과 동일하게 마감 성공/중복/실패의 행위자(`admin_id` vs `SYSTEM_CRON`)와 액션 타입(`MANUAL_CLOSE` vs `AUTO_CLOSE`)을 기록합니다.
- **`cron_run_logs` (운영 진단 로그)**: 자동 마감(`AUTO_CLOSE`)의 진입 시각(KST), `UNAUTHORIZED` / `SKIPPED_NO_PLAYERS` / `CLOSED` / `DUPLICATE` / `ERROR` 상태, 선수·코트 수, 카카오 `401` 토큰 갱신/재시도 플래그, 워커 IP/User-Agent를 보관해 Vercel Runtime Logs 보존 한계를 보완합니다.
- 카카오톡 **'나에게 보내기'** 알림 문구도 `[수동 마감(버튼)]`과 `[자동 마감(22:00)]`으로 나뉘어 어떤 경로로 실행되었는지 즉시 파악할 수 있습니다.

### ④ 장애 격리와 응답 성격 분리

- **수동 마감**: 관리자 UI에서 즉시 HTTP 상태 코드(`httpStatus`)와 팝업 피드백을 받아야 합니다.
- **자동 마감**: 무인증 호출 차단 및 중복 실행 방지가 최우선이며, 실행 결과는 `/admin/access-logs`, Supabase `cron_run_logs`, 카카오톡 알림으로 사후 확인합니다.

## 3. 한눈에 비교하기

| 구분 | 수동 마감 (`MANUAL_CLOSE`) | 자동 마감 (`AUTO_CLOSE`) |
| :--- | :--- | :--- |
| **API 경로** | `/api/admin/close-gathering` (`POST`) | `/api/cron/auto-close` (`GET`) |
| **호출 주체** | 관리자 화면 (`/admin/courts`) | Vercel Cron (`0 14 * * *` UTC = 22:00 KST) |
| **인증 방식** | `admin_session` httpOnly 쿠키 + DB 세션 검증 | `CRON_SECRET` Bearer 토큰 |
| **진행 중 경기 처리** | 마감 불가 (`409 active_games_exist`) | 강제 선종료 후 마감 진행 |
| **대기 선수 확인** | 전체 참여 선수 0명 여부만 확인 | `lobby` 조건 없이 `players` 테이블에 1명 이상 존재 시 실행 |
| **로그 행위자** | 로그인한 관리자 ID | `SYSTEM_CRON` |
| **로그 저장 위치** | `admin_access_logs` | `admin_access_logs` + `cron_run_logs` (스킵/인증 실패/토큰 플래그 포함) |
| **결과 확인 위치** | 화면 팝업, `/admin/access-logs`, 카카오톡 | `/admin/access-logs`, Supabase `cron_run_logs`, 카카오톡 |

## 4. 카카오 토큰 DB 저장 및 자동 갱신 구조

Vercel 환경 변수는 런타임에 코드로 덮어쓸 수 없기 때문에, **고정 키**와 **동적 토큰**의 저장 위치를 분리했습니다.

- **Vercel 환경 변수(고정값)**: `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`
- **Supabase DB `kakao_tokens` 테이블(동적 값)**: `access_token`(6시간), `refresh_token`(약 60일)
  - RLS를 활성화하고 별도 정책을 두지 않아 서버(`supabaseAdmin`)만 접근합니다.
  - 알림 발송 시 `loadKakaoTokens()`로 DB에서 토큰을 읽으며, DB가 비어 있을 때만 `process.env`를 초기 fallback으로 사용합니다.
  - `401` 만료 응답 시 `refresh_token`과 `KAKAO_CLIENT_SECRET`으로 재발급하고 `saveKakaoTokens()`로 DB를 즉시 갱신합니다.
  - `refresh_token` 자체 만료(약 60일)나 계정 연결 해제 시에만 최초 1회 재발급해 DB에 다시 넣어 주면 됩니다.

## 5. 운영 체크리스트

1. **수동 마감 테스트**: 진행 중인 코트가 없는 상태에서 `/admin/courts` → **오늘의 정모 종료** 클릭 → 카카오톡 수신 및 `/admin/access-logs`의 `MANUAL_CLOSE` 로그 확인.
2. **자동 마감 테스트**: 당일 중복 정모가 없는 상태에서 22:00 KST 자동 실행 결과 확인(또는 `/api/cron/auto-close` 수동 호출) → `AUTO_CLOSE` 로그, `cron_run_logs` 상태 및 카카오톡 수신 확인.
3. **카카오 토큰 갱신 확인**: Supabase `kakao_tokens` 테이블(`id = 'default'`)에 초기 토큰이 저장되어 있고 RLS가 활성화되어 있는지 확인하며, 만료 갱신 후 `updated_at` 및 `cron_run_logs`의 `token_refreshed` / `retry_ok` 값을 점검합니다.

## 6. 실제 동작 순서

1. **스케줄러 → `gathering-close.ts`**: Vercel Cron이 `/api/cron/auto-close`를 호출해 진입 시각(`startedAtKst`)을 고정하고 `executeGatheringClose()`를 실행합니다. (`CRON_SECRET` 불일치 시 `admin_access_logs` 및 `cron_run_logs`에 `UNAUTHORIZED` 기록)
2. **선수 확인 및 마감 처리**: `players`가 0건이면 `cron_run_logs`에 `SKIPPED_NO_PLAYERS`를 기록하고 종료하며, 1명 이상이면 진행 중 코트 선종료, 정모·출석 저장, `players` 초기화를 수행합니다.
3. **DB 토큰 조회 및 1차 발송**: `notifyCloseWithMeta()` 내부에서 `loadKakaoTokens()`로 최신 토큰을 읽고 `postMemo()`로 나에게 보내기를 시도합니다.
   - `200 OK`면 즉시 `sent: true` 반환
   - `401`이 아니면 재시도 없이 에러 메시지와 함께 `sent: false` 반환
4. **401일 때만 토큰 갱신·저장**: `refreshKakaoToken()`으로 새 토큰을 요청하고, 성공하면 `saveKakaoTokens()`로 DB를 덮어쓴 뒤 `tokenRefreshed: true`를 기록합니다.
5. **2차 발송 및 진단 기록**: 새 `access_token`으로 `postMemo()`를 딱 1번 더 호출하고, `retryAttempted`, `retryOk`, `notifyOk`, `errorMessage` 메타데이터를 `cron_run_logs`에 함께 저장합니다.