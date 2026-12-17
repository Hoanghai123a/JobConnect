export type LeaveReportHistory = {
  id: string;
  user: string;
  factory?: string;
  company?: string;
  employee_code?: string;
  join_date?: string;
  leave_date?: string;
  leave_reported_at?: string;
  status?: "working" | "left";
  expand?: {
    factory?: { id: string; name?: string; code?: string };
  };
};

export function isValidDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function addDateKey(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function buildMonthDateKeys(start: string) {
  if (!isValidDateKey(start)) return [];
  const [year, month] = start.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const result: string[] = [];
  for (let day = Number(start.slice(8, 10)); day <= last; day += 1) {
    result.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  return result;
}

export function todayDateKey() {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

export function isEmploymentActive(history: Pick<LeaveReportHistory, "leave_date">) {
  return !history.leave_date || history.leave_date.slice(0, 10) >= todayDateKey();
}

export function hasLeaveReport(history: Pick<LeaveReportHistory, "leave_reported_at">) {
  return Boolean(history.leave_reported_at);
}

export function sortLeaveReports<T extends { leave_date?: string; leave_reported_at?: string }>(
  rows: T[],
) {
  return [...rows].sort(
    (a, b) =>
      String(b.leave_date || "").localeCompare(String(a.leave_date || "")) ||
      String(b.leave_reported_at || "").localeCompare(String(a.leave_reported_at || "")),
  );
}
