import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, FileDown, Search } from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { DataLoadingState } from "@/components/ui/data-loading-state";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { StatCard } from "@/components/ui/stat-card";
import { StatusChip } from "@/components/ui/status-chip";
import { pb, type UserRecord } from "@/lib/pocketbase";
import { exportToExcel, formatDateOnly } from "@/lib/excel";
import { toast } from "@/lib/toast";
import { sortLeaveReports, todayDateKey, type LeaveReportHistory } from "@/lib/leave-report";

export const Route = createFileRoute("/_authenticated/admin/leave-reports")({
  beforeLoad: () => {
    const currentUser = pb.authStore.record as UserRecord | null;
    if (!currentUser || currentUser.role !== "admin") throw redirect({ to: "/" });
  },
  component: LeaveReportsPage,
});

type LeaveReportRow = LeaveReportHistory & {
  expand?: LeaveReportHistory["expand"] & { user?: UserRecord };
};

function formatDateTime(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("vi-VN");
}

function LeaveReportsPage() {
  const [rows, setRows] = useState<LeaveReportRow[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    pb.collection("employment_histories")
      .getFullList<LeaveReportRow>({
        filter: 'leave_reported_at != ""',
        sort: "-leave_date,-leave_reported_at",
        expand: "user,factory",
      })
      .then((items) => {
        if (alive) setRows(sortLeaveReports(items));
      })
      .catch((error) => {
        if (alive) toast.error(error);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("vi");
    if (!query) return rows;
    return rows.filter((row) => {
      const user = row.expand?.user;
      const factory = row.expand?.factory;
      return [
        user?.full_name,
        user?.username,
        user?.phone,
        row.employee_code,
        factory?.name,
        row.leave_date,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLocaleLowerCase("vi").includes(query));
    });
  }, [rows, search]);

  const exportReports = () => {
    const exportRows = filtered.map((row) => ({
      "Họ tên": row.expand?.user?.full_name || row.expand?.user?.username || "",
      "Số điện thoại": row.expand?.user?.phone || "",
      "Mã nhân viên": row.employee_code || row.expand?.user?.employee_code || "",
      "Nhà máy": row.expand?.factory?.name || "",
      "Ngày nghỉ chính thức": row.leave_date ? formatDateOnly(row.leave_date) : "",
      "Thời gian thông báo": formatDateTime(row.leave_reported_at),
      "Trạng thái":
        row.leave_date && row.leave_date.slice(0, 10) > todayDateKey() ? "Đã báo trước" : "Đã nghỉ",
    }));
    exportToExcel(
      `danh_sach_bao_nghi_viec_${Date.now()}`,
      { "Báo nghỉ việc": exportRows },
      { "Báo nghỉ việc": ["Ngày nghỉ chính thức"] },
    );
  };

  return (
    <PageContainer
      title="Báo nghỉ việc"
      subtitle="Danh sách user đã gửi thông báo nghỉ tại nhà máy"
      right={
        <button
          type="button"
          onClick={exportReports}
          disabled={loading || filtered.length === 0}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:bg-muted disabled:opacity-50"
          aria-label="Xuất danh sách báo nghỉ việc ra Excel"
        >
          <FileDown className="h-4 w-4" />
        </button>
      }
    >
      <StatCard label="Tổng báo nghỉ" value={filtered.length} icon={ClipboardList} tone="warning" />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Tìm theo tên, SĐT, mã nhân viên, nhà máy..."
          className="rounded-full pl-9"
        />
      </div>

      {loading ? (
        <DataLoadingState variant="list" label="Đang tải danh sách báo nghỉ..." rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="Chưa có thông báo nghỉ việc"
          description={
            search
              ? "Không có kết quả phù hợp."
              : "Khi user báo nghỉ, danh sách sẽ hiển thị tại đây."
          }
        />
      ) : (
        <div className="space-y-2">
          {filtered.map((row) => {
            const user = row.expand?.user;
            const factory = row.expand?.factory;
            const future = Boolean(row.leave_date && row.leave_date.slice(0, 10) > todayDateKey());
            return (
              <div key={row.id} className="list-card space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">
                      {user?.full_name || user?.username || "Chưa có tên"}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      SĐT: {user?.phone || "—"} · {factory?.name || "Chưa rõ nhà máy"}
                    </div>
                  </div>
                  <StatusChip tone={future ? "warning" : "danger"}>
                    {future ? "Đã báo trước" : "Đã nghỉ"}
                  </StatusChip>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-muted/50 p-2">
                    <div className="text-muted-foreground">Ngày nghỉ</div>
                    <div className="mt-0.5 font-semibold">{formatDateOnly(row.leave_date)}</div>
                  </div>
                  <div className="rounded-lg bg-muted/50 p-2">
                    <div className="text-muted-foreground">Thời gian thông báo</div>
                    <div className="mt-0.5 font-semibold">
                      {formatDateTime(row.leave_reported_at)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PageContainer>
  );
}
