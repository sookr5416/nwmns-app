| 번호 | 날짜 | 구분 | 오류 내용 | 수정 사항 | 수정 파일 | 상태 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | 2026.07.28 | 배포 | - | 초기 버전 배포 | - | ○ |
| 2 | 2026.07.28 | 기능 추가 | - | 전체 대기 선수 목록 'X' 버튼 삭제, 전체 인원 수 표시 | `app/page.tsx` | ○ |
| 3 | 2026.07.28 | 기능 추가 | - | 모바일 표준화, 전체 대기 선수 클릭 이동 기능 추가, 선수 등록 접기/펼치기 추가 | `app/page.tsx` | ○ |
| 4 | 2026.07.28 | 오류 수정 | 코트 종료 시 4명이 아닌 경우에도 종료 가능 | 해당 코트에 4명이 아닌 경우 경기 시작/종료 불가 처리 | `app/page.tsx` | ○ |
| 5 | 2026.07.29 | 기능 추가 | - | 구글 시트 데이터 전송, 코트 기본 크기 변경, 코트 이름 실시간 변경 추가 | `app/page.tsx` | ○ |
| 6 | 2026.07.29 | UI/UX 개선 | - | 관리자·사용자 화면 명칭 변경, 선수 등록 패널 크기 변경 | `app/page.tsx` | ○ |
| 7 | 2026.07.29 | 기능 추가 | - | 레슨 코트 추가(인원 제한 없음, 사용자 모드 미노출) | `app/page.tsx` | ○ |
| 8 | 2026.07.29 | 기능 추가 | - | 경기 시간 타이머 및 경기 시작 버튼 생성 | `app/page.tsx` | ○ |
| 9 | 2026.07.29 | 배포 | - | `app/page.tsx` 화면 코드 컴포넌트 세분화 | `app/page.tsx`<br>`app/components/AdminSidebar.tsx`<br>`app/components/CourtSection.tsx` <br>`app/types/index.ts` | ○ |
| 10 | 2026.07.29 | 오류 수정 | 게임 중인 코트가 있어도 종료/전송 버튼 실행 가능 | 진행 중인 경기가 있을 때 버튼 비활성화 제어 추가 | `app/page.tsx` | ○ |
| 11 | 2026.07.29 | 배포 | - | 주요 코드 주석 추가 | `app/page.tsx` <br>`app/components/AdminSidebar.tsx`<br>`app/components/CourtSection.tsx`<br>`app/types/index.ts` | ○ |
| 12 | 2026.07.30 | 기능 추가 | - | 관리자 메뉴 추가(회원 명단 관리, 정모 일정 관리, 회원별 출석 관리) | `app/admin/attendance/page.tsx`<br>`app/admin/courts/page.tsx`<br>`app/admin/member-attendance/page.tsx`<br>`app/admin/members/page.tsx`<br>`app/components/CourtSection.tsx`<br>`app/components/CustomPopup.tsx`<br>`app/components/LobbyPanel.tsx`<br>`app/page.tsx` | ○ |
| 13 | 2026.07.31 | 기능 추가 | - | 관리자 모드 진입 버튼 생성 | `app/components/LobbyPanel.tsx`<br>`app/page.tsx` | ○ |
| 14 | 2026.07.31 | 오류 수정 | 관리자 페이지 URL 직접 접근 시 진입 가능 | 세션 검사 로직 추가 | `app/admin/layout.tsx`, `app/page.tsx` | ○ |
| 15 | 2026.08.03 | 오류 수정 | 모임 참석 테이블 특정 컬럼 `null` 처리 현상 | 저장/처리 로직 순서 변경 | `app/admin/attendance/page.tsx` | ○ |
| 16 | 2026.08.04 | 기능 추가 | - | 선수 마지막 경기 시간 파악, 회원 급수 수정, 정모 장소·시간·비고 수정 추가 | `app/admin/attendance/page.tsx`<br>`app/admin/courts/page.tsx`<br>`app/admin/member-attendance/page.tsx`<br>`app/admin/members/page.tsx`<br>`app/components/CourtSection.tsx`<br>`app/components/LobbyPanel.tsx`<br>`app/types/index.ts` | ○ |
| 17 | 2026.08.04 | 기능 추가 | - | 3경기 이상 같이 뛴 선수 표시, 정모 삭제 시 연관 테이블 삭제, 종료 코트 추가 | `app/admin/attendance/page.tsx`<br>`app/admin/courts/page.tsx`<br>`app/components/CourtSection.tsx` | ○ |
| 18 | 2026.08.04 | 기능 추가 | - | 팝업 첫 포커스 '확인' 버튼 지정, 전체 대기 선수 정렬 순서 버튼 추가 | `app/admin/attendance/page.tsx`<br>`app/admin/courts/page.tsx`<br>`app/admin/layout.tsx`<br>`app/admin/member-attendance/page.tsx`<br>`app/admin/members/page.tsx`<br>`app/components/CustomPopup.tsx`<br>`app/components/LobbyPanel.tsx`<br>`app/page.tsx` | ○ |
| 19 | 2026.08.04 | 배포 | - | 디자인 통일화 및 회원 명단 수정/삭제 기능 반영 | `app/admin/attendance/page.tsx`<br>`app/admin/courts/page.tsx`<br>`app/admin/member-attendance/page.tsx` | ○ |
| 20 | 2026.08.04 | 오류 수정 | 오늘의 정모 종료 시 중간 이탈 가능, 3회 이상 같이 뛴 선수 중복 표시 오류 | 비동기 처리 보완 및 중복 표시 로직 수정 | `app/admin/courts/page.tsx`<br>`app/components/CourtSection.tsx`<br>`app/components/LobbyPanel.tsx` | ○ |
| 21 | 2026.08.05 | 기능 추가 | - | 종료 코트 사용자 모드 비노출, 회원 삭제 시 비활성화(`del_type`) 보관 및 조회 쿼리 수정, 삭제 사유 컬럼 추가, 모임장·운영진 삭제 버튼 비활성화 | `app/admin/courts/page.tsx`<br>`app/admin/layout.tsx`<br>`app/admin/member-attendance/page.tsx`<br>`app/admin/members/page.tsx`<br>`app/components/CourtSection.tsx` | ○ |
| 22 | 2026.08.06 | 기능 추가 | - | 회원별 출석 관리 월간 참여 기록 팝업 추가 | `app/admin/attendance/page.tsx`<br>`app/admin/member-attendance/page.tsx` | ○ |
| 23 | 2026.08.06 | 기능 추가 | - | 회원 등록 시 탈퇴자 명단 확인 후 재가입/복구 또는 신규 가입 처리 추가 | `app/admin/member-attendance/page.tsx`<br>`app/admin/members/page.tsx` | ○ |
| 24 | 2026.08.06 | UI/UX 개선 | - | 게스트 뱃지 스타일 개선 | `app/admin/attendance/page.tsx` | ○ |
| 25 | 2026.08.18 | 기능 추가 | - | 회원별 출석 참석 횟수 기준 검색 유동화 | `app/admin/member-attendance/page.tsx` | ○ |
| 26 | 2026.08.18 | 기능 추가 | - | 회원 명단·회원별 출석 비고 컬럼 및 검색 조건 추가 | `app/admin/member-attendance/page.tsx`<br>`app/admin/members/page.tsx` | ○ |
| 27 | 2026.08.20 | 기능 추가 | - | 코트 화면 네트워크 오류 대비 롤백 처리, 회원 삭제 시 즉시 물리 삭제 대신 비활성화 분기 | `app/admin/courts/page.tsx`<br>`app/admin/members/page.tsx` | ○ |
| 28 | 2026.08.20 | 기능 수정 | - | 경기 종료 시 자동 이동 제거 및 대기 코트 이동 버튼 추가, 모바일 한 줄 2코트 배치 | `app/admin/courts/page.tsx`<br>`app/components/CourtSection.tsx` | ○ |
| 29 | 2026.08.20 | 오류 수정 | 사이트 이탈 시 중복 매칭 체크 데이터 손실 | 로컬 스토리지 저장 연동으로 변경 | `app/admin/courts/page.tsx`<br>`app/components/CourtSection.tsx` | ○ |
| 30 | 2026.08.20 | 기능 추가 | - | 로그인 시 세션 토큰 발급 및 검증 흐름 추가 | `app/admin/layout.tsx`, `app/page.tsx`<br>`app/api/admin/login/route.ts`<br>`app/api/admin/auth/route.ts` | ○ |
| 31 | 2026.09.02 | 기능 추가 | - | 탈퇴 회원 복구 시 가입일자 지정 기능 추가, 회원별 출석 CSV(엑셀) 다운로드 추가 | `app/admin/member-attendance/page.tsx`<br>`app/admin/member-delete/page.tsx` | ○ |
| 32 | 2026.10.20 | 오류 수정 | 회원 등록 시 가입 일자 `00:00:00` 고정으로 정렬 순서 어긋남 | 가입 일자 시각을 현재 시각 기준으로 저장하도록 변경 | `app/admin/members/page.tsx` | ○ |
| 33 | 2026.10.27 | UI/UX 개선 | - | 테이블·그리드 너비 고정으로 레이아웃 흔들림 개선 | 관리자 페이지 전반 | ○ |
| 34 | 2026.10.27 | 기능 추가 | - | `bcryptjs` 기반 관리자 비밀번호 암호화 적용 | `package.json`, `package-lock.json`<br>`app/api/admin/login/route.ts` | ○ |
| 35 | 2026.11.05 | 기능 추가 | 게임 코트만 추가 가능 | 게임 코트·대기 코트 선택 팝업 추가 | `app/admin/courts/page.tsx`<br>`app/components/CourtSection.tsx` | ○ |
| 36 | 2026.11.05 | 기능 추가 | - | 관리자 접속 및 활동 로그 관리 페이지 및 기록 API 추가 | `app/admin/access-logs/page.tsx`<br>`app/api/admin/log/route.ts`<br>`app/components/AdminActivityTracker.tsx` | ○ |
| 37 | 2026.11.06 | 기능 추가 | - | 회원·정모·탈퇴 복구/영구삭제 활동 로그 및 로그인 보안 강화 추가 | `middleware.ts`<br>`app/api/admin/login/route.ts`<br>`app/admin/members/page.tsx`<br>`app/admin/attendance/page.tsx`<br>`app/admin/member-delete/page.tsx` | ○ |
| 38 | 2026.11.17 | 기능 추가 | - | 페이지네이션 10단위 블록 표시, 운영진 권한 부여/해제 로그 기록 추가 | `app/admin/access-logs/page.tsx`<br>`app/admin/attendance/page.tsx`<br>`app/admin/member-attendance/page.tsx`<br>`app/admin/member-delete/page.tsx`<br>`app/admin/members/page.tsx` | ○ |
| 39 | 2026.11.24 | 오류 수정 | 회원 출석 상세 보기 팝업 미호출 현상 | 팝업 상태 및 달력 렌더링 로직 수정 | `app/admin/member-attendance/page.tsx` | ○ |
| 40 | 2026.12.08 | 기능 추가 | - | 자주 찾는 회원 즐겨찾기 기능 추가 및 로그 추적 로직 정비 | `app/admin/access-logs/page.tsx`<br>`app/admin/courts/page.tsx`<br>`app/admin/members/page.tsx`<br>`app/admin/layout.tsx`<br>`app/api/admin/log/route.ts`<br>`app/components/AdminActivityTracker.tsx` | ○ |
| 41 | 2026.12.11 | 기능 추가 | - | 실행 취소(Undo) 스택 및 4인 추천 매칭 팝업·자동 배정 추가 | `app/admin/courts/page.tsx`<br>`app/components/LobbyPanel.tsx` | ○ |
| 42 | 2026.12.11 | 기능 추가 | - | 경기 15/20분 경과 강조 표시 및 사용자 화면 선수 검색 하이라이트 추가 | `app/page.tsx`<br>`app/components/CourtSection.tsx` | ○ |
| 43 | 2026.12.11 | 기능 수정 | - | 회원 명단 테이블 행에서 바로 삭제 실행 가능하도록 버튼 배치 변경 | `app/admin/members/page.tsx` | ○ |
| 44 | 2026.12.16 | 기능 수정 | - | 게스트 현장 등록 시 생년월일 입력칸 및 필수 검증 제거 | `app/admin/courts/page.tsx`<br>`app/components/LobbyPanel.tsx` | ○ |
| 45 | 2026.12.17 | 오류 수정 | 로그아웃 시 활동 로그의 `admin_id`가 `UNKNOWN`으로 기록됨 | 로그아웃 API에서 쿠키 삭제 전 `admin_id` 조회 및 `LOGOUT` 로그 선기록으로 순서 변경 | `app/api/admin/auth/route.ts`<br>`app/admin/layout.tsx` | ○ |
| 46 | 2026.12.17 | 오류 수정 | 대기 코트 단체 이동 시 뒷 순번 선수 누락 | `order_idx` 기준 실제 앞 대기 코트 참조 및 빈 코트 조건으로 수정 | `app/admin/courts/page.tsx` | ○ |
| 47 | 2026.12.17 | 데이터 정비 | 탈퇴 회원 복구 시 `created_at` 시간 포맷 불일치 | 현재 시각 기준 UTC(`Z`) 포맷으로 통일 및 안내 문구 수정 | `app/admin/member-delete/page.tsx` | ○ |
| 48   | 2026.12.17           | 기능 추가       | -                                  | 23시에 회원 명단 테이블에 선수가 등록되어있다면 자동 모임 종료                                     | `vercel.json`<br>`app/admin/access-logs/page.tsx`<br>`app/api/cron/auto-close/route.ts`<br>`vercle에 환경변수 추가`<br>`.env.local에 환경변수 추가`                                   | ○   |
| 49     | 2026.12.18                     | 기능 추가            | -                                  | 당일 모임 종료 시에 카카오톡 내게보내기로 알람 전송                                                                         | `app/admin/access-logs/page.tsx`<br>`app/admin/courts/page.tsx`<br>`app/api/admin/close-gathering/route.ts`<br>`app/api/cron/auto-close/route.ts`<br>`lib/gathering-close.ts`<br>`lib/kakao-notify.ts`                                                                                                                                       | ○     |
| 50       | 2026.12.18                               | 오류 수정                 | 토큰 값 유효기간이 존재, 추후 알람 발송 누락                                   | `vercel` 환경변수에 입력했던 토큰 값을 DB에서 관리                                                                                                      | `lib/gathering-close.ts`<br>`lib/kakao-notify.ts`<br>`lib/kakao-token-store.ts`                                                                                                                                                                      | ○     |
| 51         | 2026.12.22                                         | 오류 수정                      | 종료 마감 카카오톡 알람 23시 32분 실행                                                              | `cron`전용 에러 테이블 생성 후 로그 확인                                                                                                                                       | `app/api/cron/auto-close/route.ts`<br>`lib/cron-run-log.ts`<br>`lib/gathering-close.ts`<br>`lib/kaka-notify.ts`                                                                                                                                                                                              | △     |
| 52           | 2026.12.22                                                   | 기능 추가                           |                                                                                       | 게스트 관리 화면 추가                                                                                                                                                                 | `app/admin/layout.tsx`<br>`app/admin/access-logs.page.tsx`<br>`app/admin/guests/page.tsx`                                                                                                                                                                                                                                                                                                             | ○      |