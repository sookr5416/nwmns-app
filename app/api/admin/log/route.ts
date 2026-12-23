import { NextResponse } from 'next/server';
import { headers, cookies } from 'next/headers';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';

export async function POST(request: Request) {
  try {
    const headersList = await headers();
    const rawIp =
      headersList.get('x-forwarded-for')?.split(',')[0].trim() ||
      headersList.get('x-real-ip') ||
      '127.0.0.1';
    const ip = rawIp === '::1' || rawIp === '::ffff:127.0.0.1' ? '127.0.0.1' : rawIp;
    const userAgent = headersList.get('user-agent') || 'unknown';

    // 1. 안전한 httpOnly 쿠키에서 관리자 세션 토큰을 꺼낸다.
    const cookieStore = await cookies();
    const token = cookieStore.get('admin_session')?.value;

    let adminId = 'UNKNOWN';

    // 2. 토큰이 있으면 서버 전용 키(supabaseAdmin)로 실제 관리자 ID를 조회한다.
    //    (클라이언트가 body로 넘기는 adminId는 신뢰하지 않음)
    if (token) {
      const { data } = await supabaseAdmin
        .from('admin')
        .select('admin_id')
        .eq('session_token', token)
        .single();

      if (data?.admin_id) {
        adminId = data.admin_id;
      }
    }

    // 3. 요청 본문 파싱 실패 시 null 처리 후 actionType 형식·길이만 최소 검증
    const body = await request.json().catch(() => null);
    const rawActionType = typeof body?.actionType === 'string' ? body.actionType.trim() : '';
    if (!rawActionType || rawActionType.length > 50) {
      return NextResponse.json({ success: false, message: 'Invalid actionType' }, { status: 400 });
    }

    // 4. 과도한 문자열 적재를 막기 위해 path·reason 길이를 상한선으로 자름
    const path = typeof body?.path === 'string' ? body.path.slice(0, 200) : null;
    const reason = typeof body?.reason === 'string' ? body.reason.slice(0, 500) : null;

    // 5. 활동 로그 저장
    await supabaseAdmin.from('admin_access_logs').insert([
      {
        admin_id: adminId,
        status: rawActionType.includes('FAILED') ? 'FAILED' : 'SUCCESS',
        action_type: rawActionType,
        path,
        ip_address: ip,
        user_agent: userAgent,
        failure_reason: reason,
      },
    ]);

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error('활동 로그 저장 오류:', error);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}