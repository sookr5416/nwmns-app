import { supabaseAdmin } from './supabaseAdmin';
import { notifyCloseSafe, type CloseNotifyPayload } from './kakao-notify';

export interface CloseGatheringOptions {
  source: 'AUTO_CLOSE' | 'MANUAL_CLOSE';
  actorId: string;
  path: string;
  ipAddress: string;
  userAgent: string;
  requireLobbyPlayers?: boolean;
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

async function notifySafe(payload: CloseNotifyPayload) {
  await notifyCloseSafe(payload);
}

export async function executeGatheringClose(
  options: CloseGatheringOptions
): Promise<CloseGatheringResult> {
  const todayDate = getKstDateString();
  const location = options.location?.trim() || '영등포다목적배드민턴체육관';
  const startTime = options.startTime?.trim() || '18:20 - 21:30';
  const memo = options.memo?.trim() || '정기 정모';

  try {
    if (options.requireLobbyPlayers) {
      const { data: lobbyPlayers, error: lobbyError } = await supabaseAdmin
        .from('players')
        .select('id')
        .eq('status', 'lobby')
        .limit(1);

      if (lobbyError) {
        await writeCloseLog(options, 'FAILED', `대기 선수 조회 오류: ${lobbyError.message}`);
        return {
          httpStatus: 500,
          success: false,
          closed: false,
          reason: 'lobby_query_failed',
          dateStr: todayDate,
          message: '대기 선수 조회 실패',
        };
      }

      if (!lobbyPlayers || lobbyPlayers.length === 0) {
        return {
          httpStatus: 200,
          success: true,
          closed: false,
          reason: 'no_lobby_players',
          dateStr: todayDate,
        };
      }
    }

    const { data: existingGatherings, error: existingError } = await supabaseAdmin
      .from('gatherings')
      .select('id')
      .eq('gathering_date', todayDate)
      .limit(1);

    if (existingError) {
      await writeCloseLog(options, 'FAILED', `기존 정모 조회 오류: ${existingError.message}`);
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
      await notifySafe({
        source: options.source,
        trigger: options.source,
        dateStr: todayDate,
        status: 'DUPLICATE',
        closed: false,
        actor: options.actorId,
        reason: 'duplicate_gathering_today',
      });

      return {
        httpStatus: 409,
        success: false,
        closed: false,
        reason: 'duplicate_gathering_today',
        dateStr: todayDate,
        message: '오늘 일자로 이미 등록된 정모 기록이 있습니다.',
      };
    }

    const [{ data: allPlayers, error: playersError }, { data: allCourts, error: courtsError }] =
      await Promise.all([
        supabaseAdmin.from('players').select('*'),
        supabaseAdmin.from('courts').select('*'),
      ]);

    if (playersError) throw new Error(`선수 목록 조회 실패: ${playersError.message}`);
    if (courtsError) throw new Error(`코트 목록 조회 실패: ${courtsError.message}`);

    if (!allPlayers || allPlayers.length === 0) {
      return {
        httpStatus: 200,
        success: true,
        closed: false,
        reason: 'no_players',
        dateStr: todayDate,
      };
    }

    const activeCourts = (allCourts || []).filter(
      (c) => c.start_time !== null && c.start_time !== undefined
    );

    if (options.source === 'MANUAL_CLOSE' && activeCourts.length > 0) {
      return {
        httpStatus: 409,
        success: false,
        closed: false,
        reason: 'active_games_exist',
        dateStr: todayDate,
        message: '현재 진행 중인 경기가 있습니다.',
      };
    }

    const finishedAt = Date.now();
    let workingPlayers = [...allPlayers];

    if (activeCourts.length > 0) {
      const activeCourtIds = new Set(activeCourts.map((c) => c.id));

      for (const court of activeCourts) {
        const { error: resetCourtError } = await supabaseAdmin
          .from('courts')
          .update({ start_time: null })
          .eq('id', court.id);
        if (resetCourtError) {
          throw new Error(`진행 중 코트(${court.title}) 초기화 실패: ${resetCourtError.message}`);
        }
      }

      const playersToFinish = workingPlayers.filter((p) => activeCourtIds.has(p.status));
      for (const p of playersToFinish) {
        const nextCount = (Number(p.count) || 0) + 1;
        const { error: updatePlayerError } = await supabaseAdmin
          .from('players')
          .update({
            status: 'lobby',
            count: nextCount,
            last_game_end_time: finishedAt,
          })
          .eq('id', p.id);

        if (updatePlayerError) {
          throw new Error(`진행 중 경기 선수(${p.name}) 종료 처리 실패: ${updatePlayerError.message}`);
        }
      }

      workingPlayers = workingPlayers.map((p) =>
        activeCourtIds.has(p.status)
          ? {
              ...p,
              status: 'lobby',
              count: (Number(p.count) || 0) + 1,
              last_game_end_time: finishedAt,
            }
          : p
      );
    }

    const { data: newGathering, error: gatheringError } = await supabaseAdmin
      .from('gatherings')
      .insert([{ gathering_date: todayDate, location, start_time: startTime, memo }])
      .select()
      .single();

    if (gatheringError || !newGathering) {
      throw new Error(`정모 생성 실패: ${gatheringError?.message || '데이터 없음'}`);
    }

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

    for (const p of workingPlayers) {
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

    const { error: deleteErr } = await supabaseAdmin.from('players').delete().neq('id', '0');
    if (deleteErr) throw new Error(`당일 선수 데이터 초기화 실패: ${deleteErr.message}`);

    const summary =
      options.source === 'AUTO_CLOSE'
        ? `자동 마감 완료 (정회원 ${attendanceInserts.length}명, 게스트 ${guestAttendanceInserts.length}명, 선종료 코트 ${activeCourts.length}개)`
        : `수동 마감 완료 (정회원 ${attendanceInserts.length}명, 게스트 ${guestAttendanceInserts.length}명)`;

    await writeCloseLog(options, 'SUCCESS', summary);

    await notifySafe({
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
      forcedEndedCourts: activeCourts.length,
      actor: options.actorId,
    });

    return {
      httpStatus: 200,
      success: true,
      closed: true,
      dateStr: todayDate,
      gatheringId: newGathering.id,
      finishedGamesCount: activeCourts.length,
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

    await notifySafe({
      source: options.source,
      trigger: options.source,
      dateStr: todayDate,
      status: 'ERROR',
      closed: false,
      actor: options.actorId,
      reason: message,
    });

    return {
      httpStatus: 500,
      success: false,
      closed: false,
      dateStr: todayDate,
      message: '정모 종료 처리 중 오류가 발생했습니다.',
    };
  }
}