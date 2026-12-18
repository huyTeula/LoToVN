import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  CheckCircle2,
  Eye,
  Lock,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { adminService } from '../services';
import { useApp } from '../store/AppContext';
import type {
  AccountStatus,
  AdminDashboardStats,
  AdminMatchRecord,
  PlayerReport,
  RoomSummary,
  User,
} from '../types';
import { cn } from '../utils/cn';
import { formatDateTimeVi, formatDateVi } from '../utils/format';

type AdminTab = 'users' | 'matches' | 'reports' | 'rooms';

export function AdminPage() {
  const { user, showToast, t } = useApp();

  const [tab, setTab] = useState<AdminTab>('users');
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<AccountStatus | 'all'>('all');

  const [matches, setMatches] = useState<AdminMatchRecord[]>([]);
  const [selectedMatch, setSelectedMatch] = useState<AdminMatchRecord | null>(null);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [reports, setReports] = useState<PlayerReport[]>([]);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const pageSize = 5;

  const loadAll = useCallback(async () => {
    if (!user || user.role !== 'Admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [s, u, m, r, rm] = await Promise.all([
        adminService.getDashboardStats(),
        adminService.listUsers({
          search,
          status: statusFilter,
          page,
          pageSize,
        }),
        adminService.listMatches(),
        adminService.listReports(),
        adminService.listActiveRooms(),
      ]);
      setStats(s);
      setUsers(u.items);
      setTotalUsers(u.totalCount);
      setMatches(m);
      setReports(r);
      setRooms(rm);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không tải được dữ liệu quản trị.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [user, search, statusFilter, page, showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!user || user.role !== 'Admin') {
    return (
      <div className="w-full max-w-lg mx-auto px-3.5 py-6 flex-1 min-h-0 flex flex-col justify-center text-center space-y-3 sm:space-y-4">
        <h1 className="font-display text-xl sm:text-2xl font-bold">Khu vực Quản trị</h1>
        <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400">
          Trang này chỉ dành cho tài khoản có quyền Quản trị viên (Admin).
        </p>
        <div>
          <Link
            to="/"
            className="inline-flex items-center min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 rounded-xl bg-red-700 text-white text-xs sm:text-sm font-semibold"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  const handleToggleLock = async (target: User) => {
    try {
      const nextLock = target.status === 'Active';
      await adminService.toggleUserLock(target.id, nextLock);
      showToast(
        nextLock
          ? `Đã khóa tài khoản ${target.displayName}.`
          : `Đã mở khóa tài khoản ${target.displayName}.`,
        'info'
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Thao tác thất bại.', 'error');
    }
  };

  const handleResolveReport = async (
    reportId: string,
    status: 'Resolved' | 'Dismissed',
    lockUser = false
  ) => {
    try {
      await adminService.resolveReport(reportId, status, lockUser);
      showToast('Đã cập nhật trạng thái báo cáo.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi xử lý báo cáo.', 'error');
    }
  };

  const handleCloseRoom = async (code: string) => {
    try {
      await adminService.closeRoom(code);
      showToast(`Đã đóng phòng ${code}.`, 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể đóng phòng.', 'error');
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalUsers / pageSize));
  const maxDailyMatches = Math.max(
    1,
    ...(stats?.dailyMatches.map((d) => d.matches) ?? [1])
  );

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-8 flex-1 min-h-0 flex flex-col gap-2 sm:gap-8 overflow-hidden md:overflow-visible">
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
        <div>
          <h1 className="font-display text-lg sm:text-3xl font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 sm:w-7 sm:h-7 text-red-700 dark:text-amber-400 shrink-0" />
            <span>Bảng điều khiển Quản trị</span>
          </h1>
          <p className="hidden sm:block text-sm text-stone-500 dark:text-stone-400 mt-1">
            Quản lý người chơi, lịch sử ván đấu, báo cáo vi phạm và các phòng đang mở.
          </p>
        </div>
      </div>

      {/* Thống kê tổng quan + biểu đồ SVG 7 ngày */}
      {stats && (
        <div className="shrink-0 grid lg:grid-cols-12 gap-2.5 sm:gap-5 items-stretch">
          <div className="lg:col-span-7 grid grid-cols-4 gap-1.5 sm:gap-3">
            <div className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2 sm:p-4">
              <div className="text-[10px] sm:text-xs text-stone-500 dark:text-stone-400 truncate">Online</div>
              <div className="text-base sm:text-2xl font-extrabold tabular-nums mt-0.5 sm:mt-1 text-emerald-700 dark:text-emerald-400">
                {stats.onlineUsers}
              </div>
            </div>
            <div className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2 sm:p-4">
              <div className="text-[10px] sm:text-xs text-stone-500 dark:text-stone-400 truncate">Phòng mở</div>
              <div className="text-base sm:text-2xl font-extrabold tabular-nums mt-0.5 sm:mt-1">
                {stats.activeRooms}
              </div>
            </div>
            <div className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2 sm:p-4">
              <div className="text-[10px] sm:text-xs text-stone-500 dark:text-stone-400 truncate">Hôm nay</div>
              <div className="text-base sm:text-2xl font-extrabold tabular-nums mt-0.5 sm:mt-1 text-amber-700 dark:text-amber-400">
                {stats.matchesToday}
              </div>
            </div>
            <div className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2 sm:p-4">
              <div className="text-[10px] sm:text-xs text-stone-500 dark:text-stone-400 truncate">Báo cáo</div>
              <div className="text-base sm:text-2xl font-extrabold tabular-nums mt-0.5 sm:mt-1 text-red-700 dark:text-red-400">
                {stats.pendingReports}
              </div>
            </div>
          </div>

          <div className="hidden sm:flex lg:col-span-5 rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-4 flex-col justify-between">
            <div className="text-[11px] sm:text-xs font-semibold text-stone-600 dark:text-stone-400 mb-2.5 sm:mb-3">
              Số ván Lô Tô 7 ngày gần đây
            </div>
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2 items-end h-20 sm:h-24">
              {stats.dailyMatches.map((d) => {
                const heightPct = Math.max(12, Math.round((d.matches / maxDailyMatches) * 100));
                return (
                  <div key={d.date} className="flex flex-col items-center gap-1 h-full justify-end">
                    <span className="text-[10px] sm:text-[11px] font-bold tabular-nums text-stone-600 dark:text-stone-300">
                      {d.matches}
                    </span>
                    <div
                      className="w-full max-w-[24px] sm:max-w-[26px] rounded-t-md bg-red-700 dark:bg-amber-500"
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="text-[9px] sm:text-[10px] text-stone-400 tabular-nums">
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tabs Quản trị */}
      <div className="shrink-0 grid grid-cols-4 sm:flex sm:w-fit w-full gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/80">
        {(
          [
            { id: 'users', label: `Người chơi (${totalUsers})` },
            { id: 'matches', label: `Lịch sử (${matches.length})` },
            { id: 'reports', label: `Báo cáo (${reports.length})` },
            { id: 'rooms', label: `Phòng (${rooms.length})` },
          ] as Array<{ id: AdminTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              'min-h-[32px] sm:min-h-[40px] px-1.5 sm:px-4 rounded-lg text-[10px] sm:text-xs font-semibold transition-colors whitespace-nowrap truncate',
              tab === item.id
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex-1 min-h-0 flex items-center justify-center text-xs sm:text-sm text-stone-500">
          {t.common.loading}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3 sm:p-5 shadow-sm overflow-hidden md:overflow-visible">
          {/* Tab 1: Người chơi */}
          {tab === 'users' && (
            <div className="flex-1 min-h-0 flex flex-col gap-2.5 sm:gap-4">
              <div className="shrink-0 flex flex-col sm:flex-row gap-2 sm:gap-3 justify-between">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Tìm tên hoặc email..."
                    className="w-full h-9 sm:h-10 pl-9 pr-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as AccountStatus | 'all');
                    setPage(1);
                  }}
                  className="h-9 sm:h-10 px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="Active">Đang hoạt động</option>
                  <option value="Locked">Đã khóa</option>
                </select>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto md:overflow-visible">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="sticky top-0 z-10 bg-white dark:bg-[#1F1A18] border-b border-stone-200 dark:border-stone-800 text-[11px] sm:text-xs text-stone-500">
                    <tr>
                      <th className="py-2 pr-3 sm:pr-4">Người chơi</th>
                      <th className="py-2 pr-3 sm:pr-4 hidden sm:table-cell">Email</th>
                      <th className="py-2 pr-3 sm:pr-4 hidden md:table-cell">Vai trò</th>
                      <th className="py-2 pr-3 sm:pr-4">Trạng thái</th>
                      <th className="py-2 pr-3 sm:pr-4 text-right">Xu vui</th>
                      <th className="py-2 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2 pr-3 sm:py-2.5 sm:pr-4">
                          <div className="flex items-center gap-2">
                            <Avatar avatarId={u.avatarId} name={u.displayName} size="sm" />
                            <span className="font-semibold truncate max-w-[100px] sm:max-w-none">{u.displayName}</span>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 sm:pr-4 text-stone-500 hidden sm:table-cell">{u.email}</td>
                        <td className="py-2.5 pr-3 sm:pr-4 hidden md:table-cell">{u.role}</td>
                        <td className="py-2 pr-3 sm:py-2.5 sm:pr-4 font-medium whitespace-nowrap">
                          {u.status === 'Active' ? (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              Hoạt động
                            </span>
                          ) : (
                            <span className="text-red-700 dark:text-red-400">
                              Đã khóa
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3 sm:py-2.5 sm:pr-4 text-right tabular-nums">
                          {u.virtualCoins.toLocaleString('vi-VN')}
                        </td>
                        <td className="py-2 sm:py-2.5 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedUser(u)}
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] sm:text-xs font-medium"
                          >
                            <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            <span>Chi tiết</span>
                          </button>
                          {u.role !== 'Admin' && (
                            <button
                              type="button"
                              onClick={() => void handleToggleLock(u)}
                              className={cn(
                                'inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold',
                                u.status === 'Active'
                                  ? 'bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300'
                                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300'
                              )}
                            >
                              {u.status === 'Active' ? (
                                <>
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>Khóa</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3.5 h-3.5" />
                                  <span>Mở khóa</span>
                                </>
                              )}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="shrink-0 flex items-center justify-between pt-1.5 sm:pt-2 text-xs text-stone-500">
                <span>
                  Trang {page}/{totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="px-3 py-1 sm:py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 disabled:opacity-40"
                  >
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-3 py-1 sm:py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 disabled:opacity-40"
                  >
                    Sau
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Lịch sử ván đấu */}
          {tab === 'matches' && (
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto md:overflow-visible">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="sticky top-0 z-10 bg-white dark:bg-[#1F1A18] border-b border-stone-200 dark:border-stone-800 text-[11px] sm:text-xs text-stone-500">
                  <tr>
                    <th className="py-2 pr-3 sm:pr-4">Phòng</th>
                    <th className="py-2 pr-3 sm:pr-4 hidden sm:table-cell">Kết thúc</th>
                    <th className="py-2 pr-3 sm:pr-4 hidden md:table-cell">Người chơi</th>
                    <th className="py-2 pr-3 sm:pr-4">Người thắng</th>
                    <th className="py-2 pr-3 sm:pr-4 text-right">Số hô</th>
                    <th className="py-2 text-right">Xem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {matches.map((m) => (
                    <tr key={m.matchId}>
                      <td className="py-2 pr-3 sm:py-2.5 sm:pr-4 font-semibold">
                        {m.roomName} <span className="font-mono text-[11px] sm:text-xs text-stone-400">({m.roomCode})</span>
                      </td>
                      <td className="py-2.5 pr-3 sm:pr-4 text-stone-500 tabular-nums hidden sm:table-cell">
                        {formatDateTimeVi(m.endedAt)}
                      </td>
                      <td className="py-2.5 pr-3 sm:pr-4 hidden md:table-cell">{m.playerNames.length} người</td>
                      <td className="py-2 pr-3 sm:py-2.5 sm:pr-4 font-medium text-emerald-700 dark:text-emerald-400">
                        {m.winnerNames.length > 0 ? m.winnerNames.join(', ') : 'Chưa có'}
                      </td>
                      <td className="py-2 pr-3 sm:py-2.5 sm:pr-4 text-right tabular-nums">
                        {m.calledNumbers.length}
                      </td>
                      <td className="py-2 sm:py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedMatch(m)}
                          className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] sm:text-xs font-medium"
                        >
                          <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          <span>Chi tiết</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Tab 3: Báo cáo vi phạm */}
          {tab === 'reports' && (
            <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible space-y-2.5 sm:space-y-3">
              {reports.length === 0 ? (
                <p className="text-xs sm:text-sm text-stone-500 text-center py-6">
                  Không có báo cáo nào.
                </p>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-3 sm:p-4 rounded-xl border border-stone-200 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4"
                  >
                    <div className="space-y-1">
                      <div className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">
                        Người báo: <strong>{rep.reporterName}</strong> · Đối tượng:{' '}
                        <strong className="text-red-700 dark:text-amber-400">
                          {rep.targetUserName}
                        </strong>{' '}
                        · {formatDateTimeVi(rep.createdAt)}
                      </div>
                      <p className="text-xs sm:text-sm font-medium">{rep.note}</p>
                      <div className="text-[11px] sm:text-xs font-semibold">
                        Trạng thái:{' '}
                        <span
                          className={
                            rep.status === 'Pending'
                              ? 'text-amber-600'
                              : rep.status === 'Resolved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-stone-500'
                          }
                        >
                          {rep.status === 'Pending'
                            ? 'Chờ xử lý'
                            : rep.status === 'Resolved'
                            ? 'Đã xử lý'
                            : 'Đã bỏ qua'}
                        </span>
                      </div>
                    </div>

                    {rep.status === 'Pending' && (
                      <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleResolveReport(rep.id, 'Resolved', false)}
                          className="min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-emerald-700 text-white text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Đã xử lý</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveReport(rep.id, 'Resolved', true)}
                          className="min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-red-700 text-white text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <Ban className="w-3.5 h-3.5 shrink-0" />
                          <span>Khóa nick</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* Tab 4: Phòng đang hoạt động */}
          {tab === 'rooms' && (
            <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible space-y-2.5 sm:space-y-3">
              {rooms.length === 0 ? (
                <p className="text-xs sm:text-sm text-stone-500 text-center py-6">
                  Không có phòng nào đang hoạt động.
                </p>
              ) : (
                rooms.map((rm) => (
                  <div
                    key={rm.code}
                    className="p-3 sm:p-4 rounded-xl border border-stone-200 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-bold truncate">
                        {rm.name}{' '}
                        <span className="font-mono text-[11px] sm:text-xs text-stone-500">
                          ({rm.code})
                        </span>
                      </div>
                      <div className="text-[11px] sm:text-xs text-stone-500 mt-0.5">
                        Chủ phòng: {rm.hostName} · {rm.playerCount}/{rm.maxPlayers} người · {rm.status}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCloseRoom(rm.code)}
                      className="min-h-[34px] sm:min-h-[38px] px-3 sm:px-3.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 self-start sm:self-auto shrink-0 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Đóng phòng</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal chi tiết người chơi */}
      {selectedUser && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3.5 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-4 sm:p-6 space-y-3.5 sm:space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base sm:text-lg font-bold">Thông tin tài khoản</h3>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="w-8 h-8 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-3">
              <Avatar avatarId={selectedUser.avatarId} name={selectedUser.displayName} size="lg" />
              <div>
                <div className="font-bold text-sm sm:text-base">{selectedUser.displayName}</div>
                <div className="text-[11px] sm:text-xs text-stone-500">{selectedUser.email}</div>
              </div>
            </div>
            <div className="text-xs sm:text-sm space-y-1.5 border-t border-stone-200 dark:border-stone-800 pt-3">
              <div>Vai trò: <strong>{selectedUser.role}</strong></div>
              <div>Trạng thái: <strong>{selectedUser.status}</strong></div>
              <div>Xu vui: <strong className="tabular-nums">{selectedUser.virtualCoins}</strong></div>
              <div>Ngày tham gia: <strong>{formatDateVi(selectedUser.joinedAt)}</strong></div>
            </div>
          </div>
        </div>
      )}

      {/* Modal chi tiết ván đấu */}
      {selectedMatch && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3.5 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-4 sm:p-6 space-y-3.5 sm:space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base sm:text-lg font-bold">
                Chi tiết ván đấu · {selectedMatch.roomCode}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedMatch(null)}
                className="w-8 h-8 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs sm:text-sm space-y-2">
              <div>
                <strong>Người thắng:</strong>{' '}
                {selectedMatch.winnerNames.join(', ') || 'Không có'}
              </div>
              <div>
                <strong>Người tham gia:</strong>{' '}
                {selectedMatch.playerNames.join(', ')}
              </div>
              <div>
                <strong>Thứ tự {selectedMatch.calledNumbers.length} số đã hô:</strong>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectedMatch.calledNumbers.map((num, i) => (
                    <span
                      key={`${num}-${i}`}
                      className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-stone-100 dark:bg-stone-800 text-[11px] sm:text-xs font-bold tabular-nums flex items-center justify-center"
                    >
                      {num}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
