import { getPBUpstream } from "./pocketbase-config";
import { publicPbFetch, readPublicJson } from "./public-pb-server";
import {
  isValidDateKey,
} from "./leave-report-utils";

type AuthUser = {
  id: string;
  role?: string;
  full_name?: string;
  username?: string;
  phone?: string;
  company?: string;
  employee_code?: string;
  leave_date?: string;
  leave_reported_at?: string;
};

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
    const periodId = typeof body?.periodId === "string" ? body.periodId : "";
    if (!periodId) return errorResponse("Vui lòng chọn đợt làm việc đang mở.", 400);
    const response = await publicPbFetch(
      `/api/collections/attendance_periods/records/${encodeURIComponent(periodId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leave_date: leaveDate, leave_reported_at: new Date().toISOString() }),
      },
      auth.token,
    );
    const result = await readPublicJson(response);
    if (!response.ok) {
      throw new Error("Không đóng được bảng công. Kiểm tra ngày nghỉ, ngày công từ ngày nghỉ trở đi hoặc bảng đã đóng.");
    }
    return Response.json({ history: result, attendanceCount: 0 });
  } catch (error) {
    return errorResponse(
      error instanceof Error ? error.message : "Không thể gửi thông báo nghỉ việc.",
      502,
      "LEAVE_REPORT_FAILED",
    );
  }
}
