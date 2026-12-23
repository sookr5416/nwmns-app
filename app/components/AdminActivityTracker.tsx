'use client';

import { useEffect } from 'react';

// 관리자 창 닫기(WINDOW_CLOSE)를 백그라운드 sendBeacon으로 기록하는 컴포넌트
// 실제 adminId는 클라이언트 저장소(localStorage/sessionStorage) 대신 서버의 httpOnly 쿠키 세션으로 판별한다.
export default function AdminActivityTracker() {
  useEffect(() => {
    const handleBeforeUnload = () => {
      const payload = JSON.stringify({
        actionType: 'WINDOW_CLOSE',
        path: window.location.pathname,
      });

      // 페이지 이탈 시 fetch보다 전송 보장력이 높은 sendBeacon 사용
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/admin/log', blob);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  return null;
}