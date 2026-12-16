'use client';

import { useState, useEffect, FormEvent, DragEvent, useRef } from 'react';
import { supabase } from '../../../lib/supabase'; 
import { Player, Court } from '../../types';
import LobbyPanel from '../../components/LobbyPanel';
import CourtSection from '../../components/CourtSection';
import CustomPopup, { PopupState } from '../../components/CustomPopup';

// 회원 데이터 구조 인터페이스
interface DbMember {
  id: string;
  name: string;
  age: string;
  gender: string;
  grade: string;
  role: string;
  created_at: string;
  is_favorite?: boolean;
}

// 실행 취소(Undo) 스냅샷 인터페이스
interface UndoSnapshot {
  label: string;
  players: Player[];
  courts: Court[];
  pairCounts: Record<string, Record<string, number>>;
}

export default function AdminCourtsPage() {
  // UI 상태 관리
  const [isRegOpen, setIsRegOpen] = useState(false);                                
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);    
  const [isMemberPopupOpen, setIsMemberPopupOpen] = useState(false);                
  const [memberSearchTerm, setMemberSearchTerm] = useState('');                     
  const [isFavoriteDrawerOpen, setIsFavoriteDrawerOpen] = useState(false);
  const [isEditingInfo, setIsEditingInfo] = useState(false);                        
  
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // 데이터 상태 관리
  const [players, setPlayers] = useState<Player[]>([]);                             
  const [dbMembers, setDbMembers] = useState<DbMember[]>([]);                       
  const [courts, setCourts] = useState<Court[]>([]);                                

  // 실행 취소(Undo) 상태 관리
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [isUndoing, setIsUndoing] = useState(false);
  const isUndoingRef = useRef(false);
  
  // 신규 게스트 등록 폼 상태
  const [name, setName] = useState<string>('');
  const [age, setAge] = useState<string>('');
  const [gender, setGender] = useState<string>('남');
  const [grade, setGrade] = useState<string>('A');
  
  // 정모 기본 정보 상태
  const [locationTitle, setLocationTitle] = useState('영등포다목적배드민턴체육관');
  const [timeTitle, setTimeTitle] = useState('18:20 - 21:30');
  const [memoTitle, setMemoTitle] = useState('정기 정모');
  
  // 시스템 및 타이머 관련 상태
  const nameInputRef = useRef<HTMLInputElement>(null);                              
  const [now, setNow] = useState(Date.now());                                       
  const [processingCourtId, setProcessingCourtId] = useState<string | null>(null);  
  const isFinishingRef = useRef<Record<string, boolean>>({});                       

  // 데이터 전송 로딩 상태 (이탈 방지용)
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 추천 4인 팝업 상태
  const [isRecommendOpen, setIsRecommendOpen] = useState(false);
  const [recommendedPlayers, setRecommendedPlayers] = useState<Player[]>([]);

  // 선수들 간 같이 뛴 횟수를 추적하는 객체 (중복 매칭 경고용)
  const [pairCounts, setPairCounts] = useState<Record<string, Record<string, number>>>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('todayPairCounts');
      if (saved) return JSON.parse(saved);
    }
    return {};
  });

  useEffect(() => {
    localStorage.setItem('todayPairCounts', JSON.stringify(pairCounts));
  }, [pairCounts]);

  // 공통 팝업 상태
  const [popup, setPopup] = useState<PopupState>({
    isOpen: false,
    type: 'alert',
    title: '',
    message: '',
    onConfirm: () => {},
  });

  // 팝업 열기/닫기 함수
  const showPopup = (type: 'alert' | 'confirm', title: string, message: string, onConfirm: () => void = closePopup) => {
    setPopup({ isOpen: true, type, title, message, onConfirm });
  };

  const closePopup = () => setPopup(prev => ({ ...prev, isOpen: false }));

  // 급수 점수 변환 (A가 높고 F가 낮음)
  const getGradeScore = (g: string) => {
    const map: Record<string, number> = { A: 6, B: 5, C: 4, D: 3, E: 2, F: 1 };
    return map[g] ?? 3;
  };

  // 4인 그룹 기준 두 팀(2:2)으로 나눴을 때 최소 팀 평균 차이 및 성별 페널티 계산
  const evaluateFourGroup = (group: Player[], candidateIndexSum: number) => {
    const s = group.map(p => getGradeScore(p.grade));
    const pairings: [[number, number], [number, number]][] = [
      [[0, 1], [2, 3]],
      [[0, 2], [1, 3]],
      [[0, 3], [1, 2]],
    ];

    let minAvgDiff = Infinity;
    for (const [[a, b], [c, d]] of pairings) {
      const avg1 = (s[a] + s[b]) / 2;
      const avg2 = (s[c] + s[d]) / 2;
      const diff = Math.abs(avg1 - avg2);
      if (diff < minAvgDiff) minAvgDiff = diff;
    }

    // 중복 파트너 횟수 페널티
    let dupPenalty = 0;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const cnt = pairCounts[group[i].id]?.[group[j].id] || 0;
        if (cnt >= 2) dupPenalty += cnt * 80;
        else dupPenalty += cnt * 8;
      }
    }

    // 성별 밸런스 페널티: 남2/여2가 가장 이상적 (0점), 남4/여4는 큰 페널티
    const maleCount = group.filter(p => p.gender === '남').length;
    const femaleCount = group.filter(p => p.gender === '여').length;
    let genderPenalty = 0;
    if (maleCount === 2 && femaleCount === 2) {
      genderPenalty = 0;
    } else if (maleCount === 4 || femaleCount === 4) {
      genderPenalty = 18;
    } else {
      genderPenalty = 7;
    }

    // 경기 수 페널티
    const countPenalty = group.reduce((sum, p) => sum + p.count * 2.5, 0);

    return minAvgDiff * 25 + dupPenalty + genderPenalty + countPenalty + candidateIndexSum * 0.15;
  };
  
  // 로비 대기 인원 중 성별/팀 평균 균형 4인 조합 추출 및 팝업 오픈
  const handleOpenRecommendPopup = () => {
    const lobbyCandidates = players
      .filter(p => p.status === 'lobby')
      .sort((a, b) => {
        if (a.count !== b.count) return a.count - b.count;
        return (a.last_game_end_time || 0) - (b.last_game_end_time || 0);
      });

    if (lobbyCandidates.length < 4) {
      return showPopup('alert', '인원 부족', '추천 조합을 만들려면 로비 대기 선수가 최소 4명 필요합니다.');
    }

    // 상위 대기 풀(최대 10명) 내 4인 조합 중 최적 조합 탐색
    const pool = lobbyCandidates.slice(0, 10);
    let bestGroup: Player[] = pool.slice(0, 4);
    let bestScore = Infinity;

    for (let i = 0; i < pool.length - 3; i++) {
      for (let j = i + 1; j < pool.length - 2; j++) {
        for (let k = j + 1; k < pool.length - 1; k++) {
          for (let l = k + 1; l < pool.length; l++) {
            const group = [pool[i], pool[j], pool[k], pool[l]];
            const score = evaluateFourGroup(group, i + j + k + l);
            if (score < bestScore) {
              bestScore = score;
              bestGroup = group;
            }
          }
        }
      }
    }

    setRecommendedPlayers(bestGroup);
    setIsRecommendOpen(true);
  };

  // 팝업에서 '적용' 클릭 시 비어 있는 대기 코트에 배정
  const handleApplyRecommendedPlayers = async () => {
    if (recommendedPlayers.length === 0) return;

    const emptyWaitCourt = courts
      .filter(c => c.type === 'wait' && !c.start_time)
      .sort((a, b) => a.order_idx - b.order_idx)
      .find(c => players.filter(p => p.status === c.id).length === 0);

    if (!emptyWaitCourt) {
      setIsRecommendOpen(false);
      return showPopup('alert', '빈 대기 코트 없음', '현재 비어 있는 대기 코트가 없습니다.\n대기 코트를 추가하거나 비운 뒤 다시 시도해주세요.');
    }

    const targetIds = new Set(recommendedPlayers.map(p => p.id));
    pushUndoSnapshot(`추천 4인 배정 (${emptyWaitCourt.title})`);
    const previousPlayers = [...players];

    const updatedPlayers = players.map(p =>
      targetIds.has(p.id) ? { ...p, status: emptyWaitCourt.id } : p
    );

    setPlayers(updatedPlayers);
    setSelectedPlayerId(null);
    setIsRecommendOpen(false);

    const changed = updatedPlayers.filter((p, i) => p.status !== players[i].status);
    if (changed.length > 0) {
      const { error } = await supabase.from('players').upsert(changed);
      if (error) {
        setPlayers(previousPlayers);
        showPopup('alert', '오류', '추천 인원 배정 저장에 실패했습니다. 네트워크를 확인해주세요.');
      }
    }
  };

  // 실행 취소 스냅샷 저장 (최대 15단계)
  const pushUndoSnapshot = (label: string) => {
    setUndoStack(prev => [
      ...prev.slice(-14),
      {
        label,
        players: players.map(p => ({ ...p })),
        courts: courts.map(c => ({ ...c })),
        pairCounts: JSON.parse(JSON.stringify(pairCounts)),
      },
    ]);
  };

  // 실행 취소(Undo) 실행 함수
  const handleUndo = async () => {
    if (undoStack.length === 0 || isUndoing || isSubmitting) return;
    if (courts.some(c => c.start_time)) {
      return showPopup('alert', '실행 취소 불가', '현재 진행 중인 경기가 있어 실행 취소할 수 없습니다.\n경기를 먼저 종료하거나 초기화해주세요.');
    }

    const targetSnapshot = undoStack[undoStack.length - 1];
    const currentPlayersBackup = players.map(p => ({ ...p }));
    const currentCourtsBackup = courts.map(c => ({ ...c }));
    const currentPairCountsBackup = JSON.parse(JSON.stringify(pairCounts));

    setIsUndoing(true);
    isUndoingRef.current = true;
    setUndoStack(prev => prev.slice(0, -1));
    setSelectedPlayerId(null);

    // 화면 즉시 복구
    setPlayers(targetSnapshot.players);
    setCourts(targetSnapshot.courts);
    setPairCounts(targetSnapshot.pairCounts);

    try {
      // 1. courts 동기화
      const prevCourtIds = new Set(currentCourtsBackup.map(c => c.id));
      const targetCourtIds = new Set(targetSnapshot.courts.map(c => c.id));
      const addedCourtIds = [...prevCourtIds].filter(id => !targetCourtIds.has(id));

      if (addedCourtIds.length > 0) {
        const { error: delCourtErr } = await supabase.from('courts').delete().in('id', addedCourtIds);
        if (delCourtErr) throw delCourtErr;
      }
      if (targetSnapshot.courts.length > 0) {
        const { error: upsertCourtErr } = await supabase.from('courts').upsert(targetSnapshot.courts);
        if (upsertCourtErr) throw upsertCourtErr;
      }

      // 2. players 동기화
      const prevPlayerIds = new Set(currentPlayersBackup.map(p => p.id));
      const targetPlayerIds = new Set(targetSnapshot.players.map(p => p.id));
      const addedPlayerIds = [...prevPlayerIds].filter(id => !targetPlayerIds.has(id));

      if (addedPlayerIds.length > 0) {
        const { error: delPlayerErr } = await supabase.from('players').delete().in('id', addedPlayerIds);
        if (delPlayerErr) throw delPlayerErr;
      }
      if (targetSnapshot.players.length > 0) {
        const { error: upsertPlayerErr } = await supabase.from('players').upsert(targetSnapshot.players);
        if (upsertPlayerErr) throw upsertPlayerErr;
      }

      await fetchPlayers();
      await fetchCourts();
    } catch (error) {
      console.error('실행 취소 실패:', error);
      setPlayers(currentPlayersBackup);
      setCourts(currentCourtsBackup);
      setPairCounts(currentPairCountsBackup);
      showPopup('alert', '실행 취소 오류', '이전 상태로 되돌리는 중 오류가 발생했습니다.');
    } finally {
      setIsUndoing(false);
      setTimeout(() => {
        isUndoingRef.current = false;
      }, 300);
    }
  };

  // 1초마다 실시간 시간 갱신
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  // 최초 랜더링 시 데이터 세팅 및 실시간 DB 구독
  useEffect(() => {
    fetchPlayers();
    fetchCourts();
    fetchDbMembers();
    
    const playersubscription = supabase.channel('players_channel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players' }, () => {
        if (!isUndoingRef.current) fetchPlayers();
      }).subscribe();

    const courtSubscription = supabase.channel('courts_channel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'courts' }, () => {
        if (!isUndoingRef.current) fetchCourts();
      }).subscribe();

    return () => { supabase.removeChannel(playersubscription); supabase.removeChannel(courtSubscription); };
  }, []);

  const fetchPlayers = async () => {
    const { data } = await supabase.from('players').select('*').order('id', { ascending: true });
    if (data) setPlayers(data);
  };

  const fetchCourts = async () => {
    const { data } = await supabase.from('courts').select('*');
    if (data) {
      const sortedCourts = data.sort((a, b) => {
        const orderWeight: Record<string, number> = { game: 1, wait: 2, lesson: 3 };
        return (orderWeight[a.type] || 99) - (orderWeight[b.type] || 99) || (a.order_idx - b.order_idx);
      });
      setCourts(sortedCourts);
    }
  };

  const fetchDbMembers = async () => {
    const { data } = await supabase
      .from('members')
      .select('id, name, age, gender, grade, role, created_at, is_favorite')
      .eq('del_type', 'N');
    
    if (data) {
      const membersData = data as DbMember[];
      membersData.sort((a, b) => {
        const getRoleRank = (role: string) => {
          if (role === '모임장') return 1;
          if (role === '운영진') return 2;
          return 3; 
        };
        const rankA = getRoleRank(a.role);
        const rankB = getRoleRank(b.role);
        if (rankA !== rankB) return rankA - rankB;
        
        const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return dateA - dateB;
      });
      setDbMembers(membersData);
    }
  };

  const formatTime = (startTime: number) => {
    const diff = Math.floor((now - startTime) / 1000);
    const m = String(Math.floor(diff / 60)).padStart(2, '0');
    const s = String(diff % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  // 코트 이름 즉시 수정 (로컬 상태 갱신)
  const handleCourtRenameChange = (id: string, newTitle: string) => {
     setCourts(courts.map(c => c.id === id ? { ...c, title: newTitle } : c)); 
  };

  // [Rollback 추가] 코트 이름 DB 저장
  const handleCourtRenameSave = async (id: string, newTitle: string) => {
    if (!newTitle.trim()) { fetchCourts(); return; }
    const { error } = await supabase.from('courts').update({ title: newTitle }).eq('id', id);
    if (error) {
      showPopup('alert', '오류', '코트 이름 수정에 실패했습니다. 네트워크를 확인해주세요.');
      fetchCourts(); // 원래 데이터로 복구
    }
  };

  // [Rollback 추가] 새로운 게임 코트 추가
  const handleAddGameCourt = async () => {
    const gameCourts = courts.filter(c => c.type === 'game');
    if (gameCourts.length >= 8) {
      return showPopup('alert', '알림', '게임 코트는 최대 8개까지만 추가할 수 있습니다.');
    }
  
    const newIndex = gameCourts.length + 1;
    const newCourtId = `court-${Date.now()}`;
    const newCourtTitle = `${newIndex}번 코트`;
    const maxOrder = Math.max(...courts.map(c => c.order_idx || 0), 0);
    const newCourt: Court = { id: newCourtId, title: newCourtTitle, type: 'game', order_idx: maxOrder + 1, start_time: null };

    pushUndoSnapshot('게임 코트 추가');
    const previousCourts = [...courts]; // 백업
    setCourts([...courts, newCourt]); // 화면 선반영

    const { error } = await supabase.from('courts').insert([newCourt]);
    if (error) {
      setCourts(previousCourts); // 롤백
      showPopup('alert', '오류', '코트 추가에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };

  const handleAddWaitCourt = async () => {
    const waitCourts = courts.filter(c => c.type === 'wait');
    if (waitCourts.length >= 8) {
      return showPopup('alert', '알림', '대기 코트는 최대 8개까지만 추가할 수 있습니다.');
    }

    const newCourtId = `wait-${Date.now()}`;
    const newCourtTitle = '대기';
    const maxOrder = Math.max(...courts.map(c => c.order_idx || 0), 0);
    const newCourt: Court = { id: newCourtId, title: newCourtTitle, type: 'wait', order_idx: maxOrder + 1, start_time: null };

    pushUndoSnapshot('대기 코트 추가');
    const previousCourts = [...courts];
    setCourts([...courts, newCourt]);

    const { error } = await supabase.from('courts').insert([newCourt]);
    if (error) {
      setCourts(previousCourts);
      showPopup('alert', '오류', '대기 코트 추가에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };

  // [Rollback 추가] 기존 게임 코트 삭제
  const handleDeleteCourt = async (courtId: string) => {
    const targetCourt = courts.find(c => c.id === courtId);
    if (!targetCourt) return;

    // 1. 게임 코트인 경우에만 최소 2개 유지 조건 검사
    if (targetCourt.type === 'game') {
      const gameCourts = courts.filter(c => c.type === 'game');
      if (gameCourts.length <= 2) {
        return showPopup('alert', '알림', '게임 코트는 최소 2개 이상 유지되어야 합니다.');
      }
    }
    
    // 2. 진행 중인 경기가 있는지 확인
    if (targetCourt.start_time) {
      return showPopup('alert', '알림', '현재 경기가 진행 중인 코트는 삭제할 수 없습니다.');
    }
    
    // 3. 대기 코트인 경우에만 최소 2개 유지 조건 검사
    if (targetCourt.type === 'wait') {
      const waitCourts = courts.filter(c => c.type === 'wait');
      if (waitCourts.length <= 2) {
        return showPopup('alert', '알림', '대기 코트는 최소 2개 이상 유지되어야 합니다.');
      }
    }

    // 4. 코트에 배정된 인원이 있는지 확인
    const playersInCourt = players.filter(p => p.status === courtId);
    if (playersInCourt.length > 0) {
      return showPopup('alert', '알림', `해당 코트에 선수가 ${playersInCourt.length}명 배정되어 있어 삭제할 수 없습니다. (먼저 코트를 비워주세요)`);
    }

    pushUndoSnapshot('코트 삭제');
    const previousCourts = [...courts]; // 백업
    setCourts(courts.filter(c => c.id !== courtId)); // 화면 선반영

    const { error } = await supabase.from('courts').delete().eq('id', courtId);
    if (error) {
      setCourts(previousCourts); // 롤백
      showPopup('alert', '오류', '코트 삭제에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };

  // [Rollback 추가] 게스트 신규 등록
  const handleRegister = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!name.trim()) return showPopup('alert', '입력 오류', '이름을 입력해주세요.');
    
    const isAlreadyInPlayers = players.some(p => p.name.trim() === name.trim() && p.gender === gender);
    if (isAlreadyInPlayers) return showPopup('alert', '중복 등록', '이미 현장에 등록된 선수입니다.');

    const isExistingMember = dbMembers.some(m => m.name.trim() === name.trim() && m.gender === gender);

    const addNewPlayer = async () => {
      const newPlayer: Player = {
        id: Date.now().toString(),
        name: name.trim(),
        age: age.trim() || '1',
        gender,
        grade,
        count: 0,
        status: 'lobby',
        role: 'guest',
      };
      
      pushUndoSnapshot('게스트 등록');
      const previousPlayers = [...players]; // 백업
      setPlayers(prev => [...prev, newPlayer]); // 화면 선반영
      setName(''); setAge(''); nameInputRef.current?.focus();
      
      const { error } = await supabase.from('players').insert([newPlayer]);
      if (error) {
        setPlayers(previousPlayers); // 롤백
        showPopup('alert', '오류', '게스트 등록에 실패했습니다. 네트워크를 확인해주세요.');
      }
    };

    if (isExistingMember) {
      showPopup('confirm', '회원 중복 확인', '기존 회원 명단에 동일한 이름과 성별을 가진 회원이 있습니다. 정말로 새로운 게스트로 등록하시겠습니까?', () => {
        closePopup();
        addNewPlayer();
      });
    } else {
      addNewPlayer();
    }
  };

  // [Rollback 추가] 정회원 목록에서 로비로 불러오기
  const handleAddMemberToLobby = async (member: DbMember) => {
    const newPlayer: Player = { 
      id: Date.now().toString() + Math.floor(Math.random() * 1000), 
      name: member.name, age: member.age, gender: member.gender, grade: member.grade, count: 0, status: 'lobby', role: member.role
    };
    
    pushUndoSnapshot('회원 불러오기');
    const previousPlayers = [...players]; // 백업
    setPlayers(prev => [...prev, newPlayer]); // 화면 선반영
    
    const { error } = await supabase.from('players').insert([newPlayer]);
    if (error) {
      setPlayers(previousPlayers); // 롤백
      showPopup('alert', '오류', '회원 불러오기에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };

  // [Rollback 추가] 참석 취소 (완전 삭제) 통합 함수
  const executeDelete = async (id: string) => {
    pushUndoSnapshot('선수 삭제');
    const previousPlayers = [...players]; // 백업
    setPlayers(players.filter(p => p.id !== id)); // 화면 선반영
    
    const { error } = await supabase.from('players').delete().eq('id', id);
    if (error) {
      setPlayers(previousPlayers); // 롤백
      showPopup('alert', '오류', '참석 취소 처리에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };

  const handleDelete = async (id: string) => {
    const targetPlayer = players.find(p => p.id === id);
    if (targetPlayer && targetPlayer.count >= 1) {
      showPopup('confirm', '선수 삭제', `이미 ${targetPlayer.count}게임을 진행했습니다. 삭제하시겠습니까?`, async () => {
        closePopup();
        await executeDelete(id);
      });
      return;
    }
    await executeDelete(id);
  };

  // 드래그 시작
  const handleDragStart = (e: DragEvent<HTMLElement>, playerId: string) => {
    const player = players.find(p => p.id === playerId);
    const playerCourt = courts.find(c => c.id === player?.status);
    if (player && playerCourt?.start_time) { e.preventDefault(); return; }
    e.dataTransfer.setData('playerId', playerId);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => { e.preventDefault(); };

  // [Rollback 추가] 드래그 앤 드롭으로 배정
  const handleDrop = async (e: DragEvent<HTMLDivElement>, targetSlotId: string) => {
    e.preventDefault();
    const playerId = e.dataTransfer.getData('playerId');
    const currentPlayer = players.find(p => p.id === playerId);

    if (!currentPlayer || currentPlayer.status === targetSlotId) return;
    const targetCourt = courts.find(c => c.id === targetSlotId);
    
    if (targetSlotId !== 'lobby' && targetCourt?.type !== 'lesson' && players.filter(p => p.status === targetSlotId).length >= 4) {
      return showPopup('alert', '배정 불가', '최대 4명입니다.');
    }

    pushUndoSnapshot('선수 이동(드래그)');
    const previousPlayers = [...players]; // 백업
    setPlayers(players.map(p => p.id === playerId ? { ...p, status: targetSlotId } : p)); // 화면 선반영
    
    const { error } = await supabase.from('players').update({ status: targetSlotId }).eq('id', playerId);
    if (error) {
      setPlayers(previousPlayers); // 롤백
      showPopup('alert', '오류', '코트 이동에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };

  const handlePlayerClick = (playerId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const player = players.find(p => p.id === playerId);
    const playerCourt = courts.find(c => c.id === player?.status);
    if (player && playerCourt?.start_time) return showPopup('alert', '작업 불가', '진행 중인 경기에서는 뺄 수 없습니다.');
    setSelectedPlayerId(prev => (prev === playerId ? null : playerId));
  };

  // [Rollback 추가] 클릭으로 배정
  const handleSlotClick = async (targetSlotId: string) => {
    if (!selectedPlayerId) return;
    const playerId = selectedPlayerId;
    const currentPlayer = players.find(p => p.id === playerId);
    if (!currentPlayer || currentPlayer.status === targetSlotId) { setSelectedPlayerId(null); return; }
    
    const targetCourt = courts.find(c => c.id === targetSlotId);
    if (targetSlotId !== 'lobby' && targetCourt?.type !== 'lesson' && players.filter(p => p.status === targetSlotId).length >= 4) {
      showPopup('alert', '배정 불가', '최대 4명입니다.'); setSelectedPlayerId(null); return;
    }
    
    pushUndoSnapshot('선수 이동(클릭)');
    const previousPlayers = [...players]; // 백업
    setPlayers(players.map(p => p.id === playerId ? { ...p, status: targetSlotId } : p)); // 화면 선반영
    setSelectedPlayerId(null); 
    
    const { error } = await supabase.from('players').update({ status: targetSlotId }).eq('id', playerId);
    if (error) {
      setPlayers(previousPlayers); // 롤백
      showPopup('alert', '오류', '코트 이동에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };

  // 대기 코트 선수들을 특정 게임 코트로 단체 이동 & 앞 대기 코트가 비어 있을 때만 순번 당기기
  const handleMoveTeam = async (fromSlotId: string, toSlotId: string) => {
    const targetCourt = courts.find(c => c.id === toSlotId);
    const playersToMove = players.filter(p => p.status === fromSlotId);
    const playersInTarget = players.filter(p => p.status === toSlotId);

    if (targetCourt?.start_time) {
      return showPopup('alert', '이동 불가', '현재 경기가 진행 중인 코트로는 이동할 수 없습니다.');
    }
    if (playersInTarget.length + playersToMove.length > 4) {
      return showPopup('alert', '이동 불가', '코트 정원(4명)을 초과하여 이동할 수 없습니다. (먼저 코트를 비워주세요)');
    }

    const orderedWaitCourts = courts
      .filter(c => c.type === 'wait')
      .sort((a, b) => a.order_idx - b.order_idx);

    const fromWaitIdx = orderedWaitCourts.findIndex(c => c.id === fromSlotId);

    const willBeEmpty = new Map<string, boolean>();
    orderedWaitCourts.forEach(c => {
      if (c.id === fromSlotId) {
        willBeEmpty.set(c.id, true);
      } else {
        willBeEmpty.set(c.id, players.filter(p => p.status === c.id).length === 0);
      }
    });

    const shiftTargetByPlayerId = new Map<string, string>();
    if (fromWaitIdx !== -1) {
      for (let i = fromWaitIdx + 1; i < orderedWaitCourts.length; i++) {
        const prevWaitCourt = orderedWaitCourts[i - 1];
        const currWaitCourt = orderedWaitCourts[i];
        const currPlayers = players.filter(p => p.status === currWaitCourt.id);

        if (currPlayers.length === 0) continue;

        if (!prevWaitCourt || prevWaitCourt.start_time || !willBeEmpty.get(prevWaitCourt.id)) {
          continue;
        }

        currPlayers.forEach(p => {
          shiftTargetByPlayerId.set(p.id, prevWaitCourt.id);
        });

        willBeEmpty.set(prevWaitCourt.id, false);
        willBeEmpty.set(currWaitCourt.id, true);
      }
    }

    pushUndoSnapshot('대기 코트 단체 이동');
    const previousPlayers = [...players];

    const updatedPlayers = players.map(p => {
      if (p.status === fromSlotId) {
        return { ...p, status: toSlotId };
      }
      const nextWaitId = shiftTargetByPlayerId.get(p.id);
      if (nextWaitId) {
        return { ...p, status: nextWaitId };
      }
      return p;
    });

    setPlayers(updatedPlayers);
    setSelectedPlayerId(null);

    const changed = updatedPlayers.filter((p, i) => p.status !== players[i].status);
    if (changed.length > 0) {
      const { error } = await supabase.from('players').upsert(changed);
      if (error) {
        setPlayers(previousPlayers);
        showPopup('alert', '오류', '코트 일괄 이동 처리에 실패했습니다. 네트워크를 확인해주세요.');
      }
    }
  };

  // [Rollback 추가] 초기화 (선수들 로비로 튕겨내기)
  const resetSlot = async (slotId: string) => {
    pushUndoSnapshot('코트 초기화');
    const previousPlayers = [...players];
    const previousCourts = [...courts];
    
    const updatedPlayers = players.map(p => p.status === slotId ? { ...p, status: 'lobby' } : p);
    
    // 화면 선반영
    setPlayers(updatedPlayers);
    setCourts(courts.map(c => c.id === slotId ? { ...c, start_time: null } : c));
    
    try {
      const { error: courtError } = await supabase.from('courts').update({ start_time: null }).eq('id', slotId);
      if (courtError) throw courtError;
      
      const changed = updatedPlayers.filter((p, i) => p.status !== players[i].status);
      if (changed.length > 0) {
        const { error: playersError } = await supabase.from('players').upsert(changed);
        if (playersError) throw playersError;
      }
    } catch (error) {
      setPlayers(previousPlayers); // 롤백
      setCourts(previousCourts); // 롤백
      showPopup('alert', '오류', '코트 초기화에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };
  
  // [Rollback 추가] 경기 시작
  const startGame = async (slotId: string) => {
    if (players.filter(p => p.status === slotId).length !== 4) return showPopup('alert', '시작 불가', '4명이 모여야 시작할 수 있습니다.');
    setSelectedPlayerId(null);
    
    const previousCourts = [...courts];
    const nowTime = Date.now();
    
    setCourts(courts.map(c => c.id === slotId ? { ...c, start_time: nowTime } : c)); // 화면 선반영 타이머 작동
    
    const { error } = await supabase.from('courts').update({ start_time: nowTime }).eq('id', slotId);
    if (error) {
      setCourts(previousCourts); // 롤백
      showPopup('alert', '오류', '경기 시작에 실패했습니다. 네트워크를 확인해주세요.');
    }
  };

  // [Rollback 추가] 경기 종료 로직
  const finishGame = async (slotId: string) => {
    if (isFinishingRef.current[slotId]) return;
    const court = courts.find(c => c.id === slotId);
    if (!court?.start_time || players.filter(p => p.status === slotId).length !== 4) return;
    
    isFinishingRef.current[slotId] = true;
    setProcessingCourtId(slotId);

    pushUndoSnapshot('경기 종료');
    const previousCourts = [...courts];
    const previousPlayers = [...players];
    const previousPairCounts = { ...pairCounts };

    try {
      // 1. 화면 선반영 (Optimistic Update)
      setCourts(courts.map(c => c.id === slotId ? { ...c, start_time: null } : c));

      const courtPlayers = players.filter(p => p.status === slotId);
      setPairCounts(prev => {
        const next = { ...prev };
        courtPlayers.forEach(p1 => {
          if (!next[p1.id]) next[p1.id] = {};
          courtPlayers.forEach(p2 => {
            if (p1.id !== p2.id) {
              next[p1.id][p2.id] = (next[p1.id][p2.id] || 0) + 1;
            }
          });
        });
        return next;
      });

      const currentTime = Date.now();
      
      // 해당 코트 인원만 로비로 이동시킴 (자동 밀어내기 로직 제거됨)
      const updatedPlayers = players.map(p => {
        if (p.status === slotId) return { ...p, status: 'lobby', count: p.count + 1, last_game_end_time: currentTime };
        return p;
      });

      setPlayers(updatedPlayers);

      // 2. DB 동기화
      const { error: courtError } = await supabase.from('courts').update({ start_time: null }).eq('id', slotId);
      if (courtError) throw courtError;

      const changed = updatedPlayers.filter((p, i) => p.status !== players[i].status || p.count !== players[i].count);
      if (changed.length > 0) {
        const { error: playerError } = await supabase.from('players').upsert(changed);
        if (playerError) throw playerError;
      }
    } catch (error) {
      // 3. 실패 시 롤백
      setCourts(previousCourts);
      setPlayers(previousPlayers);
      setPairCounts(previousPairCounts);
      showPopup('alert', '오류', '경기 종료 처리에 실패했습니다. 네트워크를 확인해주세요.');
    } finally {
      setTimeout(() => { isFinishingRef.current[slotId] = false; setProcessingCourtId(null); }, 1000);
    }
  };

  const handleDayClose = async () => {
    if (isSubmitting) return;

    if (courts.some(court => court.start_time)) return showPopup('alert', '마감 불가', '현재 진행 중인 경기가 있습니다.');
    if (players.length === 0) return showPopup('alert', '마감 불가', '참여한 선수가 없습니다.');

    const nowTime = new Date();
    const todayDate = `${nowTime.getFullYear()}-${String(nowTime.getMonth() + 1).padStart(2, '0')}-${String(nowTime.getDate()).padStart(2, '0')}`;

    try {
      const { data: existingGatherings } = await supabase
        .from('gatherings')
        .select('id')
        .eq('gathering_date', todayDate);

      if (existingGatherings && existingGatherings.length > 0) {
        return showPopup('alert', '중복 마감', '오늘 일자로 이미 등록된 정모 기록이 있습니다. 마감을 중단합니다.');
      }

      showPopup('confirm', '정모 마감', `[${locationTitle} / ${timeTitle}] 정모 기록을 저장하고 참석 회원들을 출석 처리하시겠습니까?`, async () => {
        closePopup();
        setIsSubmitting(true);
        
        try {
          const { data: newGathering, error: gatheringError } = await supabase.from('gatherings').insert([{
            gathering_date: todayDate,
            location: locationTitle,
            start_time: timeTitle,
            memo: memoTitle
          }]).select().single();

          if (gatheringError || !newGathering) throw new Error('정모 생성 실패');
          
          const currentGatheringId = newGathering.id;
          const { data: allMembers } = await supabase.from('members').select('id, name, age, gender');
          
          if (allMembers && allMembers.length > 0) {
            const { data: existingAttendances } = await supabase.from('attendances').select('member_id').eq('attended_date', todayDate);
            const alreadyCheckedMemberIds = new Set(existingAttendances?.map(a => a.member_id) || []);
            
            const attendanceInserts: { gathering_id: string; member_id: string; attended_date: string }[] = [];
            const guestAttendanceInserts: { name: string; age: string; gender: string; grade: string; gathering_id: string; attended_date: string }[] = [];

            players.forEach(p => {
              const matchedMember = allMembers.find(m => 
                m.name.trim() === p.name.trim() && 
                String(m.age).replace(/[^0-9]/g, '') === String(p.age).replace(/[^0-9]/g, '') && 
                m.gender === p.gender
              );

              if (matchedMember) {
                if (!alreadyCheckedMemberIds.has(matchedMember.id)) {
                  attendanceInserts.push({
                    gathering_id: currentGatheringId,
                    member_id: matchedMember.id,
                    attended_date: todayDate
                  });
                  alreadyCheckedMemberIds.add(matchedMember.id);
                }
              } else {
                guestAttendanceInserts.push({
                  name: p.name,
                  age: p.age,
                  gender: p.gender,
                  grade: p.grade,
                  gathering_id: currentGatheringId,
                  attended_date: todayDate
                });
              }
            });

            if (attendanceInserts.length > 0) {
              await supabase.from('attendances').insert(attendanceInserts);
            }
            if (guestAttendanceInserts.length > 0) {
              await supabase.from('guest_attendances').insert(guestAttendanceInserts);
            }
          }

          await supabase.from('players').delete().neq("id", '0');
          setPlayers([]);
          setPairCounts({});
          setUndoStack([]);
          localStorage.removeItem('todayPairCounts');
          
          showPopup('alert', '마감 완료', '성공적으로 데이터 전송 및 마감이 완료되었습니다.\n이제 이동하셔도 됩니다.');
        } catch (innerError) {
          console.error('마감 전송 에러:', innerError);
          showPopup('alert', '오류', '데이터 전송 중 통신 오류가 발생했습니다. 다시 시도해 주세요.');
        } finally {
          setIsSubmitting(false); 
        }
      });
    } catch (error) {
      console.error('마감 사전 체크 에러:', error);
      showPopup('alert', '오류', '마감 준비 처리 중 오류가 발생했습니다.');
    }
  };

  return (
    <div className="flex flex-col h-full relative">
      <div className="bg-white px-6 py-3 border-b border-slate-200 flex items-center justify-between shadow-xs z-10">
        
        <div className="flex items-center gap-3">
          <span className="text-xs font-bold bg-indigo-100 text-indigo-700 px-2.5 py-1 rounded-md">관리자 모드</span>
          
          {isEditingInfo ? (
            <div className="flex items-center gap-2 flex-wrap">
              <input type="text" value={locationTitle} onChange={(e) => setLocationTitle(e.target.value)} placeholder="장소 입력" className="text-xs font-bold text-slate-800 border border-indigo-500 rounded px-2 py-1 outline-none w-44" />
              <input type="text" value={timeTitle} onChange={(e) => setTimeTitle(e.target.value)} placeholder="시간 입력" className="text-xs font-bold text-slate-800 border border-indigo-500 rounded px-2 py-1 outline-none w-28" />
              <input type="text" value={memoTitle} onChange={(e) => setMemoTitle(e.target.value)} placeholder="비고 입력" className="text-xs font-bold text-slate-800 border border-indigo-500 rounded px-2 py-1 outline-none w-28" />
              <button onClick={() => setIsEditingInfo(false)} className="bg-indigo-600 text-white text-xs font-bold px-3 py-1 rounded hover:bg-indigo-700">저장</button>
            </div>
          ) : (
            <h1 onClick={() => setIsEditingInfo(true)} className="text-sm font-extrabold text-slate-800 cursor-pointer hover:text-indigo-600 transition-colors flex items-center gap-2" title="클릭하여 장소, 시간, 비고 수정">
              📍 {locationTitle} <span className="text-slate-500 font-medium">({timeTitle} / {memoTitle})</span>
              <span className="text-xs text-indigo-500 font-normal">(수정)</span>
            </h1>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0 || isUndoing}
            title={undoStack.length > 0 ? `되돌리기: ${undoStack[undoStack.length - 1].label}` : '되돌릴 작업 없음'}
            className={`h-8 px-3.5 text-xs font-bold rounded-lg border transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
              undoStack.length === 0 || isUndoing
                ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 shadow-xs active:scale-95 cursor-pointer'
            }`}
          >
            ↩ 실행 취소 {undoStack.length > 0 ? `(${undoStack.length})` : ''}
          </button>
          <button 
            onClick={() => setIsAddModalOpen(true)} 
            className="h-8 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-95 cursor-pointer"
          >
            + 코트 추가
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        <LobbyPanel 
          isRegOpen={isRegOpen} setIsRegOpen={setIsRegOpen}
          name={name} setName={setName} age={age} setAge={setAge}
          gender={gender} setGender={setGender} grade={grade} setGrade={setGrade}
          nameInputRef={nameInputRef} handleRegister={handleRegister}
          players={players} selectedPlayerId={selectedPlayerId}
          handleDragStart={handleDragStart} handlePlayerClick={handlePlayerClick}
          handleDelete={handleDelete} handleDragOver={handleDragOver}
          handleDrop={handleDrop} handleSlotClick={handleSlotClick}
          onOpenMemberPopup={() => setIsMemberPopupOpen(true)}
          onOpenRecommendPopup={handleOpenRecommendPopup}
          now={now}
        />
        
        <CourtSection 
          viewMode="admin"
          courts={courts} players={players}
          selectedPlayerId={selectedPlayerId} processingCourtId={processingCourtId} formatTime={formatTime}
          handleCourtRenameChange={handleCourtRenameChange} handleCourtRenameSave={handleCourtRenameSave}
          handleDragOver={handleDragOver} handleDrop={handleDrop} handleSlotClick={handleSlotClick}
          handleDragStart={handleDragStart} handlePlayerClick={handlePlayerClick}
          resetSlot={resetSlot} finishGame={finishGame} startGame={startGame}
          isFinishingRef={isFinishingRef} handleDayClose={handleDayClose}
          onDeleteCourt={handleDeleteCourt}
          pairCounts={pairCounts}
          handleMoveTeam={handleMoveTeam} 
        />
      </div>

      <CustomPopup popup={popup} onClose={closePopup} />
      
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-[100] p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col border border-slate-100">
            {/* 팝업 헤더 */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex justify-between items-center">
              <div>
                <h3 className="text-base font-extrabold text-slate-800">코트 추가</h3>
                <p className="text-xs text-slate-500 mt-0.5">추가할 코트 유형을 선택해주세요.</p>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center font-bold text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
              >
                ✕
              </button>
            </div>

            {/* 카드 선택 버튼 2개 */}
            <div className="p-6 grid grid-cols-2 gap-4">
              {/* 1. 게임 코트 버튼 */}
              <button
                onClick={() => {
                  handleAddGameCourt();
                  setIsAddModalOpen(false);
                }}
                className="group flex flex-col items-center p-5 rounded-2xl border-2 border-emerald-100 bg-emerald-50/40 hover:bg-emerald-50 hover:border-emerald-500 hover:shadow-md transition-all active:scale-95 text-center cursor-pointer"
              >
                {/* 배드민턴 경기 코트 일러스트 아이콘 */}
                <div className="w-16 h-16 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-md shadow-emerald-200 group-hover:scale-105 transition-transform mb-3">
                  <svg className="w-9 h-9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" />
                    <line x1="3" y1="12" x2="21" y2="12" stroke="currentColor" strokeWidth="2" strokeDasharray="1.5 1.5" />
                    <line x1="12" y1="3" x2="12" y2="21" stroke="currentColor" />
                    <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                  </svg>
                </div>
                <span className="font-extrabold text-slate-800 text-sm group-hover:text-emerald-700 transition-colors">게임 코트</span>
                <span className="text-[11px] text-slate-500 mt-1">4인 경기 및 타이머</span>
                <span className="mt-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">경기 진행</span>
              </button>

              {/* 2. 대기 코트 버튼 */}
              <button
                onClick={() => {
                  handleAddWaitCourt();
                  setIsAddModalOpen(false);
                }}
                className="group flex flex-col items-center p-5 rounded-2xl border-2 border-amber-100 bg-amber-50/40 hover:bg-amber-50 hover:border-amber-500 hover:shadow-md transition-all active:scale-95 text-center cursor-pointer"
              >
                {/* 대기석/타이머 일러스트 아이콘 */}
                <div className="w-16 h-16 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-md shadow-amber-200 group-hover:scale-105 transition-transform mb-3">
                  <svg className="w-9 h-9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <circle cx="12" cy="12" r="8" stroke="currentColor" />
                    <polyline points="12 7 12 12 15 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    <path d="M5 21h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </div>
                <span className="font-extrabold text-slate-800 text-sm group-hover:text-amber-700 transition-colors">대기 코트</span>
                <span className="text-[11px] text-slate-500 mt-1">다음 게임 팀 사전 구성</span>
                <span className="mt-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700">대기/이동</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {isMemberPopupOpen && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-[100] p-4">
          <div className={`flex flex-col md:flex-row items-stretch gap-3 w-full ${isFavoriteDrawerOpen ? 'max-w-3xl' : 'max-w-sm'} max-h-[80vh] transition-all`}>
            {/* 기존 회원 불러오기 카드 */}
            <div className="bg-white rounded-2xl shadow-xl w-full md:w-96 flex flex-col overflow-hidden shrink-0">
              <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <h2 className="text-lg font-extrabold text-slate-800">기존 회원 불러오기</h2>
                <button
                  onClick={() => {
                    setIsMemberPopupOpen(false);
                    setMemberSearchTerm('');
                    setIsFavoriteDrawerOpen(false);
                  }}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                </button>
              </div>
              
              <div className="p-4 border-b border-slate-100 flex items-center gap-2">
                <input 
                  type="text" 
                  placeholder="이름 검색..." 
                  value={memberSearchTerm}
                  onChange={(e) => setMemberSearchTerm(e.target.value)}
                  className="flex-1 px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setIsFavoriteDrawerOpen(prev => !prev)}
                  title="즐겨찾기 목록 열기/닫기"
                  className={`w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center text-base font-bold transition-colors cursor-pointer ${
                    isFavoriteDrawerOpen
                      ? 'bg-amber-100 text-amber-600 border-amber-300'
                      : 'bg-slate-50 text-amber-500 border-slate-200 hover:bg-amber-50'
                  }`}
                >
                  ★
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-2">
                {dbMembers
                  .filter(m => m.name.includes(memberSearchTerm))
                  .map(member => {
                    const isAdded = players.some(p => {
                      const playerAge = String(p.age).replace(/[^0-9]/g, '');
                      const memberAge = String(member.age).replace(/[^0-9]/g, '');
                      
                      return p.name === member.name && p.gender === member.gender && playerAge === memberAge && p.role === member.role;
                    });

                    return (
                      <div key={member.id} className="flex items-center justify-between p-3 hover:bg-slate-50 rounded-xl transition-colors border-b border-slate-50 last:border-0">
                        <div>
                          <div className="font-bold text-slate-800 flex items-center gap-1.5">
                            {member.name}
                            {member.role === '모임장' && (
                              <span className="bg-purple-100 text-purple-700 text-xs font-extrabold px-2 py-0.5 rounded-full border border-purple-200">모임장</span>
                            )}
                            {member.role === '운영진' && (
                              <span className="bg-blue-100 text-blue-700 text-xs font-extrabold px-2 py-0.5 rounded-full border border-blue-200">운영진</span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{member.gender} · {member.grade}조</div>
                        </div>
                        <button
                          onClick={() => handleAddMemberToLobby(member)}
                          disabled={isAdded}
                          className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                            isAdded 
                              ? 'bg-slate-100 text-slate-400 cursor-not-allowed' 
                              : 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200'
                          }`}
                        >
                          {isAdded ? '추가됨' : '추가'}
                        </button>
                      </div>
                    );
                  })}
                {dbMembers.filter(m => m.name.includes(memberSearchTerm)).length === 0 && (
                  <div className="text-center text-slate-400 text-sm py-10">검색된 회원이 없습니다.</div>
                )}
              </div>
            </div>

            {/* 별표 아이콘 클릭 시 옆으로 생성되는 즐겨찾기 회원 목록 */}
            {isFavoriteDrawerOpen && (
              <div className="bg-white rounded-2xl shadow-xl flex-1 flex flex-col overflow-hidden border border-amber-200 min-h-[240px]">
                <div className="p-5 border-b border-amber-100 flex justify-between items-center bg-amber-50/70">
                  <h3 className="text-base font-extrabold text-amber-900">
                    ★ 즐겨찾기 회원 ({dbMembers.filter(m => m.is_favorite).length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsFavoriteDrawerOpen(false)}
                    className="text-slate-400 hover:text-slate-600 text-xs font-bold px-2 py-1 rounded hover:bg-white/70 cursor-pointer"
                  >
                    닫기
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-2">
                  {dbMembers
                    .filter(m => m.is_favorite)
                    .map(member => {
                      const isAdded = players.some(p => {
                        const playerAge = String(p.age).replace(/[^0-9]/g, '');
                        const memberAge = String(member.age).replace(/[^0-9]/g, '');
                        return p.name === member.name && p.gender === member.gender && playerAge === memberAge && p.role === member.role;
                      });

                      return (
                        <div key={`fav-${member.id}`} className="flex items-center justify-between p-3 hover:bg-amber-50/40 rounded-xl transition-colors border-b border-slate-50 last:border-0">
                          <div>
                            <div className="font-bold text-slate-800 flex items-center gap-1.5">
                              {member.name}
                              {member.role === '모임장' && (
                                <span className="bg-purple-100 text-purple-700 text-xs font-extrabold px-2 py-0.5 rounded-full border border-purple-200">모임장</span>
                              )}
                              {member.role === '운영진' && (
                                <span className="bg-blue-100 text-blue-700 text-xs font-extrabold px-2 py-0.5 rounded-full border border-blue-200">운영진</span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">{member.gender} · {member.grade}조</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddMemberToLobby(member)}
                            disabled={isAdded}
                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                              isAdded
                                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                : 'bg-amber-100 text-amber-800 hover:bg-amber-200 cursor-pointer'
                            }`}
                          >
                            {isAdded ? '추가됨' : '추가'}
                          </button>
                        </div>
                      );
                    })}
                  {dbMembers.filter(m => m.is_favorite).length === 0 && (
                    <div className="text-center text-slate-400 text-sm py-10">즐겨찾기된 회원이 없습니다.</div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      
      {isRecommendOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 flex items-center justify-center z-[100] p-4"
          onClick={() => setIsRecommendOpen(false)}
        >
          <div
            className="bg-white rounded-lg shadow-xl border border-slate-200 w-full max-w-sm overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-800">추천 매칭 (4명)</h3>
              <button
                type="button"
                onClick={() => setIsRecommendOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-xs font-bold px-1.5 py-0.5 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 space-y-2">
              {recommendedPlayers.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between px-3 py-2 rounded-md bg-slate-50 border border-slate-100 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-400">{idx + 1}</span>
                    <span className="font-bold text-slate-800">{p.name}</span>
                    {p.role === 'guest' && (
                      <span className="bg-emerald-100 text-emerald-700 text-[10px] font-bold px-1.5 py-0.5 rounded">G</span>
                    )}
                  </div>
                  <span className="text-slate-500 font-medium">
                    {p.gender} · {p.grade}조 · {p.count}게임
                  </span>
                </div>
              ))}
            </div>

            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsRecommendOpen(false)}
                className="px-3 py-1.5 text-xs font-bold text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                닫기
              </button>
              <button
                type="button"
                onClick={handleApplyRecommendedPlayers}
                className="px-3.5 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer"
              >
                적용
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 전체 화면 로딩 오버레이 */}
      {isSubmitting && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex flex-col items-center justify-center">
          <div className="w-12 h-12 border-4 border-indigo-400 border-t-white rounded-full animate-spin mb-4"></div>
          <p className="text-white font-bold text-lg">데이터를 전송하고 있습니다...</p>
          <p className="text-indigo-200 text-sm mt-2">완료될 때까지 창을 닫거나 이동하지 마세요.</p>
        </div>
      )}
    </div>
  );
}
