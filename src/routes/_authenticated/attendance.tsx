import { fetchAttendancePeriods, type AttendancePeriod } from "@/lib/attendance-periods";
import { AttendancePeriodPicker } from "@/components/attendance/AttendancePeriodPicker";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { pb } from "@/lib/pocketbase";
import { useAuth } from "@/lib/auth";
import { useAppSettings } from "@/lib/app-settings";
import { useDebouncedSearch } from "@/hooks/use-debounced-search";
import { AppHeader } from "@/components/layout/BottomNav";
import { PageContainer } from "@/components/layout/PageContainer";
import { ResponsiveOverlay } from "@/components/layout/ResponsiveOverlay";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FilterBar } from "@/components/ui/filter-bar";
import { StatCard } from "@/components/ui/stat-card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataLoadingState } from "@/components/ui/data-loading-state";
import {
  aggregate,
  calcSalary,
  formatVND,
  type AttendanceRow,
  type AttendanceType,
  type Shift,
} from "@/lib/salary";
import {
  addDaysToDateKey,
  buildPayrollCalendarCells,
  normalizeCutoffDay,
  getPayrollPeriod,
  type PayrollPeriod,
} from "@/lib/payroll-cycle";
import { exportToExcel, formatDateOnly } from "@/lib/excel";
import {
  fetchEmploymentHistories,
  getEmploymentHistoryAtDate,
  type EmploymentHistoryRecord,
} from "@/lib/employment";
import {
  submitLeaveReport,
  type LeaveReportHistory,
} from "@/lib/leave-report";
import { toast } from "@/lib/toast";
import {
  DEFAULT_LOCAL_ATTENDANCE_PROFILE,
  readLocalAttendance,
  removeLocalAttendanceRow,
  upsertLocalAttendanceRow,
  writeLocalAttendance,
  saveLastHours,
  readLastHours,
  type LocalAttendanceProfile,
  type LocalAttendanceState,
} from "@/lib/local-attendance";
import { estimateDailySalary, isTomorrow } from "@/lib/attendance-incentive";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Sun,
  Moon,
  Trash2,
  FileDown,
  Users,
  Clock,
  ClipboardList,
  Settings,
  Save,
  AlertTriangle,
  LogIn,
  LogOut,
  CircleDollarSign,
  TrendingDown,
} from "lucide-react";
import { MoneyLostToast } from "@/components/ui/money-lost-toast";
import { fetchFactories, type FactoryRecord } from "@/lib/factories";

export const Route = createFileRoute("/_authenticated/attendance")({
  component: AttendancePage,
});

function ym(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}
function pad(n: number) {
  return String(n).padStart(2, "0");
}
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function calendarDaysBeforeToday(date: string, today = todayStr()) {
  const selected = new Date(`${date}T00:00:00`);
  const current = new Date(`${today}T00:00:00`);
  return Math.max(0, Math.round((current.getTime() - selected.getTime()) / 86_400_000));
}

function getAttendanceTypeLabel(type?: AttendanceType) {
  if (type === "off") return "Nghỉ";
  if (type === "paid_leave") return "Nghỉ phép";
  return "Làm việc";
}

function AttendancePage() {
  const { isAdmin } = useAuth();
  return isAdmin ? <AdminAttendance /> : <UserAttendance />;
}

function UserAttendance() {
  const { user } = useAuth();
  return user ? <AuthenticatedUserAttendance /> : <LocalAttendance />;
}

/* ─────────────────────────── ADMIN ─────────────────────────── */

interface RowWithUser {
  id: string;
  user: string;
  date: string;
  shift: Shift;
  is_holiday: boolean;
  hc_hours: number;
  ot_hours: number;
  attendance_type?: AttendanceType;
  period?: string;
  company?: string;
  expand?: { user?: any; period?: AttendancePeriod };
}

