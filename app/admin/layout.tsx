'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState, useRef } from 'react';

const SIDEBAR_STORAGE_KEY = 'admin_sidebar_open';

const MENU_ITEMS = [
  { name: '코트 및 대기 배정', href: '/admin/courts' },
  { name: '회원 명단 관리', href: '/admin/members' },
  { name: '정모 일정 관리', href: '/admin/attendance' },
  { name: '회원별 출석 관리', href: '/admin/member-attendance' },
  { name: '게스트 관리', href: '/admin/guests' },
  { name: '탈퇴 회원 관리', href: '/admin/member-delete' },
  { name: '로그 관리', href: '/admin/access-logs' },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [currentAdminId, setCurrentAdminId] = useState<string>('ADMIN');
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);

  // /api/admin/auth로 검증된 서버 세션 기준 관리자 ID를 보관한다.
  const adminIdRef = useRef<string>('ADMIN');

  useEffect(() => {
    adminIdRef.current = currentAdminId;
  }, [currentAdminId]);

  // 저장된 사이드바 열림/닫힘 상태를 초기 로드 시 복원한다.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (saved !== null) {
        setIsSidebarOpen(saved === 'true');
      }
    } catch {
      // localStorage 접근 불가 시 기본값(열림) 유지
    }
  }, []);

  const toggleSidebar = () => {
    setIsSidebarOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // 저장 실패 무시
      }
      return next;
    });
  };

  // 사이드바가 열려 있을 때 Esc 키로 닫을 수 있게 처리한다.
  useEffect(() => {
    if (!isSidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSidebarOpen(false);
        try {
          window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'false');
        } catch {
          // 저장 실패 무시
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSidebarOpen]);

  // 서버 API로 httpOnly 쿠키 세션 유효성을 검증한다.
  useEffect(() => {
    const verifySession = async () => {
      try {
        const res = await fetch('/api/admin/auth', { method: 'GET' });
        const data = await res.json();
        if (res.ok && data.isValid) {
          setIsAuthorized(true);
          if (data.adminId) {
            setCurrentAdminId(data.adminId);
            adminIdRef.current = data.adminId;
          }
        } else {
          alert('세션이 만료되었습니다.');
          router.replace('/');
        }
      } catch {
        router.replace('/');
      }
    };
    verifySession();
  }, [router]);

  // 창 닫기/탭 종료 시 sendBeacon으로 WINDOW_CLOSE 로그를 전송한다.
  // adminId는 위변조 가능한 클라이언트 값 대신 서버의 httpOnly 쿠키 세션으로 매핑하므로 생략한다.
  useEffect(() => {
    if (!isAuthorized) return;

    const handleBeforeUnload = () => {
      const payload = JSON.stringify({
        actionType: 'WINDOW_CLOSE',
        path: window.location.pathname,
      });

      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/admin/log', blob);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isAuthorized]);

  if (!isAuthorized) {
    return (
      <div className="h-screen w-screen bg-slate-50 flex items-center justify-center font-bold text-slate-500">
        인증 확인 중...
      </div>
    );
  }

  const handleLogout = async () => {
    await fetch('/api/admin/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathname }),
    });
    router.replace('/');
  };

  return (
    <div className="flex h-screen w-screen bg-slate-100 overflow-hidden relative">
      {/* 모바일에서 사이드바가 열렸을 때 배경 딤 처리 */}
      {isSidebarOpen && (
        <div
          onClick={toggleSidebar}
          className="fixed inset-0 bg-slate-900/40 z-30 md:hidden"
          aria-hidden="true"
        />
      )}

      {/* 좌측 사이드바 (너비만 w-52로 축소) */}
      <aside
        className={`fixed inset-y-0 left-0 md:static w-52 h-full bg-slate-900 text-white flex flex-col flex-shrink-0 shadow-xl z-40 transition-all duration-200 overflow-hidden ${
          isSidebarOpen ? 'translate-x-0 md:ml-0' : '-translate-x-full md:ml-[-13rem]'
        }`}
      >
        <div className="p-6 border-b border-slate-800">
          <h1 className="text-lg font-extrabold tracking-tight text-indigo-400 whitespace-nowrap">
            클럽 관리 시스템
          </h1>
          <p className="text-xs text-slate-400 mt-1 whitespace-nowrap">배드민턴 모임 운영 솔루션</p>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {MENU_ITEMS.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => {
                  if (window.innerWidth < 768) {
                    setIsSidebarOpen(false);
                  }
                }}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all whitespace-nowrap ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {item.name}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 rounded-lg text-sm font-bold transition-colors cursor-pointer"
          >
            로그아웃
          </button>
        </div>
      </aside>

      {/* 작고 슬림한 경계선 중앙 토글 버튼 */}
      <button
        type="button"
        onClick={toggleSidebar}
        aria-expanded={isSidebarOpen}
        aria-label={isSidebarOpen ? '메뉴 닫기' : '메뉴 열기'}
        title={isSidebarOpen ? '메뉴 닫기 (Esc)' : '메뉴 열기'}
        className={`fixed top-1/2 -translate-y-1/2 w-4 h-10 md:w-3.5 md:h-9 rounded-r-md bg-slate-800/90 hover:bg-indigo-600 text-slate-200 hover:text-white border border-l-0 border-slate-600/80 shadow flex items-center justify-center text-[9px] leading-none font-bold transition-all duration-200 cursor-pointer z-[60] ${
          isSidebarOpen ? 'left-52' : 'left-0'
        }`}
      >
        {isSidebarOpen ? '‹' : '›'}
      </button>

      {/* 우측 본문 영역 */}
      <main className="flex-1 flex flex-col h-full min-w-0 overflow-y-auto bg-slate-50 relative">
        {children}
      </main>
    </div>
  );
}