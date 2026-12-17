import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';

function getKstDateString(date = new Date()): string {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

function getClientIp(headersList: Headers): string {
  const rawIp =
    headersList.get('x-vercel-forwarded-for') ||
    headersList.get('x-forwarded-for')?.split(',')[0].trim() ||
    headersList.get('x-real-ip') ||
    '127.0.0.1';
  return rawIp === '::1' || rawIp === '::ffff:127.0.0.1' ? '127.0.0.1' : rawIp;
}

export async function GET(request: Request) {
  const headersList = await headers();
  const ip = getClientIp(headersList);
  const userAgent = headersList.get('user-agent') || 'vercel-cron';

  const writeAutoCloseLog = async (
    status: 'SUCCESS' | 'FAILED',
    reason: string | null = null
  ) => {
    await supabaseAdmin.from('admin_access_logs').insert([
      {
        admin_id: 'SYSTEM_CRON',
        status,
        action_type: 'AUTO_CLOSE',
        path: '/api/cron/auto-close',
        ip_address: ip,
        user_agent: userAgent,
        failure_reason: reason,
      },
    ]);
  };

  try {
    // 1. Cron 인증 확인
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      await writeAutoCloseLog('FAILED', 'Cron 인증 토큰 불일치');
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    // 2. 대기(lobby) 선수 존재 여부 확인
    const { data: lobbyPlayers, error: lobbyError } = await supabaseAdmin
      .from('players')
      .select('id')
      .eq('status', 'lobby')
      .limit(1);

    if (lobbyError) {
      await writeAutoCloseLog('FAILED', `대기 선수 조회 오류: ${lobbyError.message}`);
      return NextResponse.json({ success: false, message: '대기 선수 조회 실패' }, { status: 500 });
    }

    if (!lobbyPlayers || lobbyPlayers.length === 0) {
      return NextResponse.json({ success: true, closed: false, reason: 'no_lobby_players' });
    }

    const todayDate = getKstDateString();

    // 3. 오늘 일자 정모 중복 여부 확인 -> 존재 시 중복 오류 로그 생성
    const { data: existingGatherings, error: existingError } = await supabaseAdmin
      .from('gatherings')
      .select('id')
      .eq('gathering_date', todayDate)
      .limit(1);

    if (existingError) {
      await writeAutoCloseLog('FAILED', `기존 정모 조회 오류: ${existingError.message}`);
      return NextResponse.json({ success: false, message: '기존 정모 조회 실패' }, { status: 500 });
    }

    if (existingGatherings && existingGatherings.length > 0) {
      await writeAutoCloseLog(
        'FAILED',
        `중복 정모 오류: ${todayDate} 일자에 이미 정모가 존재함`
      );
      return NextResponse.json(
        { success: false, closed: false, reason: 'duplicate_gathering_today' },
        { status: 409 }
      );
    }

    // 4. 당일 참여 선수 및 코트 조회
    const [{ data: allPlayers, error: playersError }, { data: allCourts, error: courtsError }] =
      await Promise.all([
        supabaseAdmin.from('players').select('*'),
        supabaseAdmin.from('courts').select('*'),
      ]);

    if (playersError) throw new Error(`선수 목록 조회 실패: ${playersError.message}`);
    if (courtsError) throw new Error(`코트 목록 조회 실패: ${courtsError.message}`);

    if (!allPlayers || allPlayers.length === 0) {
      return NextResponse.json({ success: true, closed: false, reason: 'no_players' });
    }

    // 5. 진행 중인 경기가 있으면 먼저 종료 처리
    const activeCourts = (allCourts || []).filter((c) => c.start_time !== null && c.start_time !== undefined);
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
          ? { ...p, status: 'lobby', count: (Number(p.count) || 0) + 1, last_game_end_time: finishedAt }
          : p
      );
    }

    // 6. 정모 생성 (기본값 유지)
    const { data: newGathering, error: gatheringError } = await supabaseAdmin
      .from('gatherings')
      .insert([
        {
          gathering_date: todayDate,
          location: '영등포다목적배드민턴체육관',
          start_time: '18:20 - 21:30',
          memo: '정기 정모',
        },
      ])
      .select()
      .single();

    if (gatheringError || !newGathering) {
      throw new Error(`정모 생성 실패: ${gatheringError?.message || '데이터 없음'}`);
    }

    // 7. 정회원/게스트 출석 집계
    const [{ data: allMembers, error: membersError }, { data: existingAttendances, error: attListError }] =
      await Promise.all([
        supabaseAdmin.from('members').select('id, name, age, gender'),
        supabaseAdmin.from('attendances').select('member_id').eq('attended_date', todayDate),
      ]);

    if (membersError) throw new Error(`회원 목록 조회 실패: ${membersError.message}`);
    if (attListError) throw new Error(`기존 출석 조회 실패: ${attListError.message}`);

    const alreadyCheckedMemberIds = new Set(
      existingAttendances?.map((a) => a.member_id) || []
    );

    const attendanceInserts: {
      gathering_id: string;
      member_id: string;
      attended_date: string;
    }[] = [];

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
      const { error: attErr } = await supabaseAdmin.from('attendances').insert(attendanceInserts);
      if (attErr) throw new Error(`정회원 출석 저장 실패: ${attErr.message}`);
    }

    if (guestAttendanceInserts.length > 0) {
      const { error: guestErr } = await supabaseAdmin
        .from('guest_attendances')
        .insert(guestAttendanceInserts);
      if (guestErr) throw new Error(`게스트 출석 저장 실패: ${guestErr.message}`);
    }

    // 8. 당일 players 초기화
    const { error: deleteErr } = await supabaseAdmin.from('players').delete().neq('id', '0');
    if (deleteErr) throw new Error(`당일 선수 데이터 초기화 실패: ${deleteErr.message}`);

    await writeAutoCloseLog(
      'SUCCESS',
      `자동 마감 완료 (정회원 ${attendanceInserts.length}명, 게스트 ${guestAttendanceInserts.length}명, 선종료 코트 ${activeCourts.length}개)`
    );

    return NextResponse.json({
      success: true,
      closed: true,
      gatheringId: newGathering.id,
      finishedGamesCount: activeCourts.length,
      regularCount: attendanceInserts.length,
      guestCount: guestAttendanceInserts.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '알 수 없는 서버 오류';
    console.error('자동 정모 종료 오류:', error);
    try {
      await writeAutoCloseLog('FAILED', message);
    } catch (logErr) {
      console.error('자동 마감 오류 로그 기록 실패:', logErr);
    }

    return NextResponse.json(
      { success: false, message: '자동 정모 종료 처리 중 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}