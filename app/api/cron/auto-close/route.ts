import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';
import { executeGatheringClose, getClientIp, getKstDateString } from '../../../../lib/gathering-close';
import { formatKstTimestamp, insertCronRunLog } from '../../../../lib/cron-run-log';

export async function GET(request: Request) {
  const headersList = await headers();
  const ip = getClientIp(headersList);
  const userAgent = headersList.get('user-agent') || 'vercel-cron';

  // Cron 진입 시점(KST)을 고정해 스킵/성공/실패/인증오류 로그에 동일하게 남김
  const startedAtKst = formatKstTimestamp();
  const dateKst = getKstDateString();

  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  // Fail-Closed: CRON_SECRET이 미설정/빈 문자열이거나 헤더가 일치하지 않으면 즉시 401 차단
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    const failureReason = !cronSecret
      ? 'CRON_SECRET 환경변수 미설정'
      : 'Cron 인증 토큰 불일치';

    // 기존 감사 로그와 별도로 cron_run_logs에도 무단/설정오류 호출을 기록
    await Promise.all([
      supabaseAdmin.from('admin_access_logs').insert([
        {
          admin_id: 'SYSTEM_CRON',
          status: 'FAILED',
          action_type: 'AUTO_CLOSE',
          path: '/api/cron/auto-close',
          ip_address: ip,
          user_agent: userAgent,
          failure_reason: failureReason,
        },
      ]),
      insertCronRunLog({
        dateKst,
        startedAtKst,
        status: 'UNAUTHORIZED',
        errorMessage: failureReason,
        ipAddress: ip,
        userAgent,
      }),
    ]);
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  // players 존재 시 마감 진행
  const result = await executeGatheringClose({
    source: 'AUTO_CLOSE',
    actorId: 'SYSTEM_CRON',
    path: '/api/cron/auto-close',
    ipAddress: ip,
    userAgent,
    startedAtKst,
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