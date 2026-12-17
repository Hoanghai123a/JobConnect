import { pb } from "./pocketbase";
import type { LeaveReportHistory } from "./leave-report-utils";
export type AttendancePeriod = LeaveReportHistory & {
  factory: string;
  join_date: string;
  lcb: number;
  chuyen_can: number;
  doi_song: number;
  tham_nien: number;
  attendance_cutoff_day: number;
};
export async function fetchAttendancePeriods(userId: string) {
  return pb.collection("attendance_periods").getFullList<AttendancePeriod>({
    filter: pb.filter("user = {:user}", { user: userId }), sort: "-join_date",
  });
}
