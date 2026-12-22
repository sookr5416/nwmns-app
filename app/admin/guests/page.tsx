'use client';

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import CustomPopup, { PopupState } from '../../components/CustomPopup';

interface GatheringMeta {
  id: string;
  gathering_date: string;
  location: string;
}

interface GuestAttendanceRow {
  id: string;
  name: string;
  age: string | null;
  gender: string | null;
  grade: string | null;
  gathering_id: string | null;
  attended_date: string;
  created_at: string;
  location?: string | null;
}

interface GuestSummary {
  key: string;
  name: string;
  gender: string;
  latestGrade: string;
  age: string;
  visitCount: number;
  lastVisitedDate: string;
  locations: string[];
  rows: GuestAttendanceRow[];
}

type SortField = 'name' | 'gender' | 'grade' | 'visitCount' | 'lastVisitedDate';
type SortOrder = 'asc' | 'desc' | null;

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function formatDateWithWeekday(dateStr?: string): string {
  if (!dateStr) return '-';
  const clean = dateStr.slice(0, 10);
  const parsed = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return clean;
  return `${clean} (${WEEKDAYS[parsed.getDay()]})`;
}

export default function GuestManagementPage() {
  const [rows, setRows] = useState<GuestAttendanceRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // 검색 입력 상태
  const [inputName, setInputName] = useState('');
  const [inputGender, setInputGender] = useState('all');
  const [inputGrade, setInputGrade] = useState('all');
  const [inputMonth, setInputMonth] = useState('');

  // 적용된 검색 상태
  const [searchName, setSearchName] = useState('');
  const [searchGender, setSearchGender] = useState('all');
  const [searchGrade, setSearchGrade] = useState('all');
  const [searchMonth, setSearchMonth] = useState('');

  // 정렬 및 페이징
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(20);

  // 방문 횟수 클릭 시 열리는 상세 정보 팝업 상태
  const [selectedGuest, setSelectedGuest] = useState<GuestSummary | null>(null);

  const [popup, setPopup] = useState<PopupState>({
    isOpen: false,
    type: 'alert',
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const showPopup = (
    type: 'alert' | 'confirm',
    title: string,
    message: string,
    onConfirm: () => void = closePopup
  ) => {
    setPopup({ isOpen: true, type, title, message, onConfirm });
  };
  const closePopup = () => setPopup((prev) => ({ ...prev, isOpen: false }));

  useEffect(() => {
    fetchGuestAttendances();
  }, []);

  useEffect(() => {
    if (!selectedGuest) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedGuest(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedGuest]);

  // gathering_id가 text 컬럼(FK 없음)이므로 조인 대신 gatherings를 별도 조회해 Map으로 매핑
  const fetchGuestAttendances = async () => {
    setIsLoading(true);

    const [{ data: guestData, error: guestError }, { data: gatheringData, error: gatheringError }] =
      await Promise.all([
        supabase
          .from('guest_attendances')
          .select('id, name, age, gender, grade, gathering_id, attended_date, created_at')
          .order('attended_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(3000),
        supabase.from('gatherings').select('id, gathering_date, location'),
      ]);

    if (guestError) {
      console.error('게스트 출석 조회 에러:', guestError);
      showPopup('alert', '조회 실패', '게스트 기록을 불러오는 중 오류가 발생했습니다.');
      setIsLoading(false);
      return;
    }

    if (gatheringError) {
      console.error('정모 메타 조회 에러:', gatheringError);
    }

    const gatheringMap = new Map<string, GatheringMeta>();
    for (const g of (gatheringData as GatheringMeta[] | null) ?? []) {
      gatheringMap.set(String(g.id), g);
    }

    const merged: GuestAttendanceRow[] = ((guestData as GuestAttendanceRow[] | null) ?? []).map(
      (row) => ({
        ...row,
        location: row.gathering_id
          ? gatheringMap.get(String(row.gathering_id))?.location ?? null
          : null,
      })
    );

    setRows(merged);
    setIsLoading(false);
  };

  const handleSearch = () => {
    setSearchName(inputName.trim());
    setSearchGender(inputGender);
    setSearchGrade(inputGrade);
    setSearchMonth(inputMonth);
    setCurrentPage(1);
  };

  const handleReset = () => {
    setInputName('');
    setInputGender('all');
    setInputGrade('all');
    setInputMonth('');
    setSearchName('');
    setSearchGender('all');
    setSearchGrade('all');
    setSearchMonth('');
    setCurrentPage(1);
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      if (sortOrder === 'asc') setSortOrder('desc');
      else if (sortOrder === 'desc') {
        setSortField(null);
        setSortOrder(null);
      }
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // 동일 게스트(이름 + 성별) 기준 방문 집계
  const guestSummaries = useMemo<GuestSummary[]>(() => {
    const filteredRows = searchMonth
      ? rows.filter((r) => (r.attended_date || '').startsWith(searchMonth))
      : rows;

    const map = new Map<string, GuestAttendanceRow[]>();
    for (const row of filteredRows) {
      const key = `${row.name.trim()}_${row.gender || ''}`;
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }

    const result: GuestSummary[] = [];
    map.forEach((list, key) => {
      const sorted = [...list].sort(
        (a, b) => new Date(b.attended_date).getTime() - new Date(a.attended_date).getTime()
      );
      const latest = sorted[0];
      const locations = Array.from(
        new Set(
          sorted
            .map((r) => r.location)
            .filter((loc): loc is string => Boolean(loc))
        )
      );

      result.push({
        key,
        name: latest.name,
        gender: latest.gender || '-',
        latestGrade: latest.grade || 'F',
        age: latest.age || '',
        visitCount: sorted.length,
        lastVisitedDate: (latest.attended_date || '').slice(0, 10),
        locations,
        rows: sorted,
      });
    });

    return result;
  }, [rows, searchMonth]);

  const filteredGuests = useMemo(() => {
    let list = guestSummaries.filter((g) => {
      if (searchName && !g.name.toLowerCase().includes(searchName.toLowerCase())) return false;
      if (searchGender !== 'all' && g.gender !== searchGender) return false;
      if (searchGrade !== 'all' && g.latestGrade !== searchGrade) return false;
      return true;
    });

    if (sortField && sortOrder) {
      const dir = sortOrder === 'asc' ? 1 : -1;
      list = [...list].sort((a, b) => {
        if (sortField === 'visitCount') {
          return (a.visitCount - b.visitCount) * dir;
        }

        const valA =
          sortField === 'name'
            ? a.name
            : sortField === 'gender'
            ? a.gender
            : sortField === 'grade'
            ? a.latestGrade
            : a.lastVisitedDate;

        const valB =
          sortField === 'name'
            ? b.name
            : sortField === 'gender'
            ? b.gender
            : sortField === 'grade'
            ? b.latestGrade
            : b.lastVisitedDate;

        return valA.localeCompare(valB, 'ko') * dir;
      });
    } else {
      list = [...list].sort((a, b) => {
        if (b.visitCount !== a.visitCount) return b.visitCount - a.visitCount;
        return b.lastVisitedDate.localeCompare(a.lastVisitedDate);
      });
    }

    return list;
  }, [guestSummaries, searchName, searchGender, searchGrade, sortField, sortOrder]);

  const hasActiveFilter =
    searchName !== '' || searchGender !== 'all' || searchGrade !== 'all' || searchMonth !== '';
  const totalPages = Math.ceil(filteredGuests.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const currentGuests = filteredGuests.slice(startIndex, startIndex + itemsPerPage);

  const selectedGrades = useMemo(() => {
    if (!selectedGuest) return [];
    return Array.from(
      new Set(selectedGuest.rows.map((r) => `${r.grade || 'F'}조`))
    );
  }, [selectedGuest]);

  return (
    <div className="p-6 w-full flex-1 overflow-y-auto space-y-6 bg-slate-50 min-h-screen">
      <div className="mb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 tracking-tight">게스트 관리</h1>
          <p className="text-sm text-slate-500 mt-1">
            현장 등록 및 정모 마감으로 누적된 게스트 방문 이력을 조회합니다. 방문 횟수를 누르면 상세 이력을 볼 수 있습니다.
          </p>
        </div>
        <div className="flex gap-2 w-full md:w-auto">
          <button
            onClick={handleReset}
            className="flex-1 md:flex-none px-4 py-2 bg-white border border-slate-200 text-slate-600 text-sm font-bold rounded-lg hover:bg-slate-50 shadow-sm transition-colors whitespace-nowrap"
          >
            초기화
          </button>
          <button
            onClick={handleSearch}
            className="flex-1 md:flex-none px-5 py-2 bg-indigo-600 text-white text-sm font-bold rounded-lg hover:bg-indigo-700 shadow-sm transition-colors whitespace-nowrap"
          >
            조회
          </button>
        </div>
      </div>

      {/* 다중 검색 */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 mb-6">
        <h2 className="text-sm font-bold text-slate-700 mb-4">상세 검색</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div className="flex flex-col">
            <span className="text-xs font-bold text-slate-500 mb-1 ml-1">이름</span>
            <input
              type="text"
              placeholder="게스트 이름 입력"
              value={inputName}
              onChange={(e) => setInputName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearch();
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-bold text-slate-500 mb-1 ml-1">방문 월</span>
            <input
              type="month"
              value={inputMonth}
              onChange={(e) => setInputMonth(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-bold text-slate-500 mb-1 ml-1">성별</span>
            <select
              value={inputGender}
              onChange={(e) => setInputGender(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">전체</option>
              <option value="남">남</option>
              <option value="여">여</option>
            </select>
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-bold text-slate-500 mb-1 ml-1">최근 급수</span>
            <select
              value={inputGrade}
              onChange={(e) => setInputGrade(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">전체</option>
              {['A', 'B', 'C', 'D', 'E', 'F'].map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}조
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 카운트 및 페이지 크기 */}
      <div className="flex flex-col md:flex-row justify-between items-center mb-4 gap-4">
        <div className="text-slate-700 font-bold text-lg">
          총 게스트 인원 : <span className="text-indigo-600">{guestSummaries.length}</span> 명
          {hasActiveFilter && (
            <span className="text-sm text-slate-400 ml-2">(조회 결과: {filteredGuests.length}명)</span>
          )}
        </div>
        <select
          value={itemsPerPage}
          onChange={(e) => {
            setItemsPerPage(Number(e.target.value));
            setCurrentPage(1);
          }}
          className="w-full md:w-auto px-3 py-2 bg-white border border-slate-200 rounded-lg font-bold text-slate-700 shadow-sm text-sm"
        >
          <option value={10}>10명씩 보기</option>
          <option value={20}>20명씩 보기</option>
          <option value={50}>50명씩 보기</option>
        </select>
      </div>

      {/* 테이블 */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden overflow-x-auto">
        <table className="w-full min-w-[820px] table-fixed text-center whitespace-nowrap">
          <colgroup>
            {['w-16', 'w-44', 'w-24', 'w-24', 'w-32', 'w-36', 'w-auto'].map((w, i) => (
              <col key={i} className={w} />
            ))}
          </colgroup>
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-sm select-none">
            <tr>
              <th className="px-3 py-4 font-bold">No</th>
              <th
                onClick={() => handleSort('name')}
                className="px-4 py-4 font-bold cursor-pointer hover:text-indigo-600"
              >
                이름 {sortField === 'name' && (sortOrder === 'asc' ? '▲' : '▼')}
              </th>
              <th
                onClick={() => handleSort('gender')}
                className="px-4 py-4 font-bold cursor-pointer hover:text-indigo-600"
              >
                성별 {sortField === 'gender' && (sortOrder === 'asc' ? '▲' : '▼')}
              </th>
              <th
                onClick={() => handleSort('grade')}
                className="px-4 py-4 font-bold cursor-pointer hover:text-indigo-600"
              >
                급수 {sortField === 'grade' && (sortOrder === 'asc' ? '▲' : '▼')}
              </th>
              <th
                onClick={() => handleSort('visitCount')}
                className="px-4 py-4 font-bold cursor-pointer hover:text-indigo-600"
              >
                방문 횟수 {sortField === 'visitCount' && (sortOrder === 'asc' ? '▲' : '▼')}
              </th>
              <th
                onClick={() => handleSort('lastVisitedDate')}
                className="px-4 py-4 font-bold cursor-pointer hover:text-indigo-600"
              >
                최근 방문일 {sortField === 'lastVisitedDate' && (sortOrder === 'asc' ? '▲' : '▼')}
              </th>
              <th className="px-4 py-4 font-bold text-left">방문 체육관</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr>
                <td colSpan={7} className="px-6 py-16 text-center text-slate-400 font-medium">
                  게스트 데이터를 불러오는 중입니다...
                </td>
              </tr>
            ) : currentGuests.length > 0 ? (
              currentGuests.map((guest, idx) => (
                <tr key={guest.key} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-3 py-4 font-bold text-slate-400 text-xs">
                    {startIndex + idx + 1}
                  </td>
                  <td className="px-4 py-4 font-bold text-slate-800 truncate">{guest.name}</td>
                  <td className="px-4 py-4">
                    <span
                      className={`text-xs font-bold px-2 py-1 rounded ${
                        guest.gender === '남'
                          ? 'text-blue-700 bg-blue-100'
                          : 'text-yellow-800 bg-yellow-100'
                      }`}
                    >
                      {guest.gender}
                    </span>
                  </td>
                  <td className="px-4 py-4 font-bold text-slate-700">{guest.latestGrade}조</td>
                  <td className="px-4 py-4">
                    <button
                      type="button"
                      onClick={() => setSelectedGuest(guest)}
                      title="상세 방문 이력 보기"
                      className="inline-flex items-center justify-center px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 hover:bg-emerald-200 transition-colors cursor-pointer"
                    >
                      {guest.visitCount}회
                    </button>
                  </td>
                  <td className="px-4 py-4 text-sm text-slate-600 font-medium">
                    {guest.lastVisitedDate || '-'}
                  </td>
                  <td
                    className="px-4 py-4 text-left text-sm text-slate-600 truncate"
                    title={guest.locations.join(', ')}
                  >
                    {guest.locations.length > 0 ? guest.locations.join(', ') : '-'}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={7} className="px-6 py-16 text-center text-slate-400 font-medium">
                  {hasActiveFilter
                    ? '검색 조건에 맞는 게스트가 없습니다.'
                    : '등록된 게스트 기록이 없습니다.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* 페이지네이션 (10단위 블록) */}
      {totalPages > 1 && (() => {
        const pageBlock = 10;
        const currentBlock = Math.ceil(currentPage / pageBlock);
        const startPage = (currentBlock - 1) * pageBlock + 1;
        const endPage = Math.min(startPage + pageBlock - 1, totalPages);

        return (
          <div className="flex justify-center items-center gap-2 mt-6">
            <button
              onClick={() => setCurrentPage(1)}
              disabled={currentPage === 1}
              className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
              title="처음으로"
            >
              &lt;&lt;
            </button>
            <button
              onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              className="px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
            >
              이전
            </button>

            <div className="flex gap-1">
              {Array.from({ length: endPage - startPage + 1 }, (_, i) => startPage + i).map((page) => (
                <button
                  key={page}
                  onClick={() => setCurrentPage(page)}
                  className={`w-10 h-10 rounded-lg text-sm font-bold transition-colors ${
                    currentPage === page
                      ? 'bg-indigo-600 text-white shadow-md'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {page}
                </button>
              ))}
            </div>

            <button
              onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages}
              className="px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
            >
              다음
            </button>
            <button
              onClick={() => setCurrentPage(totalPages)}
              disabled={currentPage === totalPages}
              className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
              title="마지막으로"
            >
              &gt;&gt;
            </button>
          </div>
        );
      })()}

      {/* 방문 횟수 클릭 시 노출되는 상세 정보 팝업 */}
      {selectedGuest && (
        <div
          className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center z-40 p-4"
          onClick={() => setSelectedGuest(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[82vh] border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 헤더 */}
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-50/90 to-slate-50 border-b border-slate-200 flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-extrabold text-slate-800">{selectedGuest.name}</h3>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                      selectedGuest.gender === '남'
                        ? 'text-blue-700 bg-blue-100'
                        : 'text-yellow-800 bg-yellow-100'
                    }`}
                  >
                    {selectedGuest.gender}
                  </span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700">
                    최근 {selectedGuest.latestGrade}조
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-medium">
                  방문 날짜별 출석 내역 (최신순)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGuest(null)}
                aria-label="상세 팝업 닫기"
                className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            {/* 요약 카드 3칸 */}
            <div className="grid grid-cols-3 gap-3 px-6 py-4 bg-slate-50/70 border-b border-slate-100">
              <div className="bg-white rounded-xl border border-slate-200/80 px-3.5 py-2.5">
                <div className="text-[11px] font-bold text-slate-400">누적 방문</div>
                <div className="text-base font-extrabold text-emerald-700 mt-0.5">
                  {selectedGuest.visitCount}회
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/80 px-3.5 py-2.5">
                <div className="text-[11px] font-bold text-slate-400">최근 방문일</div>
                <div className="text-sm font-extrabold text-slate-800 mt-1 truncate">
                  {selectedGuest.lastVisitedDate || '-'}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/80 px-3.5 py-2.5">
                <div className="text-[11px] font-bold text-slate-400">기록된 급수</div>
                <div className="text-sm font-extrabold text-slate-800 mt-1 truncate">
                  {selectedGrades.length > 0 ? selectedGrades.join(', ') : '-'}
                </div>
              </div>
            </div>

            {/* 방문 체육관 태그 */}
            {selectedGuest.locations.length > 0 && (
              <div className="px-6 py-3 border-b border-slate-100 flex items-center gap-2 flex-wrap bg-white">
                <span className="text-[11px] font-bold text-slate-400 mr-1">방문 장소</span>
                {selectedGuest.locations.map((loc) => (
                  <span
                    key={loc}
                    className="text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200/80 px-2.5 py-0.5 rounded-full"
                  >
                    {loc}
                  </span>
                ))}
              </div>
            )}

            {/* 일자별 이력 리스트 */}
            <div className="p-5 overflow-y-auto space-y-2.5 bg-slate-50/40">
              {selectedGuest.rows.map((r, idx) => (
                <div
                  key={r.id}
                  className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-500 text-xs font-extrabold flex items-center justify-center shrink-0">
                      {selectedGuest.rows.length - idx}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-800">
                        {formatDateWithWeekday(r.attended_date)}
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {r.location || '장소 미기록'}
                        {r.age && r.age !== '1' ? ` · ${r.age}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                        r.gender === '남'
                          ? 'text-blue-700 bg-blue-50 border border-blue-200/70'
                          : 'text-yellow-800 bg-yellow-50 border border-yellow-200/70'
                      }`}
                    >
                      {r.gender || '-'}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {r.grade || 'F'}조
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <CustomPopup popup={popup} onClose={closePopup} />
    </div>
  );
}