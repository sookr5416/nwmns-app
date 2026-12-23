import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';
import { executeGatheringClose, getClientIp } from '../../../../lib/gathering-close';

// 401 응답과 함께 stale/만료된 admin_session 쿠키를 정리하는 헬퍼
function unauthorizedResponse(message: string) {
  const response = NextResponse.json({ message }, { status: 401 });
  response.cookies.delete('admin_session');
  return response;
}

export async function POST(request: Request) {
  const headersList = await headers();
  const ip = getClientIp(headersList);
  const userAgent = headersList.get('user-agent') || 'admin-ui';

  // 1. httpOnly 쿠키에서 관리자 세션 토큰 확인
  const cookieStore = await cookies();
  const token = cookieStore.get('admin_session')?.value;
  if (!token) {
    return unauthorizedResponse('Unauthorized');
  }

  // 2. DB 세션 토큰 및 만료 시각 검증
  const { data: adminUser } = await supabaseAdmin
    .from('admin')
    .select('admin_id, token_expires_at')
    .eq('session_token', token)
    .single();

  if (!adminUser || (adminUser.token_expires_at && new Date(adminUser.token_expires_at) < new Date())) {
    return unauthorizedResponse('Session expired');
  }

  // 3. 선택적 마감 메타데이터 파싱(본문이 없어도 기본값 사용)
  let location: string | undefined;
  let startTime: string | undefined;
  let memo: string | undefined;
  try {
    const body = await request.json();
    location = body?.location;
    startTime = body?.startTime;
    memo = body?.memo;
  } catch {
    // 본문 없어도 기본값 사용
  }

  // 4. 공통 수동 마감 코어 실행
  const result = await executeGatheringClose({
    source: 'MANUAL_CLOSE',
    actorId: adminUser.admin_id,
    path: '/api/admin/close-gathering',
    ipAddress: ip,
    userAgent,
    location,
    startTime,
    memo,
  });

  const { httpStatus, ...body } = result;
  return NextResponse.json(body, { status: httpStatus });
}