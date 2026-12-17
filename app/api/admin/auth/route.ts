import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';

// 세션 유효성 검증 (GET)
export async function GET() {
  const cookieStore = await cookies();
  const token = cookieStore.get('admin_session')?.value;

  if (!token) return NextResponse.json({ isValid: false }, { status: 401 });

  const { data: adminUser } = await supabaseAdmin
    .from('admin')
    .select('admin_id, token_expires_at')
    .eq('session_token', token)
    .single();

  if (!adminUser || (adminUser.token_expires_at && new Date(adminUser.token_expires_at) < new Date())) {
    const response = NextResponse.json({ isValid: false }, { status: 401 });
    response.cookies.delete('admin_session');
    return response;
  }

  return NextResponse.json({ isValid: true, adminId: adminUser.admin_id }, { status: 200 });
}

// 로그아웃 처리 (POST)
export async function POST(request: Request) {
  const headersList = await headers();
  const rawIp =
    headersList.get('x-vercel-forwarded-for') ||
    headersList.get('x-forwarded-for')?.split(',')[0].trim() ||
    headersList.get('x-real-ip') ||
    '127.0.0.1';
  const ip = rawIp === '::1' || rawIp === '::ffff:127.0.0.1' ? '127.0.0.1' : rawIp;
  const userAgent = headersList.get('user-agent') || 'unknown';

  let path: string | null = null;
  try {
    const body = await request.json();
    path = body?.path || null;
  } catch {
    // 본문이 비어 있어도 로그아웃은 정상 진행
  }

  const cookieStore = await cookies();
  const token = cookieStore.get('admin_session')?.value;

  let adminId = 'UNKNOWN';

  if (token) {
    const { data: adminUser } = await supabaseAdmin
      .from('admin')
      .select('admin_id')
      .eq('session_token', token)
      .single();

    if (adminUser?.admin_id) {
      adminId = adminUser.admin_id;
    }

    // 토큰을 지우기 전에 LOGOUT 활동 로그를 먼저 기록
    await supabaseAdmin.from('admin_access_logs').insert([
      {
        admin_id: adminId,
        status: 'SUCCESS',
        action_type: 'LOGOUT',
        path,
        ip_address: ip,
        user_agent: userAgent,
        failure_reason: null,
      },
    ]);

    await supabaseAdmin
      .from('admin')
      .update({ session_token: null, token_expires_at: null })
      .eq('session_token', token);
  }

  const response = NextResponse.json({ success: true });
  response.cookies.delete('admin_session');
  return response;
}