export interface CloseNotifyPayload {
  source: 'AUTO_CLOSE' | 'MANUAL_CLOSE';
  dateStr: string;
  closed: boolean;
  reason?: string;
  location?: string;
  startTime?: string;
  regularCount?: number;
  guestCount?: number;
  finishedGamesCount?: number;
  errorMessage?: string;
}

interface RefreshedTokens {
  accessToken: string;
  refreshToken: string;
}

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

  if (!res.ok) return null;

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
  };

  if (!data.access_token) return null;

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
  };
}

function formatCloseMessage(payload: CloseNotifyPayload): string {
  const sourceLabel = payload.source === 'AUTO_CLOSE' ? '자동 마감(23:00)' : '수동 마감(버튼)';

  if (payload.errorMessage) {
    return [
      `[정모 마감 실패] ${sourceLabel}`,
      `일자: ${payload.dateStr}`,
      `사유: ${payload.errorMessage}`,
    ].join('\n');
  }

  if (!payload.closed) {
    return [
      `[정모 미생성] ${sourceLabel}`,
      `일자: ${payload.dateStr}`,
      `사유: ${payload.reason ?? 'no_players'}`,
    ].join('\n');
  }

  return [
    `[정모 마감 완료] ${sourceLabel}`,
    `일자: ${payload.dateStr}`,
    payload.location ? `장소: ${payload.location}` : null,
    payload.startTime ? `시간: ${payload.startTime}` : null,
    `정회원: ${payload.regularCount ?? 0}명 / 게스트: ${payload.guestCount ?? 0}명`,
    `선종료 코트: ${payload.finishedGamesCount ?? 0}개`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function sendKakaoCloseNotification(payload: CloseNotifyPayload): Promise<boolean> {
  let accessToken = process.env.KAKAO_ACCESS_TOKEN ?? '';
  const refreshToken = process.env.KAKAO_REFRESH_TOKEN ?? '';

  if (!accessToken && !refreshToken) return false;

  const text = formatCloseMessage(payload);

  const sendMemo = (token: string) =>
    fetch('https://kapi.kakao.com/v2/api/talk/memo/default/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
      },
      body: new URLSearchParams({
        template_object: JSON.stringify({
          object_type: 'text',
          text,
          link: {
            web_url: 'https://nwmns-app.vercel.app/admin/access-logs',
            mobile_web_url: 'https://nwmns-app.vercel.app/admin/access-logs',
          },
        }),
      }),
    });

  let res = await sendMemo(accessToken);

  if (res.status === 401 && refreshToken) {
    const refreshed = await refreshKakaoToken(refreshToken);
    if (!refreshed) return false;

    accessToken = refreshed.accessToken;
    res = await sendMemo(accessToken);
  }

  return res.ok;
}