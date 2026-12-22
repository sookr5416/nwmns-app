// 카카오톡 '나에게 보내기' 알림 발송 및 401 만료 시 DB 기반 토큰 자동 갱신

import { loadKakaoTokens, saveKakaoTokens } from './kakao-token-store';

export type CloseNotifyTrigger = 'MANUAL_CLOSE' | 'AUTO_CLOSE';
export type CloseNotifyStatus = 'SUCCESS' | 'DUPLICATE' | 'ERROR';

export interface CloseNotifyPayload {
  source?: CloseNotifyTrigger;
  trigger?: CloseNotifyTrigger;
  dateStr: string;
  status?: CloseNotifyStatus;
  closed?: boolean;
  gatheringId?: string | number | null;
  memberCount?: number;
  regularCount?: number;
  guestCount?: number;
  forcedEndedCourts?: number;
  finishedGamesCount?: number;
  location?: string;
  startTime?: string;
  actor?: string;
  reason?: string;
  errorMessage?: string;
}

// 카카오 알림 발송 및 401 자가 복구(갱신+재시도) 결과를 호출부에 전달하기 위한 메타 정보
export interface CloseNotifyMeta {
  sent: boolean;               // 최종 발송 성공 여부
  tokenRefreshed: boolean;     // refreshKakaoToken 성공 및 DB 저장 여부
  retryAttempted: boolean;     // 401 발생으로 재시도를 시도했는지 여부
  retryOk: boolean | null;     // 2차 postMemo 응답 성공 여부 (재시도 없으면 null)
  errorMessage?: string;       // 실패 원인 요약
}

interface RefreshedTokens {
  accessToken: string;
  refreshToken: string;
}

/**
 * refresh_token으로 새 access_token(및 회전 시 새 refresh_token)을 발급받고
 * 결과를 즉시 Supabase DB에 저장합니다.
 */
async function refreshKakaoToken(refreshToken: string): Promise<RefreshedTokens | null> {
  const restApiKey = process.env.KAKAO_REST_API_KEY;
  const clientSecret = process.env.KAKAO_CLIENT_SECRET;
  if (!restApiKey || !refreshToken) return null;

  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: restApiKey,
    refresh_token: refreshToken,
  });
  if (clientSecret) {
    params.set('client_secret', clientSecret);
  }

  const res = await fetch('https://kauth.kakao.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: params,
  });

  if (!res.ok) {
    const errorBody = await res.text().catch(() => '');
    console.error('[kakao-notify] token refresh failed:', res.status, errorBody);
    return null;
  }

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
  };

  if (!data.access_token) {
    console.error('[kakao-notify] token refresh response missing access_token');
    return null;
  }

  const nextTokens: RefreshedTokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
  };

  await saveKakaoTokens(nextTokens);
  return nextTokens;
}

function resolveStatus(payload: CloseNotifyPayload): CloseNotifyStatus {
  if (payload.status) return payload.status;
  if (payload.closed) return 'SUCCESS';
  if (payload.reason === 'duplicate_gathering_today') return 'DUPLICATE';
  return 'ERROR';
}

/**
 * 마감 결과를 '나에게 보내기' 텍스트 메시지로 포맷팅합니다.
 */
function formatCloseMessage(payload: CloseNotifyPayload): string {
  const effectiveSource = payload.source ?? payload.trigger ?? 'MANUAL_CLOSE';
  const modeLabel =
    effectiveSource === 'AUTO_CLOSE' ? '자동 마감(23:00)' : '수동 마감(버튼)';
  const status = resolveStatus(payload);
  const memberCount = payload.memberCount ?? payload.regularCount;
  const guestCount = payload.guestCount;
  const forcedEndedCourts = payload.forcedEndedCourts ?? payload.finishedGamesCount;
  const reason = payload.reason ?? payload.errorMessage;

  const lines = [
    `[정모 마감 알림] ${modeLabel}`,
    `일자: ${payload.dateStr}`,
    `상태: ${status}`,
  ];

  if (payload.location) {
    lines.push(`장소: ${payload.location}`);
  }
  if (payload.startTime) {
    lines.push(`시간: ${payload.startTime}`);
  }
  if (payload.gatheringId != null) {
    lines.push(`정모 ID: ${payload.gatheringId}`);
  }
  if (memberCount != null || guestCount != null) {
    lines.push(`출석: 정회원 ${memberCount ?? 0}명 / 게스트 ${guestCount ?? 0}명`);
  }
  if (forcedEndedCourts && forcedEndedCourts > 0) {
    lines.push(`강제 종료 코트: ${forcedEndedCourts}개`);
  }
  if (payload.actor) {
    lines.push(`처리 주체: ${payload.actor}`);
  }
  if (reason) {
    lines.push(`사유: ${reason}`);
  }

  return lines.join('\n');
}

