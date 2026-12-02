import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMonthDateKeys,
  hasLeaveReport,
  isValidDateKey,
  sortLeaveReports,
} from "./leave-report-utils.ts";

test("kiểm tra ngày nghỉ theo lịch thực tế", () => {
  assert.equal(isValidDateKey("2026-02-28"), true);
  assert.equal(isValidDateKey("2026-02-29"), false);
  assert.equal(isValidDateKey("2026-2-01"), false);
});

test("sinh các ngày từ ngày nghỉ đến hết tháng", () => {
  assert.deepEqual(buildMonthDateKeys("2026-02-27"), ["2026-02-27", "2026-02-28"]);
  assert.equal(buildMonthDateKeys("2026-04-30").length, 1);
});

test("sắp xếp báo nghỉ theo ngày nghỉ, sau đó theo thời gian thông báo", () => {
  const rows = [
    { leave_date: "2026-10-02", leave_reported_at: "2026-09-01T09:00:00Z" },
    { leave_date: "2026-10-20", leave_reported_at: "2026-09-02T09:00:00Z" },
    { leave_date: "2026-10-20", leave_reported_at: "2026-09-03T09:00:00Z" },
  ];
  assert.deepEqual(sortLeaveReports(rows), [rows[2], rows[1], rows[0]]);
});

test("không cho gửi lại khi lịch sử đã có thời gian thông báo", () => {
  assert.equal(hasLeaveReport({ leave_reported_at: "2026-10-31T09:00:00Z" }), true);
  assert.equal(hasLeaveReport({ leave_reported_at: "" }), false);
});
