// 자동 마감(AUTO_CLOSE) 진단 이력을 Supabase cron_run_logs 테이블에 기록하는 모듈
import { supabaseAdmin } from './supabaseAdmin';

export type CronRunStatus =
  | 'UNAUTHORIZED'          // CRON_SECRET 인증 실패 (401)
  | 'SKIPPED_NO_PLAYERS'    // players 테이블에 행이 없어 마감 생략
  | 'CLOSED'                // 정모 마감 및 출석/초기화 완료
  | 'DUPLICATE'             // 당일 정모 이미 존재 (409)
  | 'ERROR';                // 조회/저장/초기화 등 마감 본문 예외

export interface CronRunLogInput {
  jobName?: string;              // 작업 식별자 (기본값: 'auto-close')
  dateKst: string;               // KST 기준 일자 (YYYY-MM-DD)
  startedAtKst: string;          // Cron 진입 시각 (YYYY-MM-DD HH:mm:ss)
  status: CronRunStatus;         // 실행 결과 상태
  playersCount?: number;         // 실행 시점 players 총 행 수
  courtsCount?: number;          // 실행 시점 courts 총 행 수
  forcedEndedCourts?: number;    // 자동 마감으로 강제 종료한 코트 수
  tokenRefreshed?: boolean;      // 401 이후 카카오 토큰 갱신 성공 여부
  retryAttempted?: boolean;      // 401로 인해 재시도 경로에 진입했는지 여부
  retryOk?: boolean | null;      // 재시도(2차 postMemo) 성공 여부 (미시도 시 null)
  notifyOk?: boolean | null;     // 최종 카카오 알림 발송 성공 여부
  errorMessage?: string | null;  // 실패/갱신 오류 상세 메시지
  ipAddress: string;             // 요청 워커/클라이언트 IP
  userAgent: string;             // 요청 User-Agent
}

// UTC 시각을 KST(UTC+9) 문자열(YYYY-MM-DD HH:mm:ss)로 변환
export function formatKstTimestamp(date = new Date()): string {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
}

// 진단 로그 저장 실패가 본문 마감 응답을 깨뜨리지 않도록 console.error로만 처리
export async function insertCronRunLog(input: CronRunLogInput): Promise<void> {
  const { error } = await supabaseAdmin.from('cron_run_logs').insert([
    {
      job_name: input.jobName ?? 'auto-close',
      date_kst: input.dateKst,
      started_at_kst: input.startedAtKst,
      status: input.status,
      players_count: input.playersCount ?? 0,
      courts_count: input.courtsCount ?? 0,
      forced_ended_courts: input.forcedEndedCourts ?? 0,
      token_refreshed: input.tokenRefreshed ?? false,
      retry_attempted: input.retryAttempted ?? false,
      retry_ok: input.retryOk ?? null,
      notify_ok: input.notifyOk ?? null,
      error_message: input.errorMessage ?? null,
      ip_address: input.ipAddress,
      user_agent: input.userAgent,
    },
  ]);

  if (error) {
    console.error('[cron-run-log] insert failed:', error.message);
  }
}