/**
 * 카카오 '나에게 보내기' 기본 텍스트 템플릿 API 호출
 */
async function postMemo(
  accessToken: string,
  text: string,
  linkUrl: string
): Promise<Response> {
  const templateObject = JSON.stringify({
    object_type: 'text',
    text,
    link: {
      web_url: linkUrl,
      mobile_web_url: linkUrl,
    },
  });

  return fetch('https://kapi.kakao.com/v2/api/talk/memo/default/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
    },
    body: new URLSearchParams({ template_object: templateObject }),
  });
}

/**
 * DB 토큰으로 알림을 발송하고, access_token 만료(401) 시 1회 갱신 후 재시도하며
 * 갱신/재시도 메타데이터를 함께 반환합니다.
 */
export async function sendKakaoCloseNotificationWithMeta(
  payload: CloseNotifyPayload
): Promise<CloseNotifyMeta> {
  // 1. DB(kakao_tokens) 우선, 없으면 env fallback으로 토큰 로드
  const tokens = await loadKakaoTokens();
  if (!tokens) {
    console.error('[kakao-notify] no tokens available in DB or env');
    return {
      sent: false,
      tokenRefreshed: false,
      retryAttempted: false,
      retryOk: null,
      errorMessage: 'no tokens available in DB or env',
    };
  }

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL || 'https://nwmns-app.vercel.app';
  const linkUrl = `${baseUrl}/admin/access-logs`;
  const text = formatCloseMessage(payload);

  let tokenRefreshed = false;
  let retryAttempted = false;
  let retryOk: boolean | null = null;

  // 2. 1차 발송 시도
  let res = await postMemo(tokens.accessToken, text, linkUrl);

  // 3. access_token 만료(401) 시 refresh_token으로 1회 갱신 후 재시도
  if (res.status === 401) {
    retryAttempted = true;
    const refreshed = await refreshKakaoToken(tokens.refreshToken);
    if (!refreshed) {
      return {
        sent: false,
        tokenRefreshed: false,
        retryAttempted: true,
        retryOk: false,
        errorMessage: 'token refresh failed after 401',
      };
    }
    tokenRefreshed = true;
    res = await postMemo(refreshed.accessToken, text, linkUrl);
    retryOk = res.ok;
  }

  // 4. 최종 응답 실패 시 본문 에러와 함께 메타 반환
  if (!res.ok) {
    const errorBody = await res.text().catch(() => '');
    const msg = `kakao send failed: ${res.status} ${errorBody}`.trim();
    console.error('[kakao-notify]', msg);
    return {
      sent: false,
      tokenRefreshed,
      retryAttempted,
      retryOk,
      errorMessage: msg,
    };
  }

  return {
    sent: true,
    tokenRefreshed,
    retryAttempted,
    retryOk,
  };
}

export async function sendKakaoCloseNotification(
  payload: CloseNotifyPayload
): Promise<boolean> {
  const meta = await sendKakaoCloseNotificationWithMeta(payload);
  return meta.sent;
}

// 마감 본문 예외 전파를 막는 안전 래퍼 (메타 포함)
export async function notifyCloseWithMeta(
  payload: CloseNotifyPayload
): Promise<CloseNotifyMeta> {
  try {
    return await sendKakaoCloseNotificationWithMeta(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unexpected notify error';
    console.error('[kakao-notify] unexpected error:', err);
    return {
      sent: false,
      tokenRefreshed: false,
      retryAttempted: false,
      retryOk: null,
      errorMessage: msg,
    };
  }
}

/**
 * 마감 본문 로직을 깨뜨리지 않도록 예외를 흡수하는 안전 발송 래퍼
 */
export async function notifyCloseSafe(
  payload: CloseNotifyPayload
): Promise<boolean> {
  const meta = await notifyCloseWithMeta(payload);
  return meta.sent;
}