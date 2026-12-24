import { supabaseAdmin } from './supabaseAdmin';
import { notifyCloseWithMeta, type CloseNotifyPayload } from './kakao-notify';
import { formatKstTimestamp, insertCronRunLog } from './cron-run-log';

export interface CloseGatheringOptions {
  source: 'AUTO_CLOSE' | 'MANUAL_CLOSE';
  actorId: string;
  path: string;
  ipAddress: string;
  userAgent: string;
  startedAtKst?: string;
  location?: string;
  startTime?: string;
  memo?: string;
}

export interface CloseGatheringResult {
  httpStatus: number;
  success: boolean;
  closed: boolean;
  reason?: string;
  dateStr: string;
  gatheringId?: string;
  finishedGamesCount?: number;
  regularCount?: number;
  guestCount?: number;
  message?: string;
}

export function getKstDateString(date = new Date()): string {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

export function getClientIp(headersList: Headers): string {
  const rawIp =
    headersList.get('x-vercel-forwarded-for') ||
    headersList.get('x-forwarded-for')?.split(',')[0].trim() ||
    headersList.get('x-real-ip') ||
    '127.0.0.1';
  return rawIp === '::1' || rawIp === '::ffff:127.0.0.1' ? '127.0.0.1' : rawIp;
}

// 일시적 오류(JWT issued at future 등) 대비 1회 재시도
async function withSingleRetry<T>(
  label: string,
  fn: () => Promise<{ data: T | null; error: { message: string } | null }>,
  delayMs = 500
): Promise<{ data: T | null; error: { message: string } | null }> {
  const first = await fn();
  if (!first.error) return first;

  console.warn(`[gathering-close] ${label} 1차 실패, 재시도 예정:`, first.error.message);
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  return fn();
}

async function writeCloseLog(
  options: CloseGatheringOptions,
  status: 'SUCCESS' | 'FAILED',
  reason: string | null = null
) {
  await supabaseAdmin.from('admin_access_logs').insert([
    {
      admin_id: options.actorId,
      status,
      action_type: options.source,
      path: options.path,
      ip_address: options.ipAddress,
      user_agent: options.userAgent,
      failure_reason: reason,
    },
  ]);
}

export async function executeGatheringClose(
  options: CloseGatheringOptions
): Promise<CloseGatheringResult> {
  const todayDate = getKstDateString();
  const startedAtKst = options.startedAtKst ?? formatKstTimestamp();
  const location = options.location?.trim() || '영등포다목적배드민턴체육관';
  const startTime = options.startTime?.trim() || '18:20 - 21:30';
  const memo = options.memo?.trim() || '정기 정모';

  try {
    // 1. players 테이블만 먼저 조회 (오류 시 1회 재시도)
    const { data: allPlayers, error: playersError } = await withSingleRetry(
      '선수 목록 조회',
      async () => supabaseAdmin.from('players').select('*')
    );

    if (playersError) throw new Error(`선수 목록 조회 실패: ${playersError.message}`);

    // players 테이블에 행이 하나도 없으면 즉시 종료
    if (!allPlayers || allPlayers.length === 0) {
      if (options.source === 'AUTO_CLOSE') {
        await insertCronRunLog({
          dateKst: todayDate,
          startedAtKst,
          status: 'SKIPPED_NO_PLAYERS',
          playersCount: 0,
          courtsCount: 0,
          ipAddress: options.ipAddress,
          userAgent: options.userAgent,
        });
      }
      return {
        httpStatus: 200,
        success: true,
        closed: false,
        reason: 'no_players',
        dateStr: todayDate,
      };
    }

    // 2. 당일 정모 중복 여부 확인
    const { data: existingGatherings, error: existingError } = await supabaseAdmin
      .from('gatherings')
      .select('id')
      .eq('gathering_date', todayDate)
      .limit(1);

    if (existingError) {
      await writeCloseLog(options, 'FAILED', `기존 정모 조회 오류: ${existingError.message}`);
      if (options.source === 'AUTO_CLOSE') {
        await insertCronRunLog({
          dateKst: todayDate,
          startedAtKst,
          status: 'ERROR',
          playersCount: allPlayers.length,
          courtsCount: 0,
          errorMessage: `기존 정모 조회 오류: ${existingError.message}`,
          ipAddress: options.ipAddress,
          userAgent: options.userAgent,
        });
      }
      return {
        httpStatus: 500,
        success: false,
        closed: false,
        reason: 'existing_gathering_query_failed',
        dateStr: todayDate,
        message: '기존 정모 조회 실패',
      };
    }

    if (existingGatherings && existingGatherings.length > 0) {
      const reason = `중복 정모 오류: ${todayDate} 일자에 이미 정모가 존재함`;
      await writeCloseLog(options, 'FAILED', reason);

      const dupPayload: CloseNotifyPayload = {
        source: options.source,
        trigger: options.source,
        dateStr: todayDate,
        status: 'DUPLICATE',
        closed: false,
        actor: options.actorId,
        reason: 'duplicate_gathering_today',
      };
      const notifyMeta = await notifyCloseWithMeta(dupPayload);

      if (options.source === 'AUTO_CLOSE') {
        await insertCronRunLog({
          dateKst: todayDate,
          startedAtKst,
          status: 'DUPLICATE',
          playersCount: allPlayers.length,
          courtsCount: 0,
          tokenRefreshed: notifyMeta.tokenRefreshed,
          retryAttempted: notifyMeta.retryAttempted,
          retryOk: notifyMeta.retryOk,
          notifyOk: notifyMeta.sent,
          errorMessage: notifyMeta.errorMessage ?? 'duplicate_gathering_today',
          ipAddress: options.ipAddress,
          userAgent: options.userAgent,
        });
      }

      return {
        httpStatus: 409,
        success: false,
        closed: false,
        reason: 'duplicate_gathering_today',
        dateStr: todayDate,
        message: '오늘 일자로 이미 등록된 정모 기록이 있습니다.',
      };
    }

    // 3. 수동 마감일 때만 진행 중 코트 여부 검사
    if (options.source === 'MANUAL_CLOSE') {
      const { data: activeCourts, error: courtsError } = await withSingleRetry(
        '진행 중 코트 조회',
        async () =>
          supabaseAdmin
            .from('courts')
            .select('id')
            .eq('type', 'game')
            .not('start_time', 'is', null)
            .limit(1)
      );

      if (courtsError) throw new Error(`진행 중 코트 조회 실패: ${courtsError.message}`);

      if (activeCourts && activeCourts.length > 0) {
        return {
          httpStatus: 409,
          success: false,
          closed: false,
          reason: 'active_games_exist',
          dateStr: todayDate,
          message: '현재 진행 중인 경기가 있습니다.',
        };
      }
    }

    // 4. 자동 마감일 때는 조회 없이 type = 'game' 코트의 start_time을 바로 null로 일괄 초기화
    let forcedEndedCourts = 0;
    if (options.source === 'AUTO_CLOSE') {
      const { data: resetCourts, error: resetCourtError } = await withSingleRetry(
        '게임 코트 초기화',
        async () =>
          supabaseAdmin
            .from('courts')
            .update({ start_time: null })
            .eq('type', 'game')
            .not('start_time', 'is', null)
            .select('id')
      );

      if (resetCourtError) {
        throw new Error(`게임 코트 일괄 초기화 실패: ${resetCourtError.message}`);
      }
      forcedEndedCourts = resetCourts?.length ?? 0;
    }

    // 5. 정모 생성
    const { data: newGathering, error: gatheringError } = await supabaseAdmin
      .from('gatherings')
      .insert([{ gathering_date: todayDate, location, start_time: startTime, memo }])
      .select()
      .single();

    if (gatheringError || !newGathering) {
      throw new Error(`정모 생성 실패: ${gatheringError?.message || '데이터 없음'}`);
    }

    // 6. 회원 목록 및 당일 기존 출석 조회
    const [{ data: allMembers, error: membersError }, { data: existingAttendances, error: attError }] =
      await Promise.all([
        supabaseAdmin.from('members').select('id, name, age, gender'),
        supabaseAdmin.from('attendances').select('member_id').eq('attended_date', todayDate),
      ]);

    if (membersError) throw new Error(`회원 목록 조회 실패: ${membersError.message}`);
    if (attError) throw new Error(`기존 출석 조회 실패: ${attError.message}`);

    const alreadyCheckedMemberIds = new Set(existingAttendances?.map((a) => a.member_id) || []);
    const attendanceInserts: { gathering_id: string; member_id: string; attended_date: string }[] = [];
    const guestAttendanceInserts: {
      name: string;
      age: string;
      gender: string;
      grade: string;
      gathering_id: string;
      attended_date: string;
    }[] = [];

    for (const p of allPlayers) {
      const matchedMember = allMembers?.find(
        (m) =>
          m.name.trim() === String(p.name || '').trim() &&
          String(m.age || '').replace(/[^0-9]/g, '') ===
            String(p.age || '').replace(/[^0-9]/g, '') &&
          m.gender === p.gender
      );

      if (matchedMember) {
        if (!alreadyCheckedMemberIds.has(matchedMember.id)) {
          attendanceInserts.push({
            gathering_id: newGathering.id,
            member_id: matchedMember.id,
            attended_date: todayDate,
          });
          alreadyCheckedMemberIds.add(matchedMember.id);
        }
      } else {
        guestAttendanceInserts.push({
          name: p.name,
          age: p.age,
          gender: p.gender,
          grade: p.grade,
          gathering_id: newGathering.id,
          attended_date: todayDate,
        });
      }
    }

    if (attendanceInserts.length > 0) {
      const { error: attInsertErr } = await supabaseAdmin.from('attendances').insert(attendanceInserts);
      if (attInsertErr) throw new Error(`정회원 출석 저장 실패: ${attInsertErr.message}`);
    }

    if (guestAttendanceInserts.length > 0) {
      const { error: guestInsertErr } = await supabaseAdmin
        .from('guest_attendances')
        .insert(guestAttendanceInserts);
      if (guestInsertErr) throw new Error(`게스트 출석 저장 실패: ${guestInsertErr.message}`);
    }

    // 7. 당일 선수 데이터 일괄 삭제
    const { error: deleteErr } = await supabaseAdmin.from('players').delete().neq('id', '0');
    if (deleteErr) throw new Error(`당일 선수 데이터 초기화 실패: ${deleteErr.message}`);

    const summary =
      options.source === 'AUTO_CLOSE'
        ? `자동 마감 완료 (정회원 ${attendanceInserts.length}명, 게스트 ${guestAttendanceInserts.length}명, 선종료 코트 ${forcedEndedCourts}개)`
        : `수동 마감 완료 (정회원 ${attendanceInserts.length}명, 게스트 ${guestAttendanceInserts.length}명)`;

    await writeCloseLog(options, 'SUCCESS', summary);

    // 8. 카카오 알림 발송 + 메타데이터 수집
    const notifyMeta = await notifyCloseWithMeta({
      source: options.source,
      trigger: options.source,
      dateStr: todayDate,
      status: 'SUCCESS',
      closed: true,
      gatheringId: newGathering.id,
      location,
      startTime,
      memberCount: attendanceInserts.length,
      guestCount: guestAttendanceInserts.length,
      forcedEndedCourts,
      actor: options.actorId,
    });

    if (options.source === 'AUTO_CLOSE') {
      await insertCronRunLog({
        dateKst: todayDate,
        startedAtKst,
        status: 'CLOSED',
        playersCount: allPlayers.length,
        courtsCount: forcedEndedCourts,
        forcedEndedCourts,
        tokenRefreshed: notifyMeta.tokenRefreshed,
        retryAttempted: notifyMeta.retryAttempted,
        retryOk: notifyMeta.retryOk,
        notifyOk: notifyMeta.sent,
        errorMessage: notifyMeta.errorMessage ?? null,
        ipAddress: options.ipAddress,
        userAgent: options.userAgent,
      });
    }

    return {
      httpStatus: 200,
      success: true,
      closed: true,
      dateStr: todayDate,
      gatheringId: newGathering.id,
      finishedGamesCount: forcedEndedCourts,
      regularCount: attendanceInserts.length,
      guestCount: guestAttendanceInserts.length,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : '알 수 없는 서버 오류';
    console.error('정모 마감 오류:', error);
    try {
      await writeCloseLog(options, 'FAILED', message);
    } catch (logErr) {
      console.error('마감 오류 로그 기록 실패:', logErr);
    }

    const notifyMeta = await notifyCloseWithMeta({
      source: options.source,
      trigger: options.source,
      dateStr: todayDate,
      status: 'ERROR',
      closed: false,
      actor: options.actorId,
      reason: message,
      errorMessage: message,
    });

    if (options.source === 'AUTO_CLOSE') {
      await insertCronRunLog({
        dateKst: todayDate,
        startedAtKst,
        status: 'ERROR',
        tokenRefreshed: notifyMeta.tokenRefreshed,
        retryAttempted: notifyMeta.retryAttempted,
        retryOk: notifyMeta.retryOk,
        notifyOk: notifyMeta.sent,
        errorMessage: message,
        ipAddress: options.ipAddress,
        userAgent: options.userAgent,
      });
    }

    return {
      httpStatus: 500,
      success: false,
      closed: false,
      dateStr: todayDate,
      message: '정모 종료 처리 중 오류가 발생했습니다.',
    };
  }
}