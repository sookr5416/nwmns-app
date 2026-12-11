'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../lib/supabase';
import { Player, Court } from './types';
import CourtSection from './components/CourtSection';

export default function UserHomePage() {
  const router = useRouter();
  const [players, setPlayers] = useState<Player[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [now, setNow] = useState(Date.now());
  const [searchPlayerName, setSearchPlayerName] = useState('');

  // 타이머
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const formatTime = (startTime: number) => {
    const diff = Math.floor((now - startTime) / 1000);
    const m = String(Math.floor(diff / 60)).padStart(2, '0');
    const s = String(diff % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  // 실시간 데이터 구독
  useEffect(() => {
    const fetchPlayers = async () => {
      const { data } = await supabase.from('players').select('*');
      if (data) setPlayers(data);
    };

    const fetchCourts = async () => {
      const { data } = await supabase.from('courts').select('*').order('order_idx', { ascending: true });
      if (data) setCourts(data);
    };

    fetchPlayers();
    fetchCourts();

    const playersSub = supabase.channel('players_user')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players' }, fetchPlayers).subscribe();

    const courtsSub = supabase.channel('courts_user')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'courts' }, fetchCourts).subscribe();

    return () => {
      supabase.removeChannel(playersSub);
      supabase.removeChannel(courtsSub);
    };
  }, []);

  // Supabase admin 테이블 연동 로그인 처리
  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId, adminPw }),
      });

      if (response.ok) {
        setShowLoginModal(false);
        setAdminId('');
        setAdminPw('');
        setLoginError('');
        router.push('/admin/courts');
      } else {
        const data = await response.json();
        setLoginError(data.message || '로그인에 실패했습니다.');
      }
    } catch (err) {
      setLoginError('서버 통신에 실패했습니다.');
    } finally {
      setIsLoading(false);
    }
  };

  // 로그인 팝업 상태 관리
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [adminId, setAdminId] = useState('');
  const [adminPw, setAdminPw] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  return (
    <div className="flex flex-col h-screen w-screen bg-slate-50 text-slate-800 font-sans overflow-hidden relative">
      {/* 상단 내 이름 검색 바 */}
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 md:px-8 shrink-0 shadow-2xs z-10">
        <div className="max-w-7xl mx-auto flex items-center">
          <div className="relative w-full sm:w-64">
            <input
              type="text"
              value={searchPlayerName}
              onChange={(e) => setSearchPlayerName(e.target.value)}
              placeholder="내 이름 검색..."
              className="w-full pl-9 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs md:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <svg className="w-4 h-4 text-slate-400 absolute left-3 top-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            {searchPlayerName && (
              <button
                type="button"
                onClick={() => setSearchPlayerName('')}
                className="absolute right-2.5 top-1.5 text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
                aria-label="검색어 지우기"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 우측 하단 관리자 모드 접속 버튼 */}
      <button
        onClick={() => {
          setShowLoginModal(true);
          setAdminId('');
          setAdminPw('');
          setLoginError('');
        }}
        className="fixed bottom-6 right-6 bg-slate-800 text-white w-12 h-12 rounded-full shadow-lg flex items-center justify-center text-2xl hover:bg-indigo-600 transition-all z-[50] hover:scale-110 active:scale-95 cursor-pointer"
        title="관리자 모드 접속"
      >
        ⚙️
      </button>

      <CourtSection 
        viewMode="user" 
        courts={courts} 
        players={players} 
        formatTime={formatTime}
        now={now}
        searchPlayerName={searchPlayerName}
      />

      {/* 로그인 팝업 모달 */}
      {showLoginModal && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-[100] p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden animate-fade-in">
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h2 className="text-lg font-extrabold text-slate-800">관리자 로그인</h2>
              <button 
                onClick={() => setShowLoginModal(false)} 
                className="text-slate-400 hover:text-slate-600"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
              </button>
            </div>
            
            <form onSubmit={handleLogin} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">아이디</label>
                <input 
                  type="text" 
                  value={adminId}
                  disabled={isLoading}
                  onChange={(e) => {
                    setAdminId(e.target.value);
                    setLoginError('');
                  }}
                  autoFocus
                  placeholder="아이디를 입력하세요" 
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">비밀번호</label>
                <input 
                  type="password" 
                  value={adminPw}
                  disabled={isLoading}
                  onChange={(e) => {
                    setAdminPw(e.target.value);
                    setLoginError('');
                  }}
                  placeholder="비밀번호를 입력하세요" 
                  className={`w-full px-4 py-3 bg-slate-50 border rounded-xl text-sm focus:outline-none focus:ring-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                    loginError ? 'border-red-300 focus:ring-red-500' : 'border-slate-200 focus:ring-indigo-500'
                  }`}
                />
                {loginError && (
                  <p className="text-red-500 text-xs font-bold mt-2">{loginError}</p>
                )}
              </div>
              
              <button 
                type="submit" 
                disabled={isLoading}
                className={`w-full py-3 text-white rounded-xl font-bold transition-all flex items-center justify-center gap-2 ${
                  isLoading 
                    ? 'bg-indigo-400 cursor-not-allowed' 
                    : 'bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-200 active:scale-[0.98]'
                }`}
              >
                {isLoading ? (
                  <>
                    <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    보안 인증 중...
                  </>
                ) : (
                  '접속하기'
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}