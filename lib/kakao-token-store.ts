// 카카오 OAuth 동적 토큰(access_token, refresh_token)을 Supabase DB에서 읽고 갱신하는 저장소 모듈

import { supabaseAdmin } from '../lib/supabaseAdmin';

// 단일 계정(운영자 '나에게 보내기') 알림용 고정 레코드 키
const TOKEN_ROW_ID = 'default';

export interface KakaoTokenPair {
  accessToken: string;
  refreshToken: string;
}

/**
 * DB(kakao_tokens)에서 최신 토큰 쌍을 조회합니다.
 * 초기 시드 전이거나 일시 조회 실패 시에는 환경 변수(fallback)를 사용합니다.
 */
export async function loadKakaoTokens(): Promise<KakaoTokenPair | null> {
  const { data, error } = await supabaseAdmin
    .from('kakao_tokens')
    .select('access_token, refresh_token')
    .eq('id', TOKEN_ROW_ID)
    .maybeSingle();

  // DB에 유효한 토큰 쌍이 있으면 최우선으로 반환
  if (!error && data?.access_token && data?.refresh_token) {
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
    };
  }

  // 초기 마이그레이션 직전 또는 일시 오류 대비 환경 변수 fallback
  const envAccess = process.env.KAKAO_ACCESS_TOKEN;
  const envRefresh = process.env.KAKAO_REFRESH_TOKEN;
  if (envAccess && envRefresh) {
    return { accessToken: envAccess, refreshToken: envRefresh };
  }

  return null;
}

/**
 * 갱신된 토큰 쌍을 DB(kakao_tokens)에 upsert하여 다음 요청에서도 최신 값을 쓰게 합니다.
 */
export async function saveKakaoTokens(tokens: KakaoTokenPair): Promise<void> {
  const { error } = await supabaseAdmin
    .from('kakao_tokens')
    .upsert(
      {
        id: TOKEN_ROW_ID,
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

  // 알림 발송 자체를 막지 않되, DB 저장 실패는 서버 로그로 남김
  if (error) {
    console.error('[kakao-token-store] failed to save tokens:', error.message);
  }
}