function AdminAttendance() {
  const [monthDate, setMonthDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });
  const [rows, setRows] = useState<RowWithUser[]>([]);
  const [employmentHistories, setEmploymentHistories] = useState<EmploymentHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedSearch(search);
  const [detailUser, setDetailUser] = useState<any | null>(null);

  const fetchMonth = useCallback(async () => {
    setLoading(true);
    try {
      const first = ym(monthDate) + "-01";
      const next = new Date(monthDate);
      next.setMonth(next.getMonth() + 1);
      const last = ym(next) + "-01";
      const [res, histories] = await Promise.all([
        pb.collection("attendance").getList(1, 500, {
          filter: `date>="${first}" && date<"${last}"`,
          sort: "date",
          expand: "user,period",
        }),
        fetchEmploymentHistories(),
      ]);
      setEmploymentHistories(histories);
      setRows(
        res.items.map((r: any) => ({
          id: r.id,
          user: r.user,
          period: r.period || "",
          date: (r.date as string).substring(0, 10),
          shift: r.shift,
          is_holiday: !!r.is_holiday,
          hc_hours: Number(r.hc_hours) || 0,
          ot_hours: Number(r.ot_hours) || 0,
          attendance_type: r.attendance_type || "work",
          company: r.company || "",
          expand: r.expand,
        })),
      );
    } catch (e: any) {
      toast.error(e?.message || "Không tải được chấm công");
    } finally {
      setLoading(false);
    }
  }, [monthDate]);
  useEffect(() => {
    void fetchMonth();
  }, [fetchMonth]);

  /* Group by user */
  const grouped = useMemo(() => {
    const map = new Map<string, { user: any; rows: RowWithUser[] }>();
    for (const r of rows) {
      const profile = r.expand?.user || { id: r.user, full_name: "(Không rõ)" };
      const u = { ...profile, ...r.expand?.period, id: r.user, periodId: r.period || "" };
      const key = `${r.user}:${r.period || "legacy"}`;
      const entry = map.get(key) || { user: u, rows: [] };
      entry.rows.push(r);
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) =>
      (a.user.full_name || a.user.username || "").localeCompare(
        b.user.full_name || b.user.username || "",
      ),
    );
  }, [rows]);

  const getFactoryNameAtDate = useCallback(
    (userId: string, date: string) =>
      rows.find((row) => row.user === userId && row.date === date)?.company || getEmploymentHistoryAtDate(
        employmentHistories.filter((history) => history.user === userId),
        new Date(`${date}T00:00:00`),
      )?.expand?.factory?.name || rows.find((row) => row.user === userId)?.expand?.user?.company || "",
    [employmentHistories, rows],
  );

  const filtered = useMemo(() => {
    if (!debouncedSearch) return grouped;
    const q = debouncedSearch.toLowerCase();
    return grouped.filter(({ user, rows: userRows }) =>
      [
        user.full_name,
        user.username,
        user.phone,
        ...userRows.map((row) => getFactoryNameAtDate(user.id, row.date)),
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
  }, [grouped, debouncedSearch, getFactoryNameAtDate]);

  const totals = useMemo(() => {
    let hc = 0,
      ot = 0;
    for (const r of rows) {
      hc += r.hc_hours;
      ot += r.ot_hours;
    }
    return { users: new Set(rows.map((row) => row.user)).size, hc, ot, entries: rows.length };
  }, [rows, grouped]);

  const exportMonth = () => {
    const detail = rows.map((r) => {
      const u = r.expand?.user || {};
      return {
        "Họ tên": u.full_name || "",
        "Mã NV": u.employee_code || "",
        "Số điện thoại": u.phone || "",
        "Nhà máy": getFactoryNameAtDate(r.user, r.date),
        Ngày: formatDateOnly(r.date),
        Ca: r.shift === "day" ? "Ngày" : "Đêm",
        Lễ: r.is_holiday ? "x" : "",
        "Giờ hành chính": r.hc_hours,
        "Giờ tăng ca": r.ot_hours,
        "Trạng thái": getAttendanceTypeLabel(r.attendance_type),
      };
    });
    const summary = grouped.map(({ user, rows: rs }) => {
      const b = aggregate(rs);
      const s = calcSalary(b, {
        lcb: user.lcb || 0,
        chuyen_can: user.chuyen_can || 0,
        doi_song: user.doi_song || 0,
        tham_nien: user.tham_nien || 0,
        rows: rs,
        periodStart: ym(monthDate) + "-01",
      });
      const hc = rs.reduce((a, r) => a + r.hc_hours, 0);
      const ot = rs.reduce((a, r) => a + r.ot_hours, 0);
      return {
        "Họ tên": user.full_name || "",
        "Mã NV": user.employee_code || "",
        "Số điện thoại": user.phone || "",
        "Nhà máy": getFactoryNameAtDate(user.id, rs[rs.length - 1]?.date || ym(monthDate) + "-01"),
        "Số ngày công": rs.length,
        "Giờ hành chính": hc,
        "Giờ tăng ca": ot,
        "Lương tạm tính": Math.round(s.total),
      };
    });
    exportToExcel(
      `cham_cong_${ym(monthDate)}`,
      { "Tổng hợp": summary, "Chi tiết": detail },
      { "Chi tiết": ["Ngày"] },
    );
  };

  return (
    <PageContainer
      title="Tự chấm công"
      subtitle={`Tháng ${String(monthDate.getMonth() + 1).padStart(2, "0")}/${monthDate.getFullYear()}`}
      right={
        <button
          onClick={exportMonth}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-muted-foreground border border-border hover:bg-muted"
          aria-label="Xuất Excel"
          disabled={!rows.length}
        >
          <FileDown className="h-4 w-4" />
        </button>
      }
    >
      <Card className="overflow-hidden rounded-2xl">
        <div className="gradient-primary flex items-center justify-between p-3 text-primary-foreground">
          <div className="text-sm font-semibold">Chọn tháng</div>
          <MonthSwitcher value={monthDate} onChange={setMonthDate} />
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-2.5">
        <StatCard label="Nhân sự" value={totals.users} icon={Users} tone="primary" />
        <StatCard label="Bản ghi" value={totals.entries} icon={ClipboardList} tone="info" />
        <StatCard label="Giờ HC" value={totals.hc} icon={Sun} tone="warning" />
        <StatCard label="Giờ TC" value={totals.ot} icon={Moon} tone="info" />
      </div>

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Tìm theo tên, SĐT, nhà máy…"
      />

      {loading && rows.length === 0 ? (
        <DataLoadingState variant="list" label="Đang tải dữ liệu chấm công..." rows={3} />
      ) : loading ? (
        <DataLoadingState variant="inline" label="Đang cập nhật chấm công..." />
      ) : null}
      {!loading && filtered.length === 0 && (
        <EmptyState
          icon={Clock}
          title="Chưa có chấm công"
          description={search ? "Không có kết quả phù hợp." : "Tháng này chưa có ai chấm công."}
        />
      )}

      {filtered.map(({ user, rows: rs }) => {
        const hc = rs.reduce((a, r) => a + r.hc_hours, 0);
        const ot = rs.reduce((a, r) => a + r.ot_hours, 0);
        const lastWorkDate =
          rs.length > 0
            ? rs.reduce((latest, r) => (r.date > latest ? r.date : latest), rs[0].date)
            : "";
        return (
          <button
            key={`${user.id}:${user.periodId}`}
            onClick={() => setDetailUser(user)}
            className="list-card border-l-[color:var(--status-info)] flex w-full items-center gap-3 text-left active:scale-[0.99] transition"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary text-sm font-semibold">
              {(user.full_name || user.username || "?").slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">
                {user.full_name || user.username}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                Mã NV: {user.employee_code || "—"} · Nhà máy: {getFactoryNameAtDate(user.id, lastWorkDate) || "—"}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                SĐT: {user.phone || "—"}
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                <span className="chip chip-info">{rs.length} ngày</span>
                <span className="chip chip-warning">HC {hc}h</span>
                <span className="chip chip-neutral">TC {ot}h</span>
                {rs.some((row) => row.attendance_type === "paid_leave") && (
                  <span className="chip chip-success">Có nghỉ phép</span>
                )}
                <span className="chip chip-neutral inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Cuối: {lastWorkDate || "Chưa có"}
                </span>
              </div>
            </div>
          </button>
        );
      })}

      <Dialog open={!!detailUser} onOpenChange={(o) => !o && setDetailUser(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{detailUser?.full_name || detailUser?.username}</DialogTitle>
            <DialogDescription className="sr-only">
              Chi tiết chấm công và lương tạm tính của nhân sự trong tháng đã chọn.
            </DialogDescription>
          </DialogHeader>
          {detailUser && (
            <UserDetailMonth
              user={detailUser}
              rows={rows.filter((r) => r.user === detailUser.id && (r.period || "") === detailUser.periodId)}
              periodStart={ym(monthDate) + "-01"}
            />
          )}
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function UserDetailMonth({
  user,
  rows,
  periodStart,
}: {
  user: any;
  rows: RowWithUser[];
  periodStart: string;
}) {
  const buckets = aggregate(rows);
  const salary = calcSalary(buckets, {
    lcb: user.lcb || 0,
    chuyen_can: user.chuyen_can || 0,
    doi_song: user.doi_song || 0,
    tham_nien: user.tham_nien || 0,
    rows,
    periodStart,
  });
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-primary/10 p-3 text-primary">
        <div className="mb-2 border-b border-primary/15 pb-2">
          <div className="text-base font-semibold">{user.full_name || user.username || "Chưa rõ tên"}</div>
          <div className="text-xs opacity-80">Mã NV: {user.employee_code || "—"} · SĐT: {user.phone || "—"}</div>
          <div className="text-xs opacity-80">Nhà máy: {user.company || "—"}</div>
        </div>
        <div className="text-[11px] uppercase">Lương tạm tính</div>
        <div className="text-2xl font-bold">{formatVND(salary.total)}</div>
        <div className="text-[11px] opacity-80">
          Lương giờ {formatVND(salary.wage)} · Phụ cấp {formatVND(salary.allowance)}
        </div>
      </div>
      <div className="space-y-1.5">
        {rows.length === 0 && (
          <div className="text-sm text-muted-foreground">Không có ngày nào.</div>
        )}
        {rows.map((r) => (
          <div
            key={r.id}
            className="flex items-center justify-between rounded-lg border bg-card px-3 py-2 text-sm"
          >
            <div className="flex items-center gap-2">
              {r.shift === "day" ? (
                <Sun className="h-4 w-4 text-[color:var(--status-warning-fg)]" />
              ) : (
                <Moon className="h-4 w-4 text-primary" />
              )}
              <span className="font-medium">{r.date}</span>
              {r.is_holiday && <span className="chip chip-danger">Lễ</span>}
              {r.attendance_type && r.attendance_type !== "work" && (
                <span
                  className={
                    r.attendance_type === "paid_leave" ? "chip chip-success" : "chip chip-neutral"
                  }
                >
                  {getAttendanceTypeLabel(r.attendance_type)}
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground">
              HC {r.hc_hours}h · TC {r.ot_hours}h
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────── USER ─────────────────────────── */

function AuthenticatedUserAttendance() {
  const { user, refresh } = useAuth();
  const { data: appSettings } = useAppSettings();
  const [monthDate, setMonthDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });
  const [rows, setRows] = useState<(AttendanceRow & { id: string })[]>([]);
  const [loading, setLoading] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [periods, setPeriods] = useState<AttendancePeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState("");
  const leaveProfile = periods.find((period) => period.id === selectedPeriodId) || null;
  const canEditPeriod = Boolean(leaveProfile && !leaveProfile.leave_date);
  const periodSalary = leaveProfile || user;
  const reloadPeriods = useCallback(async () => {
    if (!user?.id) return;
    setLeaveProfileLoading(true);
    try {
      const items = await fetchAttendancePeriods(user.id);
      setPeriods(items);
      setSelectedPeriodId((id) => id || items.find((item) => !item.leave_date)?.id || items[0]?.id || "");
    } catch (error) { toast.error(error); }
    finally { setLeaveProfileLoading(false); }
  }, [user?.id]);
  const [leaveProfileLoading, setLeaveProfileLoading] = useState(true);

  const [date, setDate] = useState(todayStr());
  const [shift, setShift] = useState<Shift>("day");
  const [isHoliday, setIsHoliday] = useState(false);
  const [attendanceType, setAttendanceType] = useState<AttendanceType>("work");
  const [hcHours, setHcHours] = useState<number>(() => readLastHours().hc_hours);
  const [otHours, setOtHours] = useState<number>(() => readLastHours().ot_hours);
  const [entryOpen, setEntryOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveDate, setLeaveDate] = useState(todayStr());
  const [leaveConfirmed, setLeaveConfirmed] = useState(false);
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [moneyLostToast, setMoneyLostToast] = useState<{ show: boolean; amount: number }>({
    show: false,
    amount: 0,
  });
  const [draftRows, setDraftRows] = useState<AttendanceRow[]>([]); // Draft entries cho ngày tương lai

  useEffect(() => { void reloadPeriods(); }, [reloadPeriods]);
  useEffect(() => { setRows([]); setDraftRows([]); setEntryOpen(false); }, [selectedPeriodId]);

  const userCutoffDay = useMemo(
    () => normalizeCutoffDay(periodSalary?.attendance_cutoff_day),
    [periodSalary?.attendance_cutoff_day],
  );

  const payrollPeriod = useMemo(
    () => getPayrollPeriod(monthDate, userCutoffDay),
    [monthDate, userCutoffDay],
  );

  const fetchMonth = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await pb.collection("attendance").getList(1, 100, {
        filter: `user="${user.id}" && period="${selectedPeriodId}" && date>="${payrollPeriod.start}" && date<"${addDaysToDateKey(
          payrollPeriod.end,
          1,
        )}"`,
        sort: "date",
      });
      setRows(
        res.items.map((r: any) => ({
          id: r.id,
          date: (r.date as string).substring(0, 10),
          shift: r.shift,
          is_holiday: !!r.is_holiday,
          hc_hours: Number(r.hc_hours) || 0,
          ot_hours: Number(r.ot_hours) || 0,
          attendance_type: r.attendance_type || "work",
          company: r.company || "",
        })),
      );
    } catch (e: any) {
      toast.error(e?.message || "Lỗi");
    } finally {
      setLoading(false);
    }
  }, [payrollPeriod.end, payrollPeriod.start, user?.id, selectedPeriodId]);
  useEffect(() => {
    void fetchMonth();
  }, [fetchMonth]);

  // Kết hợp rows từ database và draft rows local
  const allRows = useMemo(() => [...rows, ...draftRows], [rows, draftRows]);

  const buckets = useMemo(() => aggregate(allRows), [allRows]);
  const salary = useMemo(
    () =>
      calcSalary(buckets, {
        lcb: periodSalary?.lcb || 0,
        chuyen_can: periodSalary?.chuyen_can || 0,
        doi_song: periodSalary?.doi_song || 0,
        tham_nien: periodSalary?.tham_nien || 0,
        rows: allRows,
        periodStart: payrollPeriod.start,
      }),
    [
      buckets,
      periodSalary?.lcb,
      periodSalary?.chuyen_can,
      periodSalary?.doi_song,
      periodSalary?.tham_nien,
      allRows,
      payrollPeriod.start,
    ],
  );
  const visibleRateCells = [
    { label: "100%", hours: buckets.r100 },
    { label: "130%", hours: buckets.r130 },
    { label: "150%", hours: buckets.r150 },
    { label: "200%", hours: buckets.r200 },
    { label: "270%", hours: buckets.r270 },
    { label: "300%", hours: buckets.r300 },
    { label: "390%", hours: buckets.r390 },
  ].filter((cell) => cell.hours > 0);

  // Lưu tạm cho ngày tương lai (không lưu vào database)
  const saveDraft = () => {
    if (!canEditPeriod) return;
    const today = todayStr();
    if (date <= today) {
      toast.error("Chỉ lưu tạm cho ngày tương lai. Ngày này hãy dùng 'Lưu chấm công'.");
      return;
    }

    const normalizedPayload =
      attendanceType === "off"
        ? { shift: "day" as Shift, is_holiday: false, hc_hours: 0, ot_hours: 0 }
        : attendanceType === "paid_leave"
          ? { shift: "day" as Shift, is_holiday: false, hc_hours: 8, ot_hours: 0 }
          : {
              shift,
              is_holiday: isHoliday,
              hc_hours: Number(hcHours) || 0,
              ot_hours: Number(otHours) || 0,
            };

    const draftEntry: AttendanceRow & { id: string } = {
      id: `draft-${date}-${Date.now()}`, // ID tạm thời
      date,
      ...normalizedPayload,
      attendance_type: attendanceType,
    };

    // Xóa draft cũ cùng ngày (nếu có) trước khi thêm mới
    setDraftRows((prev) => {
      const filtered = prev.filter((r) => r.date !== date);
      return [...filtered, draftEntry];
    });

    toast.success("Đã lưu tạm để xem thử. Dữ liệu không được lưu vào hệ thống.");
    setEntryOpen(false);
  };

  const submit = async () => {
    if (!user?.id || saving) return;
    if (!canEditPeriod || !leaveProfile) { toast.error("Hãy bắt đầu ở nhà máy mới để chấm công."); return; }
    if (date < leaveProfile.join_date.slice(0, 10)) { toast.error("Ngày công phải từ ngày bắt đầu làm."); return; }
    const existingEntry = rows.find((row) => row.date === date);
    const entryCompany = leaveProfile.company || "";
    if (!entryCompany.trim()) {
      toast.error("Vui lòng chọn công ty trong cài đặt chấm công.");
      return;
    }
    if (
      attendanceType !== "off" &&
      leaveProfile?.leave_reported_at &&
      entryCompany === leaveProfile.company &&
      date >= (leaveProfile.leave_date || "").slice(0, 10)
    ) {
      toast.error("Bạn đã báo nghỉ ở công ty này. Hãy chọn công ty mới trong cài đặt để chấm công tiếp.");
      return;
    }

    // Chặn chấm công cho ngày tương lai
    const today = todayStr();
    if (date > today) {
      toast.error("Không thể chấm công cho ngày tương lai. Hãy dùng nút 'Lưu tạm' để xem thử.");
      return;
    }
    const allowedPastDays =
      appSettings.global_past_attendance_days ?? user.past_attendance_days;
    if (
      date < today &&
      Number.isFinite(allowedPastDays) &&
      calendarDaysBeforeToday(date, today) > Number(allowedPastDays)
    ) {
      toast.error(`Bạn chỉ được chấm công tối đa ${Number(allowedPastDays)} ngày trước.`);
      return;
    }

    setSaving(true);

    // Tính tiền mất nếu chọn nghỉ
    let dailyLoss: number | null = null;
    if (attendanceType === "off" && periodSalary?.lcb) {
      const estimate = estimateDailySalary(
        date,
        {
          lcb: periodSalary.lcb,
          chuyen_can: periodSalary.chuyen_can || 0,
          doi_song: periodSalary.doi_song || 0,
          tham_nien: periodSalary.tham_nien || 0,
        },
        shift,
        isHoliday,
      );
      dailyLoss = estimate.difference;
    }

    try {
      const existing = rows.find((r) => r.date === date);
      const oldAttendanceType = existing?.attendance_type || null;

      const normalizedPayload =
        attendanceType === "off"
          ? { shift: "day" as Shift, is_holiday: false, hc_hours: 0, ot_hours: 0 }
          : attendanceType === "paid_leave"
            ? { shift: "day" as Shift, is_holiday: false, hc_hours: 8, ot_hours: 0 }
            : {
                shift,
                is_holiday: isHoliday,
                hc_hours: Number(hcHours) || 0,
                ot_hours: Number(otHours) || 0,
              };
      const payload = {
        user: user.id,
        company: leaveProfile.company || "",
        period: leaveProfile.id,
        date,
        ...normalizedPayload,
        attendance_type: attendanceType,
      };
      if (existing) await pb.collection("attendance").update(existing.id, payload);
      else await pb.collection("attendance").create(payload);

      // Lưu giờ HC/OT vào localStorage nếu là loại "work"
      if (attendanceType === "work") {
        saveLastHours(normalizedPayload.hc_hours, normalizedPayload.ot_hours);
      }

      // Toast notification: chỉ hiển thị khi CHUYỂN sang trạng thái "off" (không phải edit "off" -> "off")
      if (attendanceType === "off" && oldAttendanceType !== "off" && dailyLoss && dailyLoss > 0) {
        setMoneyLostToast({ show: true, amount: dailyLoss });
      } else {
        toast.success("Đã lưu chấm công");
      }

      setEntryOpen(false);
      fetchMonth();
    } catch (e: any) {
      toast.error(e?.message || "Lỗi");
    } finally {
      setSaving(false);
    }
  };

  const submitFromHours = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    submit();
  };

  const remove = async (id: string) => {
    if (!canEditPeriod) return;
    try {
      await pb.collection("attendance").delete(id);
      setRows((r) => r.filter((x) => x.id !== id));
      toast.success("Đã xóa ngày công");
    } catch (e: any) {
      // PocketBase trả về 404 khi không có quyền truy cập hoặc record không tồn tại
      if (e?.status === 404) {
        // Refresh lại data từ server để đảm bảo đồng bộ
        fetchMonth();
        toast.error("Không thể xóa ngày công này");
      } else {
        toast.error(e?.message || "Lỗi xóa ngày công");
      }
    }
  };

  const openEntryForDate = (nextDate: string) => {
    const existing = rows.find((r) => r.date === nextDate);
    const lastHours = readLastHours();
    setDate(nextDate);
    setShift(existing?.shift ?? "day");
    setIsHoliday(existing?.is_holiday ?? false);
    setAttendanceType(existing?.attendance_type ?? "work");
    setHcHours(existing?.hc_hours ?? lastHours.hc_hours);
    setOtHours(existing?.ot_hours ?? lastHours.ot_hours);
    setEntryOpen(true);
  };

  const changeAttendanceType = (nextType: AttendanceType) => {
    setAttendanceType(nextType);
    if (nextType === "off") {
      setShift("day");
      setHcHours(0);
      setOtHours(0);
      setIsHoliday(false);
    } else if (nextType === "paid_leave") {
      setShift("day");
      setHcHours(8);
      setOtHours(0);
      setIsHoliday(false);
    } else {
      const lastHours = readLastHours();
      setHcHours(lastHours.hc_hours);
      setOtHours(lastHours.ot_hours);
    }
  };

  const selectedRow = rows.find((r) => r.date === date);

  const openLeaveReport = () => {
    if (!leaveProfile) {
      toast.error("Không tải được thông tin tài khoản. Vui lòng tải lại trang.");
      return;
    }
    setLeaveDate(todayStr());
    setLeaveConfirmed(false);
    setLeaveOpen(true);
  };

  const submitLeave = async () => {
    if (!leaveProfile || !leaveConfirmed || leaveSubmitting) return;
    setLeaveSubmitting(true);
    try {
      const result = await submitLeaveReport(leaveDate, leaveProfile.id);
      await reloadPeriods();
      setLeaveOpen(false);
      await fetchMonth();
      toast.success("Đã gửi thông báo nghỉ việc cho Admin");
    } catch (error) {
      toast.error(error);
    } finally {
      setLeaveSubmitting(false);
    }
  };

  return (
    <PageContainer
      title="Tự chấm công"
      subtitle="Chạm ngày trên lịch để nhập hoặc chỉnh sửa"
      className="worker-attendance-page"
    >
      <div className="space-y-4">
        <AttendancePeriodPicker periods={periods} selectedId={selectedPeriodId} loading={leaveProfileLoading}
          onSelect={setSelectedPeriodId} onCreated={async (id) => { await reloadPeriods(); setSelectedPeriodId(id); }} />
        <div className="worker-attendance-layout">
          <aside className="worker-attendance-summary">
            <Card className="worker-attendance-salary overflow-hidden">
              <div className="gradient-accent p-4 text-accent-foreground">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs uppercase opacity-80">Bảng lương tạm tính</div>
                    <div className="text-xl font-bold">
                      {user?.full_name || user?.username || "Vô danh"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 shrink-0 border-2 border-white !bg-white px-3 text-xs font-bold !text-slate-900 shadow-md transition hover:!bg-slate-100 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-blue-700 disabled:border-white/70 disabled:!bg-slate-100 disabled:!text-slate-500 disabled:opacity-80 disabled:shadow-none"
                    onClick={openLeaveReport}
                    disabled={leaveProfileLoading || !canEditPeriod}
                    aria-label="Báo nghỉ hẳn"
                  >
                    {leaveProfile?.leave_reported_at ? "Đã báo" : "Báo nghỉ hẳn"}
                  </Button>
                    <button
                      onClick={() => setSettingsOpen(true)}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 transition hover:bg-white/30"
                      aria-label="Cài đặt chấm công"
                    >
                      <Settings className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="mt-3 text-3xl font-extrabold tracking-tight">
                  {formatVND(salary.total)}
                </div>
                <div className="mt-0.5 text-xs opacity-80">
                  Lương theo giờ: {formatVND(salary.wage)} • Phụ cấp: {formatVND(salary.allowance)}
                </div>
              </div>
              <div className="worker-attendance-rate-grid grid grid-cols-4 gap-1.5 bg-card p-3 text-[10px] sm:gap-2 sm:text-sm">
                {visibleRateCells.map((cell) => (
                  <RateCell key={cell.label} label={cell.label} hours={cell.hours} />
                ))}
                <RateCell label="LCB" hours={periodSalary?.lcb || 0} suffix="₫" className="col-span-2" />
              </div>
            </Card>
          </aside>

          <div className="worker-attendance-calendar space-y-3">
            {loading && rows.length === 0 ? (
              <DataLoadingState variant="grid" label="Đang tải lịch chấm công..." rows={2} />
            ) : loading ? (
              <DataLoadingState variant="inline" label="Đang cập nhật lịch chấm công..." />
            ) : null}
            <div className="flex items-center justify-center rounded-2xl shadow-soft">
              <MonthSwitcher value={monthDate} onChange={setMonthDate} neutral />
            </div>
            <MonthCalendar period={payrollPeriod} rows={rows} onPickDate={(day) => { if (canEditPeriod) openEntryForDate(day); else toast.error("Bảng công này chỉ được xem. Hãy mở đợt làm việc mới để chấm công."); }} />
            <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Sun className="h-3 w-3 text-[color:var(--status-warning-fg)]" />
                Ngày
              </span>
              <span className="inline-flex items-center gap-1">
                <Moon className="h-3 w-3 text-primary" />
                Đêm
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[color:var(--status-danger)]" />
                Lễ
              </span>
              <span>· Chạm ngày để nhập / chỉnh sửa</span>
            </div>
          </div>
        </div>

        <ResponsiveOverlay
          open={entryOpen}
          onOpenChange={setEntryOpen}
          title={selectedRow ? "Cập nhật chấm công" : "Nhập chấm công"}
          description="Nhập ca làm, ngày lễ, giờ hành chính và giờ tăng ca cho ngày đã chọn."
        >
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="space-y-2">
              <Label className="text-xs">Trạng thái ngày</Label>
              <div className="grid grid-cols-3 gap-2 rounded-md border bg-background p-1">
                {(
                  [
                    ["work", "Làm việc"],
                    ["off", "Nghỉ"],
                    ["paid_leave", "Nghỉ phép"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => changeAttendanceType(value)}
                    className={`rounded px-2 py-2 text-xs font-medium transition ${
                      attendanceType === value
                        ? value === "paid_leave"
                          ? "bg-emerald-600 text-white"
                          : value === "off"
                            ? "bg-muted text-foreground"
                            : "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted/60"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <Label className="text-xs">Ngày</Label>
                <DateInput value={date} onChange={(v) => setDate(v)} />
              </div>
              <div className="min-w-0 space-y-1">
                <Label className="text-xs">Ca</Label>
                <ShiftToggle
                  value={shift}
                  onChange={setShift}
                  disabled={attendanceType !== "work"}
                />
              </div>
            </div>

            <label className="flex items-center gap-3 rounded-lg border bg-secondary/50 p-3">
              <Checkbox
                checked={isHoliday}
                disabled={attendanceType !== "work"}
                onCheckedChange={(c) => setIsHoliday(c === true)}
              />
              <div className="flex-1">
                <div className="text-sm font-medium">Ngày lễ</div>
                <div className="text-xs text-muted-foreground">Áp dụng hệ số 300% / 390%</div>
              </div>
            </label>

            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <Label className="text-xs">Giờ hành chính</Label>
                <Input
                  type="number"
                  inputMode="decimal"
                  enterKeyHint="done"
                  step="0.5"
                  value={hcHours}
                  disabled={attendanceType !== "work"}
                  onChange={(e) => setHcHours(Number(e.target.value))}
                  onKeyDown={submitFromHours}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <Label className="text-xs">Giờ tăng ca</Label>
                <Input
                  type="number"
                  inputMode="decimal"
                  enterKeyHint="done"
                  step="0.5"
                  value={otHours}
                  disabled={attendanceType !== "work"}
                  onChange={(e) => setOtHours(Number(e.target.value))}
                  onKeyDown={submitFromHours}
                />
              </div>
            </div>

            <div className="flex min-w-0 gap-2">
              {selectedRow && (
                <Button
                  type="button"
                  variant="outline"
                  className="flex-none"
                  onClick={() => {
                    remove(selectedRow.id);
                    setEntryOpen(false);
                  }}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              )}
              <Button type="submit" className="flex-1" disabled={saving}>
                <Plus className="h-4 w-4" /> Lưu / Cập nhật
              </Button>
            </div>
          </form>
        </ResponsiveOverlay>

        <ResponsiveOverlay
          open={leaveOpen}
          onOpenChange={setLeaveOpen}
          title="Báo nghỉ việc"
          description="Bảng công sẽ khóa ngay khi xác nhận. Ngày nghỉ là ngày đầu tiên không còn làm tại nhà máy này."
          footer={
            <div className="flex w-full gap-2 sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setLeaveOpen(false)}>
                Hủy
              </Button>
              <Button
                type="button"
                disabled={!leaveConfirmed || leaveSubmitting}
                onClick={submitLeave}
              >
                <LogOut className="h-4 w-4" />
                {leaveSubmitting ? "Đang gửi..." : "Xác nhận báo nghỉ"}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Ngày chính thức nghỉ việc</Label>
              <DateInput
                value={leaveDate}
                onChange={setLeaveDate}
                min={leaveProfile?.join_date?.slice(0, 10)}
              />
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-950">
              Tôi xác nhận nghỉ hẳn tại công ty hiện tại từ ngày đã chọn. Khi đi làm ở công ty khác,
              hãy mở đợt làm việc mới để tiếp tục chấm công. Bảng đã đóng chỉ được xem.
            </div>
            <label className="flex items-start gap-3 rounded-xl border p-3">
              <Checkbox
                checked={leaveConfirmed}
                onCheckedChange={(checked) => setLeaveConfirmed(checked === true)}
                className="mt-1"
              />
              <span className="text-sm leading-5">Tôi xác nhận thông tin trên là đúng.</span>
            </label>
            {leaveProfile?.company && (
              <div className="text-xs text-muted-foreground">
                Nhà máy hiện tại: {leaveProfile.company}
              </div>
            )}
          </div>
        </ResponsiveOverlay>

        <AttendanceSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          onSaved={refresh}
        />
      </div>
      {moneyLostToast.show && (
        <MoneyLostToast
          amount={moneyLostToast.amount}
          onComplete={() => setMoneyLostToast({ show: false, amount: 0 })}
        />
      )}
    </PageContainer>
  );
}

function LocalAttendance() {
  const navigate = useNavigate();
  const [state, setState] = useState<LocalAttendanceState>(() => readLocalAttendance());
  const [monthDate, setMonthDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });
  const [profileOpen, setProfileOpen] = useState(() => !readLocalAttendance().profile);
  const [entryOpen, setEntryOpen] = useState(false);
  const [date, setDate] = useState(todayStr());
  const [shift, setShift] = useState<Shift>("day");
  const [isHoliday, setIsHoliday] = useState(false);
  const [attendanceType, setAttendanceType] = useState<AttendanceType>("work");
  const [hcHours, setHcHours] = useState(() => readLastHours().hc_hours);
  const [otHours, setOtHours] = useState(() => readLastHours().ot_hours);
  const [saving, setSaving] = useState(false);
  const [moneyLostToast, setMoneyLostToast] = useState<{ show: boolean; amount: number }>({
    show: false,
    amount: 0,
  });

  const profile = state.profile || DEFAULT_LOCAL_ATTENDANCE_PROFILE;
  const payrollPeriod = useMemo(
    () => getPayrollPeriod(monthDate, normalizeCutoffDay(profile.attendance_cutoff_day)),
    [monthDate, profile.attendance_cutoff_day],
  );
  const rows = state.rows.filter(
    (row) => row.date >= payrollPeriod.start && row.date <= payrollPeriod.end,
  );
  const buckets = useMemo(() => aggregate(rows), [rows]);
  const salary = useMemo(
    () =>
      calcSalary(buckets, {
        lcb: profile.lcb,
        chuyen_can: profile.chuyen_can,
        doi_song: profile.doi_song,
        tham_nien: profile.tham_nien,
        rows,
        periodStart: payrollPeriod.start,
      }),
    [buckets, payrollPeriod.start, profile, rows],
  );
  const visibleRateCells = [
    { label: "100%", hours: buckets.r100 },
    { label: "130%", hours: buckets.r130 },
    { label: "150%", hours: buckets.r150 },
    { label: "200%", hours: buckets.r200 },
    { label: "270%", hours: buckets.r270 },
    { label: "300%", hours: buckets.r300 },
    { label: "390%", hours: buckets.r390 },
  ].filter((cell) => cell.hours > 0);

  const saveProfile = (nextProfile: LocalAttendanceProfile) => {
    const nextState = { ...state, profile: nextProfile };
    if (!writeLocalAttendance(nextState)) {
      toast.error("Không thể lưu dữ liệu trên thiết bị");
      return;
    }
    setState(nextState);
    setProfileOpen(false);
    toast.success("Đã lưu hồ sơ chấm công trên máy");
  };

  const openEntryForDate = (nextDate: string) => {
    const existing = state.rows.find((row) => row.date === nextDate);
    const lastHours = readLastHours();
    setDate(nextDate);
    setShift(existing?.shift ?? "day");
    setIsHoliday(existing?.is_holiday ?? false);
    setAttendanceType(existing?.attendance_type ?? "work");
    setHcHours(existing?.hc_hours ?? lastHours.hc_hours);
    setOtHours(existing?.ot_hours ?? lastHours.ot_hours);
    setEntryOpen(true);
  };

  const changeAttendanceType = (nextType: AttendanceType) => {
    setAttendanceType(nextType);
    if (nextType === "off") {
      setShift("day");
      setHcHours(0);
      setOtHours(0);
      setIsHoliday(false);
    } else if (nextType === "paid_leave") {
      setShift("day");
      setHcHours(8);
      setOtHours(0);
      setIsHoliday(false);
    } else {
      const lastHours = readLastHours();
      setHcHours(lastHours.hc_hours);
      setOtHours(lastHours.ot_hours);
    }
  };

  const submit = () => {
    if (saving) return;
    setSaving(true);

    const existing = state.rows.find((row) => row.date === date);
    const oldAttendanceType = existing?.attendance_type || null;

    const normalizedPayload =
      attendanceType === "off"
        ? { shift: "day" as Shift, is_holiday: false, hc_hours: 0, ot_hours: 0 }
        : attendanceType === "paid_leave"
          ? { shift: "day" as Shift, is_holiday: false, hc_hours: 8, ot_hours: 0 }
          : {
              shift,
              is_holiday: isHoliday,
              hc_hours: Number(hcHours) || 0,
              ot_hours: Number(otHours) || 0,
            };
    const nextState = upsertLocalAttendanceRow(state, {
      date,
      ...normalizedPayload,
      attendance_type: attendanceType,
    });
    if (!writeLocalAttendance(nextState)) toast.error("Không thể lưu dữ liệu trên thiết bị");
    else {
      // Lưu giờ HC/OT vào localStorage nếu là loại "work"
      if (attendanceType === "work") {
        saveLastHours(normalizedPayload.hc_hours, normalizedPayload.ot_hours);
      }
      setState(nextState);
      setEntryOpen(false);

      // Hiển thị animation "😢 bạn vừa rời xa X đ" chỉ khi CHUYỂN sang trạng thái "nghỉ"
      if (attendanceType === "off" && oldAttendanceType !== "off" && profile) {
        const estimate = estimateDailySalary(
          date,
          {
            lcb: profile.lcb,
            chuyen_can: profile.chuyen_can,
            doi_song: profile.doi_song,
            tham_nien: profile.tham_nien,
          },
          "day",
          false,
          8,
          0,
        );
        setMoneyLostToast({ show: true, amount: estimate.work });
        toast.success("Đã lưu chấm công trên máy");
      } else {
        toast.success("Đã lưu chấm công trên máy");
      }
    }
    setSaving(false);
  };

  const selectedRow = state.rows.find((row) => row.date === date);
  const remove = () => {
    if (!selectedRow) return;
    const nextState = removeLocalAttendanceRow(state, selectedRow.id);
    if (!writeLocalAttendance(nextState)) toast.error("Không thể cập nhật dữ liệu trên thiết bị");
    else {
      setState(nextState);
      setEntryOpen(false);
      toast.success("Đã xóa ngày chấm công");
    }
  };

  return (
    <PageContainer
      title="Tự chấm công không đăng nhập"
      subtitle={
        profile.display_name
          ? `Xin chào ${profile.display_name}`
          : "Ghi nhận giờ làm trên thiết bị này"
      }
      className="worker-attendance-page"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-5 text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">Dữ liệu chỉ lưu trên máy và trình duyệt này</div>
            <p className="mt-1 text-xs leading-5 text-amber-900/80">
              Chế độ không đăng nhập không đồng bộ với công ty và có thể mất khi xóa dữ liệu trình
              duyệt. Đăng nhập để dùng đầy đủ tính năng và lưu dữ liệu an toàn hơn.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => navigate({ to: "/login" })}>
                <LogIn className="h-4 w-4" /> Đăng nhập
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setProfileOpen(true)}
              >
                <Settings className="h-4 w-4" /> Hồ sơ local
              </Button>
            </div>
          </div>
        </div>

        <Card className="worker-attendance-salary overflow-hidden">
          <div className="gradient-accent p-4 text-accent-foreground">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase opacity-80">Lương tạm tính trên máy</div>
                <div className="text-xl font-bold">{profile.display_name || "Chưa tạo hồ sơ"}</div>
              </div>
              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
                  !state.profile
                    ? "animate-pulse bg-amber-400/90 text-amber-950 shadow-lg ring-2 ring-amber-300 hover:bg-amber-400"
                    : "bg-white/20 hover:bg-white/30"
                }`}
                aria-label="Cài đặt hồ sơ local"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 text-3xl font-extrabold tracking-tight">
              {formatVND(salary.total)}
            </div>
            <div className="mt-0.5 text-xs opacity-80">
              Lương theo giờ: {formatVND(salary.wage)} • Phụ cấp: {formatVND(salary.allowance)}
            </div>
            {!state.profile && (
              <div className="mt-3 rounded-lg bg-amber-400/20 px-3 py-2 text-xs leading-relaxed text-amber-950 backdrop-blur-sm">
                <div className="font-semibold">⚠️ Chưa có thông tin hồ sơ</div>
                <div className="mt-1 opacity-90">
                  Vui lòng bổ sung thông tin để hệ thống giúp tính lương chính xác hơn
                </div>
              </div>
            )}
          </div>
          <div className="worker-attendance-rate-grid grid grid-cols-4 gap-1.5 bg-card p-3 text-[10px] sm:gap-2 sm:text-sm">
            {visibleRateCells.map((cell) => (
              <RateCell key={cell.label} label={cell.label} hours={cell.hours} />
            ))}
            <RateCell label="LCB" hours={profile.lcb} suffix="₫" className="col-span-2" />
          </div>
          <div className="border-t bg-card px-3 py-2 text-center text-[11px] text-muted-foreground">
            💡 Đây là mức lương tạm tính, không có tác dụng thay thế quy định của công ty
          </div>
        </Card>

        <div className="flex items-center justify-center rounded-2xl shadow-soft">
          <MonthSwitcher value={monthDate} onChange={setMonthDate} neutral />
        </div>
        <MonthCalendar period={payrollPeriod} rows={rows} onPickDate={openEntryForDate} />
        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-muted-foreground">
          <span>· Chạm ngày để nhập / chỉnh sửa</span>
          <span>· Bản local trên thiết bị</span>
        </div>
      </div>

      <ResponsiveOverlay
        open={entryOpen}
        onOpenChange={setEntryOpen}
        title={selectedRow ? "Cập nhật chấm công local" : "Nhập chấm công local"}
        description="Dữ liệu chỉ lưu trên máy và trình duyệt hiện tại."
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="space-y-2">
            <Label className="text-xs">Trạng thái ngày</Label>
            <div className="grid grid-cols-3 gap-2 rounded-md border bg-background p-1">
              {(
                [
                  ["work", "Làm việc"],
                  ["off", "Nghỉ"],
                  ["paid_leave", "Nghỉ phép"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => changeAttendanceType(value)}
                  className={`rounded px-2 py-2 text-xs font-medium transition ${attendanceType === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted/60"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <Label className="text-xs">Ngày</Label>
              <DateInput value={date} onChange={setDate} />
            </div>
            <div className="min-w-0 space-y-1">
              <Label className="text-xs">Ca</Label>
              <ShiftToggle value={shift} onChange={setShift} disabled={attendanceType !== "work"} />
            </div>
          </div>
          <label className="flex items-center gap-3 rounded-lg border bg-secondary/50 p-3">
            <Checkbox
              checked={isHoliday}
              disabled={attendanceType !== "work"}
              onCheckedChange={(checked) => setIsHoliday(checked === true)}
            />
            <div className="flex-1">
              <div className="text-sm font-medium">Ngày lễ</div>
              <div className="text-xs text-muted-foreground">Áp dụng hệ số 300% / 390%</div>
            </div>
          </label>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <Label className="text-xs">Giờ hành chính</Label>
              <Input
                type="number"
                inputMode="decimal"
                step="0.5"
                value={hcHours}
                disabled={attendanceType !== "work"}
                onChange={(event) => setHcHours(Number(event.target.value))}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label className="text-xs">Giờ tăng ca</Label>
              <Input
                type="number"
                inputMode="decimal"
                step="0.5"
                value={otHours}
                disabled={attendanceType !== "work"}
                onChange={(event) => setOtHours(Number(event.target.value))}
              />
            </div>
          </div>
          <div className="flex min-w-0 gap-2">
            {selectedRow && (
              <Button type="button" variant="outline" className="flex-none" onClick={remove}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            )}
            {date > todayStr() ? (
              <Button type="button" variant="secondary" className="flex-1" onClick={submit}>
                <Plus className="h-4 w-4" /> Lưu tạm (xem thử)
              </Button>
            ) : (
              <Button type="submit" className="flex-1" disabled={saving}>
                <Plus className="h-4 w-4" /> Lưu chấm công
              </Button>
            )}
          </div>
        </form>
      </ResponsiveOverlay>

      <LocalAttendanceProfileDialog
        open={profileOpen}
        onOpenChange={setProfileOpen}
        profile={profile}
        onSave={saveProfile}
      />

      {moneyLostToast.show && (
        <MoneyLostToast
          amount={moneyLostToast.amount}
          onComplete={() => setMoneyLostToast({ show: false, amount: 0 })}
        />
      )}
    </PageContainer>
  );
}

function LocalAttendanceProfileDialog({
  open,
  onOpenChange,
  profile,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profile: LocalAttendanceProfile;
  onSave: (profile: LocalAttendanceProfile) => void;
}) {
  const [form, setForm] = useState(profile);
  const [factories, setFactories] = useState<FactoryRecord[]>([]);
  useEffect(() => {
    if (open) setForm(profile);
  }, [open, profile]);
  useEffect(() => {
    if (open) fetchFactories().then(setFactories).catch(() => setFactories([]));
  }, [open]);
  return (
    <ResponsiveOverlay
      open={open}
      onOpenChange={onOpenChange}
      title="Hồ sơ chấm công local"
      description="Thông tin chỉ lưu trên thiết bị này."
      presentation="full"
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!form.display_name.trim()) {
            toast.warning("Vui lòng nhập tên hiển thị");
            return;
          }
          onSave({ ...form, display_name: form.display_name.trim() });
        }}
      >
        <div className="space-y-1">
          <Label className="text-xs">
            Tên hiển thị <span className="text-destructive">*</span>
          </Label>
          <Input
            value={form.display_name}
            onChange={(event) => setForm({ ...form, display_name: event.target.value })}
            placeholder="Ví dụ: Nguyễn Văn A"
            autoFocus
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1"><Label className="text-xs">Mã nhân viên</Label><Input value={form.employee_code} onChange={(event) => setForm({ ...form, employee_code: event.target.value })} placeholder="Ví dụ: NV001" /></div>
          <div className="space-y-1"><Label className="text-xs">Tên nhà máy</Label><Select value={form.company || undefined} onValueChange={(value) => setForm({ ...form, company: value })}><SelectTrigger><SelectValue placeholder="Chọn nhà máy" /></SelectTrigger><SelectContent>{factories.map((factory) => <SelectItem key={factory.id} value={factory.name}>{factory.name}</SelectItem>)}</SelectContent></Select></div>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          Hồ sơ này chỉ phục vụ tính toán tham khảo trên máy. Muốn công ty ghi nhận chính thức, hãy
          đăng nhập.
        </div>
        <SettingsNumberField
          label="Ngày chốt công (1–31, để trống = theo tháng dương lịch)"
          value={form.attendance_cutoff_day || ""}
          onChange={(value) => setForm({ ...form, attendance_cutoff_day: value })}
          min={0}
          max={31}
          placeholder="Để trống"
        />
        <SettingsMoneyField
          label="LCB (Lương cơ bản)"
          value={form.lcb}
          onChange={(value) => setForm({ ...form, lcb: value })}
        />
        <SettingsMoneyField
          label="Chuyên cần"
          value={form.chuyen_can}
          onChange={(value) => setForm({ ...form, chuyen_can: value })}
        />
        <SettingsMoneyField
          label="Đời sống"
          value={form.doi_song}
          onChange={(value) => setForm({ ...form, doi_song: value })}
        />
        <SettingsMoneyField
          label="Thâm niên"
          value={form.tham_nien}
          onChange={(value) => setForm({ ...form, tham_nien: value })}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Đóng
          </Button>
          <Button type="submit">
            <Save className="h-4 w-4" /> Lưu hồ sơ
          </Button>
        </DialogFooter>
      </form>
    </ResponsiveOverlay>
  );
}

function MonthSwitcher({
  value,
  onChange,
  accent,
  neutral,
}: {
  value: Date;
  onChange: (d: Date) => void;
  accent?: boolean;
  neutral?: boolean;
}) {
  const cls = neutral
    ? "flex items-center gap-1 rounded-full border border-border bg-muted px-1 py-0.5 text-foreground"
    : accent
      ? "flex items-center gap-1 rounded-full bg-white/25 px-1 py-0.5"
      : "flex items-center gap-1 rounded-full bg-primary-foreground/25 px-1 py-0.5";
  const buttonCls = neutral ? "h-7 w-7 hover:bg-background" : "h-7 w-7 hover:bg-white/20";
  return (
    <div className={cls}>
      <Button
        size="icon"
        variant="ghost"
        className={buttonCls}
        onClick={() => {
          const d = new Date(value);
          d.setMonth(d.getMonth() - 1);
          onChange(d);
        }}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <div className="min-w-[68px] text-center text-sm font-semibold">
        {String(value.getMonth() + 1).padStart(2, "0")}/{value.getFullYear()}
      </div>
      <Button
        size="icon"
        variant="ghost"
        className={buttonCls}
        onClick={() => {
          const d = new Date(value);
          d.setMonth(d.getMonth() + 1);
          onChange(d);
        }}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

function MonthCalendar({
  period,
  rows,
  onPickDate,
}: {
  period: PayrollPeriod;
  rows: (AttendanceRow & { id: string })[];
  onPickDate: (date: string) => void;
}) {
  const today = todayStr();

  const map = useMemo(() => {
    const m = new Map<string, AttendanceRow & { id: string }>();
    for (const r of rows) m.set(r.date, r);
    return m;
  }, [rows]);

  const cells = buildPayrollCalendarCells(period);

  const dows = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

  return (
    <Card className="worker-attendance-month-calendar overflow-hidden rounded-2xl p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold">{period.title}</div>
        <span className="chip chip-info">{rows.length} ngày</span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase text-muted-foreground">
        {dows.map((d, i) => (
          <div key={d} className={i === 6 ? "text-[color:var(--status-danger)]" : ""}>
            {d}
          </div>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((c, idx) => {
          if (!c) return <div key={`e-${idx}`} className="aspect-square" />;
          const r = map.get(c.key);
          const isSun = idx % 7 === 6;
          const isToday = c.key === today;
          const base =
            "relative flex aspect-square flex-col items-center justify-start rounded-lg border p-1 text-left transition active:scale-95";
          const stateCls = r
            ? r.attendance_type === "paid_leave"
              ? "border-emerald-500/40 bg-emerald-500/10"
              : r.attendance_type === "off"
                ? "border-border bg-muted/60"
                : r.is_holiday
                  ? "border-[color:var(--status-danger)]/40 bg-[color:var(--status-danger-bg)]"
                  : r.shift === "day"
                    ? "border-[color:var(--status-warning)]/40 bg-[color:var(--status-warning-bg)]"
                    : "border-primary/40 bg-primary/10"
            : "border-border bg-card hover:bg-muted/40";
          const ringCls = isToday ? "ring-1 ring-primary/60" : "";
          const total = r ? r.hc_hours + r.ot_hours : 0;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => onPickDate(c.key)}
              className={`${base} ${stateCls} ${ringCls}`}
            >
              <div
                className={`text-[11px] font-semibold leading-none ${isSun ? "text-[color:var(--status-danger)]" : ""}`}
              >
                {c.day}
              </div>
              {r ? (
                <div className="mt-0.5 flex flex-1 flex-col items-center justify-center gap-0.5">
                  {r.attendance_type === "off" ? (
                    <span className="text-[9px] font-semibold text-muted-foreground">nghỉ</span>
                  ) : r.attendance_type === "paid_leave" ? (
                    <span className="text-[9px] font-semibold text-emerald-700">phép</span>
                  ) : r.shift === "day" ? (
                    <Sun className="h-3 w-3 text-[color:var(--status-warning-fg)]" />
                  ) : (
                    <Moon className="h-3 w-3 text-primary" />
                  )}
                  {r.attendance_type === "work" && (
                    <>
                      <div className="text-[9px] font-semibold leading-none">{total}h</div>
                      {r.is_holiday && (
                        <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[color:var(--status-danger)]" />
                      )}
                    </>
                  )}
                </div>
              ) : null}
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function ShiftToggle({
  value,
  onChange,
  disabled = false,
}: {
  value: Shift;
  onChange: (v: Shift) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 rounded-md border bg-background p-1">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange("day")}
        className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1.5 text-xs font-medium ${value === "day" ? "bg-warning/20 text-warning-foreground" : "text-muted-foreground"}`}
      >
        <Sun className="h-3.5 w-3.5" /> Ngày
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange("night")}
        className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1.5 text-xs font-medium ${value === "night" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
      >
        <Moon className="h-3.5 w-3.5" /> Đêm
      </button>
    </div>
  );
}

/* ─────────────── ATTENDANCE SETTINGS DIALOG ─────────────── */

function AttendanceSettingsDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const { user } = useAuth();
  const [factories, setFactories] = useState<FactoryRecord[]>([]);
  const [form, setForm] = useState({
    employee_code: "",
    company: "",
    attendance_cutoff_day: 0,
    lcb: 0,
    chuyen_can: 0,
    doi_song: 0,
    tham_nien: 0,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && user) {
      setForm({
        employee_code: user.employee_code || "",
        company: user.company || "",
        attendance_cutoff_day: user.attendance_cutoff_day || 0,
        lcb: user.lcb ?? 0,
        chuyen_can: user.chuyen_can ?? 0,
        doi_song: user.doi_song ?? 0,
        tham_nien: user.tham_nien ?? 0,
      });
    }
  }, [open, user]);
  useEffect(() => {
    if (open) fetchFactories().then(setFactories).catch(() => setFactories([]));
  }, [open]);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const cutoff = form.attendance_cutoff_day;
      await pb.collection("users").update(user.id, {
        employee_code: form.employee_code.trim(),
        attendance_cutoff_day: cutoff >= 1 && cutoff <= 31 ? cutoff : null,
        lcb: Number(form.lcb) || 0,
        chuyen_can: Number(form.chuyen_can) || 0,
        doi_song: Number(form.doi_song) || 0,
        tham_nien: Number(form.tham_nien) || 0,
      });
      await onSaved();
      toast.success("Đã lưu cài đặt");
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || "Lỗi lưu cài đặt");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveOverlay
      open={open}
      onOpenChange={onOpenChange}
      title="Cài đặt chấm công"
      description="Các thông số phục vụ tính lương tạm tính khi tự chấm công."
      presentation="full"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1"><Label className="text-xs">Mã nhân viên</Label><Input value={form.employee_code} onChange={(e) => setForm({ ...form, employee_code: e.target.value })} placeholder="Ví dụ: NV001" /></div>
        </div>
        <SettingsNumberField
          label="Ngày chốt công (1–31, để trống = theo tháng dương lịch)"
          value={form.attendance_cutoff_day || ""}
          onChange={(v) => setForm({ ...form, attendance_cutoff_day: v })}
          min={0}
          max={31}
          placeholder="Để trống"
        />

        <SettingsMoneyField
          label="LCB (Lương cơ bản)"
          value={form.lcb}
          onChange={(v) => setForm({ ...form, lcb: v })}
        />
        <SettingsMoneyField
          label="Chuyên cần"
          value={form.chuyen_can}
          onChange={(v) => setForm({ ...form, chuyen_can: v })}
        />
        <SettingsMoneyField
          label="Đời sống"
          value={form.doi_song}
          onChange={(v) => setForm({ ...form, doi_song: v })}
        />
        <SettingsMoneyField
          label="Thâm niên"
          value={form.tham_nien}
          onChange={(v) => setForm({ ...form, tham_nien: v })}
        />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Đóng
          </Button>
          <Button type="submit" disabled={saving}>
            <Save className="h-4 w-4" /> {saving ? "Đang lưu..." : "Lưu cài đặt"}
          </Button>
        </DialogFooter>
      </form>
    </ResponsiveOverlay>
  );
}

function SettingsNumberField({
  label,
  value,
  onChange,
  min,
  max,
  placeholder,
}: {
  label: string;
  value: number | string;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input
        type="number"
        inputMode="numeric"
        step="1"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        placeholder={placeholder}
      />
    </div>
  );
}

function SettingsMoneyField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(() =>
    Number.isFinite(value) ? new Intl.NumberFormat("vi-VN").format(value) : "",
  );
  useEffect(() => {
    const formatted = Number.isFinite(value) ? new Intl.NumberFormat("vi-VN").format(value) : "";
    const currentDigits = text.replace(/\D/g, "");
    if (currentDigits !== String(value)) setText(formatted);
  }, [text, value]);
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input
        inputMode="numeric"
        value={text}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "");
          const n = digits ? Number(digits) : 0;
          setText(digits ? new Intl.NumberFormat("vi-VN").format(n) : "");
          onChange(n);
        }}
      />
    </div>
  );
}

function RateCell({
  label,
  hours,
  suffix = "h",
  className = "",
}: {
  label: string;
  hours: number;
  suffix?: string;
  className?: string;
}) {
  return (
    <div
      className={`worker-attendance-rate-cell rounded-xl border border-border/80 bg-background p-2.5 text-center shadow-sm ${className}`}
    >
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold">
        {suffix === "₫" ? formatVND(hours) : `${hours}${suffix}`}
      </div>
    </div>
  );
}
