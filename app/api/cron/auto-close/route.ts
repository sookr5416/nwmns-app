import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';
import { executeGatheringClose, getClientIp, getKstDateString } from '../../../../lib/gathering-close';

export async function GET(request: Request) {
  const headersList = await headers();
  const ip = getClientIp(headersList);
  const userAgent = headersList.get('user-agent') || 'vercel-cron';

  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    await supabaseAdmin.from('admin_access_logs').insert([
      {
        admin_id: 'SYSTEM_CRON',
        status: 'FAILED',
        action_type: 'AUTO_CLOSE',
        path: '/api/cron/auto-close',
        ip_address: ip,
        user_agent: userAgent,
        failure_reason: 'Cron 인증 토큰 불일치',
      },
    ]);
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const result = await executeGatheringClose({
    source: 'AUTO_CLOSE',
    actorId: 'SYSTEM_CRON',
    path: '/api/cron/auto-close',
    ipAddress: ip,
    userAgent,
    requireLobbyPlayers: true,
  });

  const { httpStatus, ...body } = result;
  return NextResponse.json(
    {
      ...body,
      dateStr: body.dateStr ?? getKstDateString(),
    },
    { status: httpStatus }
  );
}