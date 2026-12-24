'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../../lib/supabase';
import CustomPopup, { PopupState } from '../../components/CustomPopup';

// 출석 데이터 구조 인터페이스
interface AttendanceRecord {
  id: string;
  gathering_id: string;
  attended_date: string;
  member_id?: string;
  members?: {
    id: string;
    name: string;
  };
}

// 회원 데이터 구조 인터페이스
interface Member {
  id: string;
  name: string;
  age: string;
  gender: string;
  grade: string;
  role: string;
  created_at: string;
  att_reason?: string;
}

// 메인 테이블용 출석 통계 인터페이스 (달력 상세 날짜는 팝업에서 별도 조회)
interface ProcessedMember extends Member {
  monthlyCount: number;
  lastAttendedDate: string;
}

type SortField = 'name' | 'age' | 'gender' | 'grade' | 'created_at' | 'att_reason' | 'monthlyCount';
type SortOrder = 'asc' | 'desc' | null;

// 타임존 오차 없이 YYYY-MM의 시작일·말일 문자열을 계산하는 헬퍼
function getMonthRange(ym: string) {
  const [yStr, mStr] = ym.split('-');
  const year = Number(yStr);
  const month = Number(mStr); // 1 ~ 12
  const lastDay = new Date(year, month, 0).getDate();
  return {
    year,
    month,
    startDate: `${yStr}-${mStr}-01`,
    endDate: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
    lastDay,
  };
}

