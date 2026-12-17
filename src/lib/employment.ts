import { pb } from "./pocketbase";

/**
 * Stub file for employment - most functionality removed
 * Only keeping minimal types and functions for compatibility
 */

export type EmploymentStatus = "working" | "left";

export interface EmploymentHistoryRecord {
  id: string;
  user: string;
  factory?: string;
  employee_code?: string;
  join_date?: string;
  leave_date?: string;
  recruiter_staff?: string;
  recruiter_partner?: string;
  expand?: {
    factory?: {
      id: string;
      name?: string;
      code?: string;
    };
  };
}

/**
 * Stub: Always returns null (no active employment)
 */
export async function findActiveEmploymentByUser(
  userId: string,
): Promise<EmploymentHistoryRecord | null> {
  const rows = await fetchEmploymentHistories([userId]);
  return getCurrentEmploymentHistory(rows);
}

/**
 * Stub: Does nothing, returns null
 */
export async function createEmploymentHistory(data: any): Promise<EmploymentHistoryRecord | null> {
  // No-op stub
  return null;
}

/**
 * Stub: Returns empty array
 */
export async function fetchEmploymentHistories(
  userIds: string[] = [],
): Promise<EmploymentHistoryRecord[]> {
  const filter = userIds.length ? userIds.map((id) => `user="${id}"`).join(" || ") : "";
  return (await pb.collection("employment_histories").getFullList<EmploymentHistoryRecord>({
    filter,
    sort: "-join_date,-created",
    expand: "factory",
  })) as EmploymentHistoryRecord[];
}

/**
 * Stub: Returns empty array
 */
export async function getStaleWorkingEmploymentHistories(): Promise<EmploymentHistoryRecord[]> {
  return [];
}

/**
 * Stub: Just updates user directly without cache
 */
export async function updateUserAndCache(userId: string, data: any) {
  return pb.collection("users").update(userId, data);
}

/**
 * Stub: Does nothing
 */
export async function updateEmploymentHistory(historyId: string, data: any) {
  // No-op stub
  return null;
}

/**
 * Stub: Always returns "left"
 */
export function deriveEmploymentStatus(record: EmploymentHistoryRecord): EmploymentStatus {
  return "left";
}

/**
 * Stub: Returns null
 */
export function getLatestEmploymentHistory(
  histories: EmploymentHistoryRecord[],
): EmploymentHistoryRecord | null {
  return [...histories].sort((a, b) => (b.join_date || "").localeCompare(a.join_date || ""))[0] || null;
}

/**
 * Stub: Returns null
 */
export function getCurrentEmploymentHistory(
  histories: EmploymentHistoryRecord[],
): EmploymentHistoryRecord | null {
  const today = new Date().toISOString().slice(0, 10);
  return histories.find((row) => (!row.join_date || row.join_date <= today) && (!row.leave_date || row.leave_date >= today)) || getLatestEmploymentHistory(histories);
}

/**
 * Stub: Returns null
 */
export function getEmploymentHistoryAtDate(
  histories: EmploymentHistoryRecord[],
  date: string | Date,
): EmploymentHistoryRecord | null {
  const value = typeof date === "string" ? date.slice(0, 10) : date.toISOString().slice(0, 10);
  return histories.find((row) => (!row.join_date || row.join_date.slice(0, 10) <= value) && (!row.leave_date || row.leave_date.slice(0, 10) >= value)) || null;
}

/**
 * Stub: Always returns false
 */
export function isCurrentlyWorking(employment: EmploymentHistoryRecord): boolean {
  return getCurrentEmploymentHistory([employment])?.id === employment.id;
}
