import { pb } from "./pocketbase";
import { isEmploymentActive } from "./leave-report-utils";
import type { LeaveReportHistory } from "./leave-report-utils";

export {
  addDateKey,
  buildMonthDateKeys,
  hasLeaveReport,
  isValidDateKey,
  sortLeaveReports,
  todayDateKey,
} from "./leave-report-utils";
export type { LeaveReportHistory } from "./leave-report-utils";

export async function fetchCurrentEmployment(userId: string) {
  const result = await pb.collection("employment_histories").getList<LeaveReportHistory>(1, 50, {
    filter: `user="${userId.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`,
    sort: "-join_date,-created",
    expand: "factory",
  });
  return result.items.find(isEmploymentActive) || null;
}

export async function submitLeaveReport(leaveDate: string) {
  const token = pb.authStore.token;
  if (!token) throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");

  const response = await fetch("/api/leave-report", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ leaveDate }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || "Không gửi được thông báo nghỉ việc.");
  return body as { history: LeaveReportHistory; attendanceCount: number };
}
