import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/date-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ResponsiveOverlay } from "@/components/layout/ResponsiveOverlay";
import { fetchFactories, type FactoryRecord } from "@/lib/factories";
import { useAuth } from "@/lib/auth";
import { pb } from "@/lib/pocketbase";
import { toast } from "@/lib/toast";
import { todayDateKey } from "@/lib/leave-report";
import type { AttendancePeriod } from "@/lib/attendance-periods";

export function AttendancePeriodPicker({ periods, selectedId, loading, onSelect, onCreated }: {
  periods: AttendancePeriod[]; selectedId: string; loading: boolean;
  onSelect: (id: string) => void; onCreated: (id: string) => Promise<void>;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [factories, setFactories] = useState<FactoryRecord[]>([]);
  const [factoryId, setFactoryId] = useState("");
  const [joinDate, setJoinDate] = useState(todayDateKey());
  const [editingPeriod, setEditingPeriod] = useState<AttendancePeriod | null>(null);
  const [saving, setSaving] = useState(false);
  const active = periods.find((period) => !period.leave_date);
  const lastEnd = periods.map((p) => (p.leave_date || "").slice(0, 10)).sort().at(-1);
  useEffect(() => {
    if (open) fetchFactories().then(setFactories).catch(toast.error);
  }, [open]);
  const start = async () => {
    const factory = factories.find((f) => f.id === factoryId);
    if (!factory || !user || saving) return;
    setSaving(true);
    try {
      const record = await pb.collection("attendance_periods").create({
        user: user.id, factory: factory.id, company: factory.name, join_date: joinDate,
        employee_code: user.employee_code || "",
        lcb: user.lcb || 0, chuyen_can: user.chuyen_can || 0,
        doi_song: user.doi_song || 0, tham_nien: user.tham_nien || 0,
        attendance_cutoff_day: user.attendance_cutoff_day || 0,
      });
      await onCreated(record.id);
      setOpen(false);
      toast.success("Đã mở bảng chấm công mới");
    } catch (error) { toast.error(error); }
    finally { setSaving(false); }
  };
  const saveJoinDate = async () => {
    if (!editingPeriod || !joinDate || saving) return;
    const normalizedDate = joinDate.slice(0, 10);
    const duplicated = periods.find((period) =>
      period.id !== editingPeriod.id &&
      period.factory !== editingPeriod.factory &&
      period.join_date.slice(0, 7) === normalizedDate.slice(0, 7) &&
      period.join_date.slice(0, 10) === normalizedDate,
    );
    if (duplicated) {
      toast.error(`Ngày vào này đã trùng nhà máy ${duplicated.company} trong tháng.`);
      return;
    }
    setSaving(true);
    try {
      await pb.collection("attendance_periods").update(editingPeriod.id, { join_date: normalizedDate });
      setEditingPeriod(null);
      setOpen(false);
      await onCreated(editingPeriod.id);
      toast.success("Đã cập nhật ngày vào");
    } catch (error) { toast.error(error); }
    finally { setSaving(false); }
  };
  return <div className="space-y-3 rounded-xl border bg-card p-3">
    <Label>Bảng chấm công theo nhà máy</Label>
    <Select value={selectedId || "legacy"} onValueChange={(id) => onSelect(id === "legacy" ? "" : id)} disabled={loading}>
      <SelectTrigger><SelectValue placeholder="Chọn bảng chấm công" /></SelectTrigger>
      <SelectContent>
        {periods.map((p) => <SelectItem key={p.id} value={p.id}>
          {p.company} · {p.join_date.slice(0, 10)} · {p.leave_date ? "Đã nghỉ" : "Đang làm"}
        </SelectItem>)}
        <SelectItem value="legacy">Dữ liệu cũ chưa phân nhà máy (chỉ xem)</SelectItem>
      </SelectContent>
    </Select>
    {!active && <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Bạn chưa có nhà máy đang làm. Mở bảng mới để tiếp tục chấm công.</p>
      <Button className="w-full" disabled={loading} onClick={() => {
        setEditingPeriod(null);
        setFactoryId(""); setJoinDate(lastEnd && lastEnd > todayDateKey() ? lastEnd : todayDateKey()); setOpen(true);
      }}>Bắt đầu ở nhà máy mới</Button>
    </div>}
    {selectedId && periods.find((period) => period.id === selectedId) && (
      <Button variant="outline" className="w-full" onClick={() => {
        const period = periods.find((item) => item.id === selectedId)!;
        setEditingPeriod(period);
        setJoinDate(period.join_date.slice(0, 10));
        setOpen(true);
      }}>Sửa ngày vào bảng đang chọn</Button>
    )}
    <ResponsiveOverlay open={open} onOpenChange={(value) => { setOpen(value); if (!value) setEditingPeriod(null); }} title={editingPeriod ? "Sửa ngày vào" : "Bắt đầu ở nhà máy mới"}
      description={editingPeriod ? "Ngày vào không được trùng ngày vào của nhà máy khác trong cùng tháng." : "Mỗi thời điểm chỉ làm tại một nhà máy. Ngày bắt đầu phải từ ngày nghỉ của đợt trước."}
      footer={editingPeriod
        ? <Button disabled={saving || !joinDate} onClick={saveJoinDate}>{saving ? "Đang lưu..." : "Lưu ngày vào"}</Button>
        : <Button disabled={saving || !factoryId || !joinDate} onClick={start}>{saving ? "Đang lưu..." : "Mở bảng chấm công"}</Button>}>
      <div className="space-y-4">
        {!editingPeriod && <div className="space-y-2"><Label>Nhà máy</Label>
          <Select value={factoryId} onValueChange={setFactoryId}><SelectTrigger><SelectValue placeholder="Chọn nhà máy" /></SelectTrigger>
            <SelectContent>{factories.filter((f) => f.status !== "inactive").map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        <div className="space-y-2"><Label>{editingPeriod ? "Ngày vào mới" : "Ngày bắt đầu"}</Label><DateInput value={joinDate} onChange={setJoinDate} min={editingPeriod ? undefined : (lastEnd || undefined)} /></div>
        <p className="text-xs text-muted-foreground">{editingPeriod ? "Ngày vào không được trùng ngày vào của nhà máy khác trong cùng tháng." : "Mức lương và phụ cấp trong cài đặt hiện tại sẽ được lưu riêng cho bảng mới."}</p>
      </div>
    </ResponsiveOverlay>
  </div>;
}
