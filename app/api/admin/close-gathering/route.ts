import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';
import { executeGatheringClose, getClientIp } from '../../../../lib/gathering-close';

export async function POST(request: Request) {
  const headersList = await headers();
  const ip = getClientIp(headersList);
  const userAgent = headersList.get('user-agent') || 'admin-ui';

  const cookieStore = await cookies();
  const token = cookieStore.get('admin_session')?.value;
  if (!token) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const { data: adminUser } = await supabaseAdmin
    .from('admin')
    .select('admin_id, token_expires_at')
    .eq('session_token', token)
    .single();

  if (!adminUser || (adminUser.token_expires_at && new Date(adminUser.token_expires_at) < new Date())) {
    return NextResponse.json({ message: 'Session expired' }, { status: 401 });
  }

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

  const result = await executeGatheringClose({
    source: 'MANUAL_CLOSE',
    actorId: adminUser.admin_id,
    path: '/api/admin/close-gathering',
    ipAddress: ip,
    userAgent,
    requireLobbyPlayers: false,
    location,
    startTime,
    memo,
  });

  const { httpStatus, ...body } = result;
  return NextResponse.json(body, { status: httpStatus });
}