// YYYY-MM 문자열을 offset개월만큼 이동
function shiftMonth(ym: string, offset: number): string {
  const [yStr, mStr] = ym.split('-');
  const date = new Date(Number(yStr), Number(mStr) - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export default function MonthlyMemberAttendancePage() {
  // 원본 데이터 상태
  const [members, setMembers] = useState<Member[]>([]);
  const [allAttendances, setAllAttendances] = useState<AttendanceRecord[]>([]);

  // 입력 중인 조회 조건 상태
  const [inputMonth, setInputMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [inputName, setInputName] = useState<string>('');
  const [inputWarning, setInputWarning] = useState<boolean>(false);
  const [inputWarningCount, setInputWarningCount] = useState<number | string>(2);

  // 실제로 적용된 조회 조건 상태
  const [selectedMonth, setSelectedMonth] = useState<string>(inputMonth);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showWarningOnly, setShowWarningOnly] = useState<boolean>(false);
  const [warningCountThreshold, setWarningCountThreshold] = useState<number>(2);

  // 정렬 상태
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>(null);

  // 페이징 처리 상태
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(20);

  // 상세 달력 팝업 상태 (팝업 전용 월 및 DB 조회 결과 관리)
  const [selectedMemberModal, setSelectedMemberModal] = useState<ProcessedMember | null>(null);
  const [modalMonth, setModalMonth] = useState<string>('');
  const [modalAttendedDates, setModalAttendedDates] = useState<string[]>([]);
  const [isModalLoading, setIsModalLoading] = useState<boolean>(false);

  // 공통 팝업 상태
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

  // 메인 테이블 데이터 조회
  const fetchData = useCallback(async () => {
    if (!selectedMonth) return;

    const { startDate, endDate } = getMonthRange(selectedMonth);

    const [{ data: attData, error: attError }, { data: memData, error: memError }] =
      await Promise.all([
        supabase
          .from('attendances')
          .select('id, gathering_id, attended_date, members(id, name)')
          .gte('attended_date', startDate)
          .lte('attended_date', endDate)
          .limit(5000),
        supabase
          .from('members')
          .select('id, name, age, gender, grade, role, created_at, att_reason')
          .eq('del_type', 'N')
          .order('name'),
      ]);

    if (attError) console.error('출석 데이터 조회 에러:', attError);
    if (memError) console.error('회원 데이터 조회 에러:', memError);

    if (memData) setMembers(memData as Member[]);
    if (attData) setAllAttendances(attData as unknown as AttendanceRecord[]);
  }, [selectedMonth]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 검색 조건 등 변경 시 1페이지로 이동
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedMonth, searchTerm, showWarningOnly, warningCountThreshold, itemsPerPage]);

  // 팝업 전용: 특정 회원의 특정 월 출석 일자 직접 조회
  const fetchMemberMonthDates = useCallback(async (memberId: string, ym: string) => {
    if (!memberId || !ym) return;

    setIsModalLoading(true);
    setModalAttendedDates([]);

    const { startDate, endDate } = getMonthRange(ym);

    const { data, error } = await supabase
      .from('attendances')
      .select('attended_date')
      .eq('member_id', memberId)
      .gte('attended_date', startDate)
      .lte('attended_date', endDate)
      .order('attended_date', { ascending: true });

    if (error) {
      console.error('회원별 달력 출석 조회 에러:', error);
      setModalAttendedDates([]);
    } else if (data) {
      const uniqueDates = Array.from(
        new Set(data.map((row) => String(row.attended_date).substring(0, 10)))
      ).sort((a, b) => a.localeCompare(b));
      setModalAttendedDates(uniqueDates);
    }

    setIsModalLoading(false);
  }, []);

  // 팝업이 열리거나 팝업 내 월(modalMonth)이 바뀔 때마다 해당 월 데이터 조회
  useEffect(() => {
    if (!selectedMemberModal || !modalMonth) return;
    fetchMemberMonthDates(selectedMemberModal.id, modalMonth);
  }, [selectedMemberModal, modalMonth, fetchMemberMonthDates]);

  const handleOpenMemberModal = (member: ProcessedMember) => {
    setModalMonth(selectedMonth);
    setModalAttendedDates([]);
    setSelectedMemberModal(member);
  };

  const handleCloseMemberModal = () => {
    setSelectedMemberModal(null);
    setModalAttendedDates([]);
    setIsModalLoading(false);
  };

  const handleSearch = () => {
    if (!inputMonth) {
      return showPopup('alert', '입력 오류', '조회할 월을 선택해주세요.');
    }

    setSelectedMonth(inputMonth);
    setSearchTerm(inputName);
    setShowWarningOnly(inputWarning);
    setWarningCountThreshold(inputWarningCount === '' ? 0 : Number(inputWarningCount));
    setCurrentPage(1);
  };

  const hasActiveFilter = searchTerm !== '' || showWarningOnly;

  const formatDOB = (dobStr: string) => {
    if (!dobStr) return '-';
    const clean = dobStr.replace(/[^0-9]/g, '');
    if (clean.length === 8) return `${clean.substring(2, 4)}.${clean.substring(4, 6)}.${clean.substring(6, 8)}`;
    return dobStr;
  };

  const formatJoinDate = (dateStr: string) => {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    return `${String(date.getFullYear()).substring(2, 4)}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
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

  // 메인에서는 횟수와 마지막 참여일만 집계
  const processedMembers = useMemo<ProcessedMember[]>(() => {
    return members.map((member) => {
      const monthAttendances = allAttendances.filter(
        (a) => a.members && a.members.id === member.id
      );

      const uniqueDates = Array.from(
        new Set(monthAttendances.map((a) => String(a.attended_date).substring(0, 10)))
      ).sort((a, b) => a.localeCompare(b));

      return {
        ...member,
        monthlyCount: uniqueDates.length,
        lastAttendedDate: uniqueDates.length > 0 ? uniqueDates[uniqueDates.length - 1] : '',
      };
    });
  }, [members, allAttendances]);

  // 다중 조건 필터링 및 정렬
  const filteredMembers = useMemo(() => {
    let result = processedMembers;

    if (searchTerm) {
      result = result.filter((m) => m.name.toLowerCase().includes(searchTerm.toLowerCase()));
    }

    if (showWarningOnly) {
      result = result.filter((m) => m.monthlyCount <= warningCountThreshold);
    }

    return [...result].sort((a, b) => {
      if (sortField && sortOrder) {
        let valA: string | number = '';
        let valB: string | number = '';

        if (sortField === 'name') {
          valA = a.name;
          valB = b.name;
        } else if (sortField === 'age') {
          valA = a.age;
          valB = b.age;
        } else if (sortField === 'gender') {
          valA = a.gender;
          valB = b.gender;
        } else if (sortField === 'grade') {
          valA = a.grade;
          valB = b.grade;
        } else if (sortField === 'att_reason') {
          valA = a.att_reason || '';
          valB = b.att_reason || '';
        } else if (sortField === 'created_at') {
          valA = new Date(a.created_at).getTime();
          valB = new Date(b.created_at).getTime();
        } else if (sortField === 'monthlyCount') {
          valA = a.monthlyCount;
          valB = b.monthlyCount;
        }

        if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
        if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
        return 0;
      }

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
  }, [processedMembers, searchTerm, showWarningOnly, warningCountThreshold, sortField, sortOrder]);

  const totalPages = Math.ceil(filteredMembers.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const currentMembers = filteredMembers.slice(startIndex, startIndex + itemsPerPage);

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  return (
    <div className="p-6 w-full flex-1 overflow-y-auto space-y-6 bg-slate-50 min-h-screen">
      {/* 타이틀 및 상단 공통 버튼 영역 */}
      <div className="mb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 tracking-tight">월별 회원 출석 현황</h1>
          <p className="text-sm text-slate-500 mt-1">월별 참석 횟수를 확인하고, 활동이 저조한 회원을 관리하세요.</p>
        </div>

        <div className="flex gap-2 w-full md:w-auto mt-2 md:mt-0">
          <button
            onClick={handleSearch}
            className="flex-1 md:flex-none px-4 py-2 bg-slate-700 text-white text-sm font-bold rounded-lg hover:bg-slate-800 shadow-sm transition-colors whitespace-nowrap"
          >
            조회
          </button>
        </div>
      </div>

      {/* 다중 검색 조건 영역 */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 mb-6">
        <h2 className="text-sm font-bold text-slate-700 mb-4">상세 검색</h2>

        <div className="flex flex-col sm:flex-row gap-4 w-full items-end">
          <div className="flex flex-col w-full sm:w-auto">
            <span className="text-xs font-bold text-slate-500 mb-1 ml-1">조회 월</span>
            <input
              type="month"
              value={inputMonth}
              onChange={(e) => setInputMonth(e.target.value)}
              className="w-full sm:w-48 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm transition-all text-slate-700 font-bold"
            />
          </div>

          <div className="flex flex-col w-full sm:w-auto">
            <span className="text-xs font-bold text-slate-500 mb-1 ml-1">이름</span>
            <input
              type="text"
              placeholder="이름 입력..."
              value={inputName}
              onChange={(e) => setInputName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearch();
              }}
              className="w-full sm:w-48 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm transition-all"
            />
          </div>

          <div className="flex flex-col w-full sm:w-auto pb-0.5 sm:ml-auto">
            <label className="flex items-center gap-2 cursor-pointer bg-red-50 text-red-700 pl-3 pr-4 py-2 rounded-lg border border-red-100 hover:bg-red-100 transition-colors w-full sm:w-auto justify-center font-bold text-sm h-[38px]">
              <input
                type="checkbox"
                checked={inputWarning}
                onChange={(e) => setInputWarning(e.target.checked)}
                className="w-4 h-4 text-red-600 rounded border-red-300 focus:ring-red-500 cursor-pointer"
              />
              <input
                type="number"
                min="0"
                value={inputWarningCount}
                onChange={(e) => setInputWarningCount(e.target.value === '' ? '' : Number(e.target.value))}
                onClick={(e) => e.stopPropagation()}
                className="w-12 h-6 px-1 text-center bg-white border border-red-200 rounded text-red-700 focus:outline-none focus:ring-2 focus:ring-red-400 font-bold shadow-sm"
              />
              <span className="whitespace-nowrap">회 이하 참석자 보기</span>
            </label>
          </div>
        </div>
      </div>

      {/* 테이블 컨트롤 영역 */}
      <div className="flex flex-col md:flex-row justify-between items-center mb-4 gap-4">
        <div className="flex items-center gap-4">
          <div className="text-slate-700 font-bold text-lg">
            총 회원 수 : <span className="text-indigo-600">{members.length}</span> 명
            {hasActiveFilter && (
              <span className="text-sm text-slate-400 ml-2">(조회 결과: {filteredMembers.length}명)</span>
            )}
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-center gap-2 w-full md:w-auto">
          <select
            value={itemsPerPage}
            onChange={(e) => {
              setItemsPerPage(Number(e.target.value));
              setCurrentPage(1);
            }}
            className="w-full md:w-auto px-3 py-2 bg-white border border-slate-200 rounded-lg font-bold text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer text-sm"
          >
            <option value={10}>10명씩 보기</option>
            <option value={20}>20명씩 보기</option>
            <option value={50}>50명씩 보기</option>
            <option value={100}>100명씩 보기</option>
          </select>
        </div>
      </div>

      {/* 회원 명단 데이터 테이블 */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[950px] table-fixed text-center whitespace-nowrap">
            <colgroup>
              {['w-16', 'w-48', 'w-32', 'w-24', 'w-24', 'w-32', 'w-auto', 'w-32'].map((width, idx) => (
                <col key={idx} className={width} />
              ))}
            </colgroup>
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-sm select-none">
              <tr>
                <th className="px-6 py-4 font-bold w-16">No</th>
                <th
                  onClick={() => handleSort('name')}
                  className="px-6 py-4 font-bold text-center cursor-pointer hover:text-indigo-600 transition-colors"
                >
                  이름 {sortField === 'name' && (sortOrder === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleSort('age')}
                  className="px-6 py-4 font-bold cursor-pointer hover:text-indigo-600 transition-colors"
                >
                  생년월일 {sortField === 'age' && (sortOrder === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleSort('gender')}
                  className="px-6 py-4 font-bold cursor-pointer hover:text-indigo-600 transition-colors"
                >
                  성별 {sortField === 'gender' && (sortOrder === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleSort('grade')}
                  className="px-6 py-4 font-bold cursor-pointer hover:text-indigo-600 transition-colors"
                >
                  조(급수) {sortField === 'grade' && (sortOrder === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleSort('created_at')}
                  className="px-6 py-4 font-bold cursor-pointer hover:text-indigo-600 transition-colors"
                >
                  가입일자 {sortField === 'created_at' && (sortOrder === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleSort('att_reason')}
                  className="px-6 py-4 font-bold cursor-pointer hover:text-indigo-600 transition-colors"
                >
                  비고 {sortField === 'att_reason' && (sortOrder === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleSort('monthlyCount')}
                  className="px-6 py-4 font-bold cursor-pointer hover:text-indigo-600 transition-colors"
                >
                  월 참석 횟수 {sortField === 'monthlyCount' && (sortOrder === 'asc' ? '▲' : '▼')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentMembers.map((member, idx) => (
                <tr key={member.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-6 py-4 font-bold text-slate-400">{startIndex + idx + 1}</td>
                  <td className="px-6 py-4 font-bold text-slate-800 text-center">
                    <div className="flex items-center gap-1.5 truncate text-center justify-center">
                      <span className="truncate">{member.name}</span>
                      {member.role === '모임장' && (
                        <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-purple-700 border border-purple-200">
                          모임장
                        </span>
                      )}
                      {member.role === '운영진' && (
                        <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700 border border-blue-200">
                          운영진
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-slate-600 text-sm font-medium">{formatDOB(member.age)}</td>
                  <td className="px-6 py-4 text-slate-600">
                    <span
                      className={`text-xs font-bold px-2 py-1 rounded ${
                        member.gender === '남'
                          ? 'text-blue-700 bg-blue-100'
                          : 'text-yellow-800 bg-yellow-100'
                      }`}
                    >
                      {member.gender}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-slate-700 font-bold">{member.grade}조</td>
                  <td className="px-6 py-4 text-slate-600 text-sm font-medium">
                    {formatJoinDate(member.created_at)}
                  </td>
                  <td className="px-6 py-4 text-left text-slate-600 text-sm font-medium truncate" title={member.att_reason || ''}>
                    {member.att_reason || '-'}
                  </td>
                  <td className="px-6 py-4 font-bold text-slate-700">
                    <button
                      type="button"
                      onClick={() => handleOpenMemberModal(member)}
                      title="상세 참석 날짜 보기"
                      className={`inline-flex items-center justify-center w-8 h-8 rounded-full hover:opacity-80 transition-opacity ring-1 ring-inset cursor-pointer ${
                        member.monthlyCount <= warningCountThreshold
                          ? 'bg-red-50 text-red-600 ring-red-200 hover:bg-red-100'
                          : 'bg-indigo-50 text-indigo-700 ring-indigo-200 hover:bg-indigo-100'
                      }`}
                    >
                      {member.monthlyCount}
                    </button>
                  </td>
                </tr>
              ))}

              {currentMembers.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-6 py-16 text-center text-slate-400 font-medium">
                    조건에 맞는 회원이 없습니다.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 페이지네이션 */}
      {totalPages > 1 &&
        (() => {
          const pageBlock = 10;
          const currentBlock = Math.ceil(currentPage / pageBlock);
          const startPage = (currentBlock - 1) * pageBlock + 1;
          const endPage = Math.min(startPage + pageBlock - 1, totalPages);

          return (
            <div className="flex justify-center items-center gap-2 mt-6">
              <button
                onClick={() => handlePageChange(1)}
                disabled={currentPage === 1}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
                title="처음으로"
              >
                &lt;&lt;
              </button>
              <button
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage === 1}
                className="px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
              >
                이전
              </button>

              <div className="flex gap-1">
                {Array.from({ length: endPage - startPage + 1 }, (_, i) => startPage + i).map((page) => (
                  <button
                    key={page}
                    onClick={() => handlePageChange(page)}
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
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage === totalPages}
                className="px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
              >
                다음
              </button>
              <button
                onClick={() => handlePageChange(totalPages)}
                disabled={currentPage === totalPages}
                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
                title="마지막으로"
              >
                &gt;&gt;
              </button>
            </div>
          );
        })()}

      {/* 상세 출석 날짜 달력 팝업 모달 (클릭 시 조회 + 이전/다음 월 이동) */}
      {selectedMemberModal &&
        modalMonth &&
        (() => {
          const { year, month, lastDay } = getMonthRange(modalMonth);
          const firstDayOfWeek = new Date(year, month - 1, 1).getDay();
          const attendedSet = new Set(modalAttendedDates);

          const calendarCells: (number | null)[] = [
            ...Array.from({ length: firstDayOfWeek }, () => null),
            ...Array.from({ length: lastDay }, (_, idx) => idx + 1),
          ];
          while (calendarCells.length % 7 !== 0) {
            calendarCells.push(null);
          }

          const formatFullDate = (day: number) =>
            `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm transition-opacity"
              onClick={handleCloseMemberModal}
            >
              <div
                className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-scale-up"
                onClick={(e) => e.stopPropagation()}
              >
                {/* 헤더 */}
                <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                  <h3 className="text-lg font-extrabold text-slate-800">
                    <span className="text-indigo-600">{selectedMemberModal.name}</span> 회원 참석 달력
                  </h3>
                  <button
                    type="button"
                    onClick={handleCloseMemberModal}
                    className="text-slate-400 hover:text-slate-600 transition-colors w-8 h-8 rounded-full flex items-center justify-center bg-white border border-slate-200 cursor-pointer"
                    title="닫기"
                  >
                    ✕
                  </button>
                </div>

                {/* 본문 */}
                <div className="p-6">
                  {/* 월 이동 컨트롤 */}
                  <div className="text-sm font-bold text-slate-600 mb-4 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setModalMonth((prev) => shiftMonth(prev, -1))}
                        disabled={isModalLoading}
                        className="w-7 h-7 rounded-md bg-white border border-slate-200 hover:bg-slate-100 flex items-center justify-center font-bold text-slate-600 disabled:opacity-40 cursor-pointer"
                        title="이전 달"
                      >
                        ‹
                      </button>
                      <span className="min-w-[92px] text-center text-slate-800 font-extrabold">
                        {year}년 {month}월
                      </span>
                      <button
                        type="button"
                        onClick={() => setModalMonth((prev) => shiftMonth(prev, 1))}
                        disabled={isModalLoading}
                        className="w-7 h-7 rounded-md bg-white border border-slate-200 hover:bg-slate-100 flex items-center justify-center font-bold text-slate-600 disabled:opacity-40 cursor-pointer"
                        title="다음 달"
                      >
                        ›
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600">
                        <span className="w-3 h-3 rounded-full bg-indigo-600 inline-block"></span>
                        참석일
                      </span>
                      <span className="bg-slate-100 text-slate-600 px-2.5 py-1 rounded-md text-xs">
                        총 {isModalLoading ? '-' : `${modalAttendedDates.length}회`}
                      </span>
                    </div>
                  </div>

                  {/* 요일 헤더 */}
                  <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold mb-2">
                    <div className="py-1 text-red-500">일</div>
                    <div className="py-1 text-slate-500">월</div>
                    <div className="py-1 text-slate-500">화</div>
                    <div className="py-1 text-slate-500">수</div>
                    <div className="py-1 text-slate-500">목</div>
                    <div className="py-1 text-slate-500">금</div>
                    <div className="py-1 text-blue-500">토</div>
                  </div>

                  {/* 달력 날짜 그리드 */}
                  {isModalLoading ? (
                    <div className="h-52 flex flex-col items-center justify-center text-slate-400 text-sm font-medium">
                      <div className="w-7 h-7 border-3 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mb-2"></div>
                      출석 기록을 불러오는 중...
                    </div>
                  ) : (
                    <div className="grid grid-cols-7 gap-y-2 gap-x-1 text-center">
                      {calendarCells.map((day, idx) => {
                        if (day === null) {
                          return <div key={`empty-${idx}`} className="h-9" />;
                        }

                        const fullDate = formatFullDate(day);
                        const isAttended = attendedSet.has(fullDate);
                        const dayOfWeek = idx % 7;

                        return (
                          <div key={fullDate} className="h-9 flex items-center justify-center">
                            <span
                              title={isAttended ? `${fullDate} 참석` : fullDate}
                              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                                isAttended
                                  ? 'bg-indigo-600 text-white ring-2 ring-indigo-200 shadow-sm'
                                  : dayOfWeek === 0
                                  ? 'text-red-400'
                                  : dayOfWeek === 6
                                  ? 'text-blue-400'
                                  : 'text-slate-600'
                              }`}
                            >
                              {day}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 하단 참석 일자 요약 */}
                  <div className="mt-5 pt-4 border-t border-slate-100 text-xs text-slate-500">
                    <span className="font-bold text-slate-700 mr-1.5">참석 일자:</span>
                    {isModalLoading
                      ? '조회 중...'
                      : modalAttendedDates.length > 0
                      ? modalAttendedDates.map((d) => `${Number(d.split('-')[2])}일`).join(', ')
                      : '해당 월 참석 기록이 없습니다.'}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {/* 경고창 팝업 */}
      <CustomPopup popup={popup} onClose={closePopup} />
    </div>
  );
}