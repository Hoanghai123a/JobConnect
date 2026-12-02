import { getPBUpstream } from "./pocketbase-config";
import { publicPbFetch, readPublicJson } from "./public-pb-server";
import {
  addDateKey,
  buildMonthDateKeys,
  hasLeaveReport,
  isValidDateKey,
  todayDateKey,
} from "./leave-report-utils";
import type { LeaveReportHistory } from "./leave-report-utils";

type AuthUser = {
  id: string;
  role?: string;
  full_name?: string;
  username?: string;
  phone?: string;
};

type AttendanceRecord = {
  id: string;
  date: string;
  shift?: string;
  is_holiday?: boolean;
  hc_hours?: number;
  ot_hours?: number;
  attendance_type?: string;
};

function escapePb(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function bearerToken(request: Request) {
  return /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "")?.[1] || "";
}

function errorResponse(message: string, status = 400, code?: string) {
  return Response.json({ message, ...(code ? { code } : {}) }, { status });
}

async function authenticate(request: Request) {
  const token = bearerToken(request);
  if (!token) return null;
  const response = await fetch(`${getPBUpstream()}/api/collections/users/auth-refresh`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "ngrok-skip-browser-warning": "true" },
  });
  const body = await readPublicJson(response);
  const user = body?.record as AuthUser | undefined;
  return response.ok && user?.id ? { token, user } : null;
}

async function getCurrentHistory(userId: string, token: string) {
  const query = new URLSearchParams({
    page: "1",
    perPage: "50",
    filter: `user="${escapePb(userId)}"`,
    sort: "-join_date,-created",
    expand: "factory",
  });
  const response = await publicPbFetch(
    `/api/collections/employment_histories/records?${query}`,
    {},
    token,
  );
  const body = await readPublicJson(response);
  if (!response.ok) throw new Error(body?.message || "Không tải được lịch sử đi làm.");
  const histories = (body?.items || []) as LeaveReportHistory[];
  const today = todayDateKey();
  return (
    histories.find((history) => !history.leave_date || history.leave_date.slice(0, 10) >= today) ||
    null
  );
}

async function getAttendanceRows(userId: string, start: string, end: string, token: string) {
  const query = new URLSearchParams({
    page: "1",
    perPage: "100",
    filter: `user="${escapePb(userId)}" && date>="${start}" && date<"${addDateKey(end, 1)}"`,
  });
  const response = await publicPbFetch(`/api/collections/attendance/records?${query}`, {}, token);
  const body = await readPublicJson(response);
  if (!response.ok) throw new Error(body?.message || "Không tải được dữ liệu chấm công.");
  return (body?.items || []) as AttendanceRecord[];
}

export async function handleLeaveReport(request: Request) {
  const auth = await authenticate(request);
  if (!auth) return errorResponse("Phiên đăng nhập không hợp lệ.", 401, "UNAUTHORIZED");
  if (auth.user.role && auth.user.role !== "user") {
    return errorResponse(
      "Chức năng này chỉ dành cho tài khoản người lao động.",
      403,
      "ROLE_FORBIDDEN",
    );
  }

  const body = await request.json().catch(() => null);
  const leaveDate = typeof body?.leaveDate === "string" ? body.leaveDate.trim() : "";
  if (!isValidDateKey(leaveDate))
    return errorResponse("Ngày nghỉ không hợp lệ.", 400, "INVALID_DATE");

  try {
    const history = await getCurrentHistory(auth.user.id, auth.token);
    if (!history) {
      return errorResponse("Không tìm thấy lịch sử nhà máy đang làm.", 409, "NO_ACTIVE_EMPLOYMENT");
    }
    if (hasLeaveReport(history)) {
      return errorResponse(
        "Bạn đã gửi thông báo nghỉ việc cho nhà máy hiện tại.",
        409,
        "ALREADY_REPORTED",
      );
    }
    if (history.join_date && leaveDate < history.join_date.slice(0, 10)) {
      return errorResponse("Ngày nghỉ không thể trước ngày vào làm.", 400, "DATE_BEFORE_JOIN");
    }

    const dateKeys = buildMonthDateKeys(leaveDate);
    const existingRows = await getAttendanceRows(
      auth.user.id,
      leaveDate,
      dateKeys[dateKeys.length - 1],
      auth.token,
    );
    const rowsByDate = new Map(existingRows.map((row) => [row.date.slice(0, 10), row]));
    const reportedAt = new Date().toISOString();
    const status = leaveDate <= todayDateKey() ? "left" : "working";
    const after = {
      leave_date: leaveDate,
      leave_reported_at: reportedAt,
      status,
      user: auth.user.id,
      phone: auth.user.phone || "",
      full_name: auth.user.full_name || auth.user.username || "",
      factory: history.expand?.factory?.name || history.factory || "",
    };

    const requests = [
      {
        method: "PATCH",
        url: `/api/collections/employment_histories/records/${encodeURIComponent(history.id)}`,
        headers: {},
        body: { leave_date: leaveDate, leave_reported_at: reportedAt, status },
      },
      ...dateKeys.map((date) => {
        const existing = rowsByDate.get(date);
        const row = {
          user: auth.user.id,
          date,
          shift: "day",
          is_holiday: false,
          hc_hours: 0,
          ot_hours: 0,
          attendance_type: "off",
        };
        return existing
          ? {
              method: "PATCH",
              url: `/api/collections/attendance/records/${encodeURIComponent(existing.id)}`,
              headers: {},
              body: row,
            }
          : { method: "POST", url: "/api/collections/attendance/records", headers: {}, body: row };
      }),
      {
        method: "POST",
        url: "/api/collections/staff_action_logs/records",
        headers: {},
        body: {
          actor: auth.user.id,
          actor_role_snapshot: auth.user.role || "user",
          target_user: auth.user.id,
          target_collection: "employment_histories",
          target_record: history.id,
          action: "report_leave",
          before: history,
          after,
          note: `User báo nghỉ việc tại ${after.factory || "nhà máy hiện tại"} từ ngày ${leaveDate}`,
        },
      },
    ];

    const formData = new FormData();
    formData.append("@jsonPayload", JSON.stringify({ requests }));
    const response = await publicPbFetch(
      "/api/batch",
      { method: "POST", body: formData },
      auth.token,
    );
    const result = await readPublicJson(response);
    if (!response.ok)
      throw new Error(result?.message || "PocketBase không thể lưu thông báo nghỉ việc.");

    return Response.json({
      history: { ...history, leave_date: leaveDate, leave_reported_at: reportedAt, status },
      attendanceCount: dateKeys.length,
    });
  } catch (error) {
    return errorResponse(
      error instanceof Error ? error.message : "Không thể gửi thông báo nghỉ việc.",
      502,
      "LEAVE_REPORT_FAILED",
    );
  }
}
