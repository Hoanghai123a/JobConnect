import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { pb, dataUrlToFile, fileUrl, type UserRecord } from "@/lib/pocketbase";
import { useAppSettings } from "@/lib/app-settings";
import { useDebouncedSearch } from "@/hooks/use-debounced-search";
import { createStaffActionLog } from "@/lib/staff-log";
import { formatMoneyInput, parseMoneyInput } from "@/lib/money";
import { useQueryClient } from "@tanstack/react-query";
import { AppHeader } from "@/components/layout/BottomNav";
import { PushNotificationSettingsCard } from "@/components/layout/PushNotificationSettingsCard";
import { InstallAppGuideSection } from "@/components/settings/InstallAppGuideSection";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { DataLoadingState } from "@/components/ui/data-loading-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FactoryManagersDialog } from "@/components/factories/FactoryManagersDialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/lib/toast";
import {
  Building2,
  Factory,
  Home,
  Save,
  ImagePlus,
  Pencil,
  Trash2,
  Plus,
  X,
  ShieldCheck,
  Smartphone,
  CalendarDays,
  ChevronDown,
  MapPin,
  Search,
  Ban,
  CircleX,
  Coins,
  Gift,
  Users2,
  Trophy,
  Activity,
  Gamepad2,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  beforeLoad: () => {
    const u = pb.authStore.record as any;
    if (!u || u.role !== "admin") throw redirect({ to: "/" });
  },
  component: AdminSettingsPage,
});

function AdminSettingsPage() {
  return (
    <div>
      <AppHeader title="Cài đặt hệ thống" back />
      <div className="p-4">
        <PushNotificationSettingsCard />
        <Tabs defaultValue="company" className="w-full">
          <TabsList className="grid w-full grid-cols-4 rounded-2xl">
            <TabsTrigger value="company" className="rounded-xl text-xs">
              <Building2 className="mr-1 h-4 w-4" /> Công ty
            </TabsTrigger>
            <TabsTrigger value="factories" className="rounded-xl text-xs">
              <Factory className="mr-1 h-4 w-4" /> Nhà máy
            </TabsTrigger>
            <TabsTrigger value="games" className="rounded-xl text-xs">
              <Gamepad2 className="mr-1 h-4 w-4" /> Trò chơi
            </TabsTrigger>
            <TabsTrigger value="app" className="rounded-xl text-xs">
              <Smartphone className="mr-1 h-4 w-4" /> Cài App
            </TabsTrigger>
          </TabsList>
          <TabsContent value="company" className="mt-4">
            <CompanyTab />
          </TabsContent>
          <TabsContent value="factories" className="mt-4">
            <FactoriesTab />
          </TabsContent>
          <TabsContent value="games" className="mt-4">
            <GamesTab />
          </TabsContent>
          <TabsContent value="app" className="mt-4">
            <InstallAppGuideSection />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

/* ───────── COMPANY ───────── */

function CompanyTab() {
  const { data: settings, logoUrl, refetch } = useAppSettings();
  const qc = useQueryClient();
  const [form, setForm] = useState<any>({});
  const [logoPreview, setLogoPreview] = useState<string>("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [installGuideFiles, setInstallGuideFiles] = useState<File[]>([]);
  const [removedInstallGuideImages, setRemovedInstallGuideImages] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const installGuideImages = Array.isArray(settings.install_guide_images)
    ? settings.install_guide_images
    : [];

  useEffect(() => {
    setForm({
      company_name: settings.company_name || "",
      slogan: settings.slogan || "",
      address: settings.address || "",
      hotline: settings.hotline || "",
      email: settings.email || "",
      about: settings.about || "",
      advance_limit: settings.advance_limit || 0,
      advance_rules: settings.advance_rules || "",
      staff_employment_factory_scope: settings.staff_employment_factory_scope || "assigned",
      global_past_attendance_days:
        settings.global_past_attendance_days == null
          ? ""
          : String(settings.global_past_attendance_days),
    });
    setLogoPreview(logoUrl);
  }, [logoUrl, settings]);

  const onPickLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const url = r.result as string;
      setLogoPreview(url);
      setLogoFile(dataUrlToFile(url, f.name || "logo.png"));
    };
    r.readAsDataURL(f);
  };

  const onPickInstallGuideImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setInstallGuideFiles((prev) => [...prev, ...files]);
    e.target.value = "";
  };

  const save = async () => {
    setSaving(true);
    try {
      const { saveAppSetting } = await import("@/lib/app-settings");

      // Lưu từng setting riêng lẻ
      const savePromises: Promise<void>[] = [];

      // Lưu các trường text
      for (const [key, value] of Object.entries(form)) {
        if (key === "install_guide_images") continue;

        if (key === "global_past_attendance_days") {
          const textValue = String(value ?? "").trim();
          if (textValue && (!/^\d+$/.test(textValue) || !Number.isSafeInteger(Number(textValue)))) {
            toast.error("Số ngày chấm công cũ phải là số nguyên không âm");
            setSaving(false);
            return;
          }
          savePromises.push(saveAppSetting(key, textValue ? Number(textValue) : ""));
          continue;
        }

        if (key === "advance_limit") {
          const parsed = parseMoneyInput(value as string);
          savePromises.push(saveAppSetting(key, parsed));
        } else if (value !== undefined && value !== null) {
          savePromises.push(saveAppSetting(key, value));
        }
      }

      // Lưu logo nếu có
      if (logoFile) {
        savePromises.push(saveAppSetting("logo", "", logoFile));
      }

      // Xử lý install_guide_images
      if (installGuideFiles.length > 0 || removedInstallGuideImages.length > 0) {
        // Lấy record hiện có của install_guide_images
        const existing = await pb.collection("app_settings").getFullList({
          filter: `key = "install_guide_images"`,
        });

        const fd = new FormData();
        fd.append("key", "install_guide_images");
        fd.append("value", "[]");
        fd.append("data_type", "json");

        for (const rm of removedInstallGuideImages) {
          fd.append("install_guide_images-", rm);
        }
        for (const f of installGuideFiles) {
          fd.append("install_guide_images", f);
        }

        if (existing.length > 0) {
          savePromises.push(pb.collection("app_settings").update(existing[0].id, fd));
        } else {
          savePromises.push(pb.collection("app_settings").create(fd));
        }
      }

      await Promise.all(savePromises);

      toast.success("Đã lưu thông tin công ty");
      qc.invalidateQueries({ queryKey: ["app_settings"] });
      refetch();
      setInstallGuideFiles([]);
      setRemovedInstallGuideImages([]);
    } catch (e: any) {
      console.error("Save error:", e);
      toast.error(e?.message || "Lỗi lưu");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-4 rounded-2xl border-border/60 p-4 shadow-soft">
      <div className="flex items-center gap-4">
        <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl border bg-muted">
          {logoPreview ? (
            <img src={logoPreview} alt="logo" className="logo-fit" />
          ) : (
            <Building2 className="h-8 w-8 text-muted-foreground" />
          )}
        </div>
        <label className="cursor-pointer">
          <input type="file" accept="image/*" hidden onChange={onPickLogo} />
          <span className="inline-flex items-center gap-1.5 rounded-xl border bg-card px-3 py-2 text-xs font-medium shadow-soft hover:bg-muted">
            <ImagePlus className="h-4 w-4" /> Đổi logo
          </span>
        </label>
      </div>

      <Field
        label="Tên công ty"
        value={form.company_name}
        onChange={(v) => setForm({ ...form, company_name: v })}
      />
      <Field label="Slogan" value={form.slogan} onChange={(v) => setForm({ ...form, slogan: v })} />
      <Field
        label="Địa chỉ"
        value={form.address}
        onChange={(v) => setForm({ ...form, address: v })}
      />
      <Field
        label="Hotline"
        value={form.hotline}
        onChange={(v) => setForm({ ...form, hotline: v })}
      />
      <Field label="Email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} />
      <div>
        <Label className="text-xs">Nội quy Ứng lương</Label>
        <Textarea
          className="mt-1 rounded-xl"
          rows={5}
          placeholder="Nhập nội quy, điều kiện và lưu ý khi Ứng lương..."
          value={form.advance_rules || ""}
          onChange={(e) => setForm({ ...form, advance_rules: e.target.value })}
        />
      </div>

      <AdvanceBlockedUsersSection />

      <div className="space-y-1">
        <Label className="text-xs">Số ngày được phép chấm công cũ cho toàn bộ người lao động</Label>
        <Input
          className="mt-1 rounded-xl"
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          value={form.global_past_attendance_days ?? ""}
          onChange={(e) => setForm({ ...form, global_past_attendance_days: e.target.value })}
          placeholder="Để trống = không giới hạn"
        />
        <p className="text-[11px] text-muted-foreground">
          Áp dụng đồng nhất cho mọi người lao động. Ví dụ nhập 3 thì chỉ chấm được hôm nay và 3 ngày trước.
        </p>
      </div>

      <div>
        <Label className="text-xs">Giới thiệu</Label>
        <Textarea
          className="mt-1 rounded-xl"
          rows={5}
          value={form.about || ""}
          onChange={(e) => setForm({ ...form, about: e.target.value })}
        />
      </div>

      <div className="space-y-2 rounded-2xl border border-border/60 bg-muted/30 p-3">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-primary" />
          <div>
            <div className="text-xs font-semibold">Hướng dẫn cài app cho iOS</div>
            <div className="text-[11px] text-muted-foreground">
              Tải ảnh step-by-step để hiển thị trong nút "Hướng dẫn".
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {installGuideImages
            .filter((f) => !removedInstallGuideImages.includes(f))
            .map((f) => (
              <div key={f} className="relative">
                <img
                  src={fileUrl(settings, f)}
                  alt=""
                  className="h-20 w-20 rounded-xl object-cover"
                />
                <button
                  type="button"
                  onClick={() => setRemovedInstallGuideImages((prev) => [...prev, f])}
                  className="absolute -right-1 -top-1 rounded-full bg-destructive p-0.5 text-destructive-foreground"
                  aria-label="Xoá ảnh hướng dẫn"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          {installGuideFiles.map((f, i) => (
            <div key={`${f.name}-${i}`} className="relative">
              <img
                src={URL.createObjectURL(f)}
                alt=""
                className="h-20 w-20 rounded-xl object-cover"
              />
              <button
                type="button"
                onClick={() => setInstallGuideFiles((prev) => prev.filter((_, j) => j !== i))}
                className="absolute -right-1 -top-1 rounded-full bg-destructive p-0.5 text-destructive-foreground"
                aria-label="Xoá ảnh mới"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          <label className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-xl border-2 border-dashed bg-white text-muted-foreground">
            <ImagePlus className="h-5 w-5" />
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={onPickInstallGuideImages}
            />
          </label>
        </div>
      </div>

      <Button onClick={save} disabled={saving} className="w-full rounded-xl">
        <Save className="h-4 w-4" /> {saving ? "Đang lưu..." : "Lưu thay đổi"}
      </Button>

    </Card>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <Input
        className="mt-1 rounded-xl"
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/* ───────── ADVANCE BLOCKED USERS ───────── */

function AdvanceBlockedUsersSection() {
  const { data: settings } = useAppSettings();
  const qc = useQueryClient();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearch = useDebouncedSearch(searchQuery);
  const [searchResults, setSearchResults] = useState<UserRecord[]>([]);
  const [searching, setSearching] = useState(false);

  const blockedUserIds = settings?.advance_blocked_users || [];

  useEffect(() => {
    if (!blockedUserIds.length) {
      setUsers([]);
      return;
    }
    let active = true;
    setLoading(true);
    Promise.all(
      blockedUserIds.map((id) =>
        pb
          .collection("users")
          .getOne<UserRecord>(id)
          .catch(() => null),
      ),
    )
      .then((results) => {
        if (active) setUsers(results.filter((u): u is UserRecord => u !== null));
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [blockedUserIds]);

  useEffect(() => {
    if (!debouncedSearch.trim()) {
      setSearchResults([]);
      return;
    }
    let active = true;
    setSearching(true);
    pb.collection("users")
      .getList<UserRecord>(1, 20, {
        filter: `(full_name~"${debouncedSearch}" || phone~"${debouncedSearch}" || email~"${debouncedSearch}") && role!="admin"`,
        sort: "-created",
      })
      .then((res) => {
        if (active) setSearchResults(res.items);
      })
      .catch(() => {})
      .finally(() => active && setSearching(false));
    return () => {
      active = false;
    };
  }, [debouncedSearch]);

  const addBlockedUser = async (userId: string) => {
    if (blockedUserIds.includes(userId)) {
      toast.error("User đã có trong danh sách chặn");
      return;
    }
    setSaving(true);
    try {
      const newList = [...blockedUserIds, userId];
      const saved = settings?.id
        ? await pb.collection("app_settings").update(settings.id, {
            advance_blocked_users: newList,
          })
        : await pb.collection("app_settings").create({
            advance_blocked_users: newList,
          });
      qc.setQueryData(["app_settings"], (current: any) => ({
        ...current,
        ...saved,
      }));
      toast.success("Đã thêm vào danh sách chặn");
      setSearchQuery("");
      setSearchResults([]);
    } catch (error: unknown) {
      toast.error((error as any)?.message || "Lỗi thêm user vào danh sách chặn");
    } finally {
      setSaving(false);
    }
  };

  const removeBlockedUser = async (userId: string) => {
    setSaving(true);
    try {
      const newList = blockedUserIds.filter((id) => id !== userId);
      const saved = await pb.collection("app_settings").update(settings!.id!, {
        advance_blocked_users: newList,
      });
      qc.setQueryData(["app_settings"], (current: any) => ({
        ...current,
        ...saved,
      }));
      toast.success("Đã gỡ khỏi danh sách chặn");
    } catch (error: unknown) {
      toast.error((error as any)?.message || "Lỗi gỡ user khỏi danh sách chặn");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
      <div className="flex items-start gap-2">
        <Ban className="mt-0.5 h-5 w-5 text-amber-600" />
        <div className="flex-1">
          <div className="text-sm font-semibold text-amber-900">
            Danh sách chặn báo ứng ({users.length})
          </div>
          <div className="mt-0.5 text-xs text-amber-700">
            User trong danh sách này không thể tạo yêu cầu ứng lương mới
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-xs text-amber-900">Tìm user để chặn</Label>
        <Input
          placeholder="Tìm theo tên, SĐT, email..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="rounded-xl border-amber-200"
        />
        {searching && <div className="text-xs text-muted-foreground">Đang tìm...</div>}
        {searchResults.length > 0 && (
          <div className="space-y-1 rounded-xl border border-amber-200 bg-white p-2">
            {searchResults
              .filter((u) => !blockedUserIds.includes(u.id))
              .map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between rounded-lg p-2 hover:bg-amber-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{u.full_name || "Không tên"}</div>
                    <div className="text-xs text-muted-foreground">
                      {u.phone || u.email || u.username}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-2 h-7 rounded-lg border-amber-300 text-xs"
                    onClick={() => addBlockedUser(u.id)}
                    disabled={saving}
                  >
                    <Ban className="mr-1 h-3 w-3" /> Chặn
                  </Button>
                </div>
              ))}
          </div>
        )}
      </div>

      {loading && <div className="text-xs text-muted-foreground">Đang tải danh sách...</div>}

      {users.length > 0 && (
        <div className="space-y-1 rounded-xl border border-amber-200 bg-white p-2">
          {users.map((u) => (
            <div
              key={u.id}
              className="flex items-center justify-between rounded-lg bg-amber-50 p-2"
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-amber-900">{u.full_name || "Không tên"}</div>
                <div className="text-xs text-amber-700">{u.phone || u.email || u.username}</div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="ml-2 h-7 rounded-lg text-xs text-amber-700 hover:bg-amber-100 hover:text-amber-900"
                onClick={() => removeBlockedUser(u.id)}
                disabled={saving}
              >
                <CircleX className="mr-1 h-3 w-3" /> Gỡ
              </Button>
            </div>
          ))}
        </div>
      )}

      {!loading && users.length === 0 && (
        <div className="rounded-xl border border-dashed border-amber-300 bg-white p-4 text-center text-xs text-amber-600">
          Chưa có user nào bị chặn báo ứng
        </div>
      )}
    </div>
  );
}

/* ───────── FACTORIES ───────── */

interface Factory {
  id: string;
  name: string;
  address?: string;
  hotline?: string;
  note?: string;
  attendance_cutoff_day?: number;
  status?: string;
}

interface RecruitmentArea {
  id: string;
  name: string;
  note?: string;
}

function FactoriesTab() {
  const currentUser = pb.authStore.record as UserRecord | null;
  const queryClient = useQueryClient();
  const [items, setItems] = useState<Factory[]>([]);
  const [areas, setAreas] = useState<RecruitmentArea[]>([]);
  const [editing, setEditing] = useState<Partial<Factory> | null>(null);
  const [editingArea, setEditingArea] = useState<Partial<RecruitmentArea> | null>(null);
  const [loading, setLoading] = useState(true);
  const [areasLoading, setAreasLoading] = useState(true);
  const [factoriesOpen, setFactoriesOpen] = useState(true);
  const [areasOpen, setAreasOpen] = useState(true);
  const [managingFactory, setManagingFactory] = useState<Factory | null>(null);
  const [factorySearch, setFactorySearch] = useState("");
  const [areaSearch, setAreaSearch] = useState("");
  const debouncedFactorySearch = useDebouncedSearch(factorySearch);
  const debouncedAreaSearch = useDebouncedSearch(areaSearch);

  const filteredFactories = items.filter((f) => {
    if (!debouncedFactorySearch.trim()) return true;
    const q = debouncedFactorySearch.toLowerCase();
    return (
      f.name.toLowerCase().includes(q) ||
      (f.address || "").toLowerCase().includes(q) ||
      (f.hotline || "").toLowerCase().includes(q)
    );
  });

  const filteredAreas = areas.filter((a) => {
    if (!debouncedAreaSearch.trim()) return true;
    const q = debouncedAreaSearch.toLowerCase();
    return a.name.toLowerCase().includes(q) || (a.note || "").toLowerCase().includes(q);
  });

  const loadFactories = async () => {
    setLoading(true);
    try {
      const res = await pb.collection("factories").getList(1, 300, { sort: "name" });
      setItems(res.items as any);
    } catch (e: any) {
      toast.error(e?.message || "Lỗi tải nhà máy. Hãy tạo collection 'factories'.");
    } finally {
      setLoading(false);
    }
  };

  const loadAreas = async () => {
    setAreasLoading(true);
    try {
      const res = await pb.collection("recruitment_areas").getList(1, 300, { sort: "name" });
      setAreas(res.items as any);
    } catch (e: any) {
      toast.error(e?.message || "Lỗi tải khu vực. Hãy tạo collection 'recruitment_areas'.");
    } finally {
      setAreasLoading(false);
    }
  };

  useEffect(() => {
    loadFactories();
    loadAreas();
  }, []);

  const save = async () => {
    if (!editing?.name?.trim()) {
      toast.error("Tên nhà máy bắt buộc");
      return;
    }
    const duplicate = items.find(
      (f) => f.name.toLowerCase() === editing.name!.trim().toLowerCase() && f.id !== editing.id,
    );
    if (duplicate) {
      toast.error(`Nhà máy "${duplicate.name}" đã tồn tại`);
      return;
    }
    try {
      const payload = {
        name: editing.name,
        address: editing.address || "",
        hotline: editing.hotline || "",
        note: editing.note || "",
        attendance_cutoff_day: Number(editing.attendance_cutoff_day) || 31,
        status: editing.status || "active",
      };
      if (editing.id) {
        const before = items.find((it) => it.id === editing.id);
        await pb.collection("factories").update(editing.id, payload);
        await createStaffActionLog({
          actor: currentUser,
          targetCollection: "factories",
          targetRecord: editing.id,
          action: "update",
          before,
          after: payload,
          note: "Admin cập nhật nhà máy",
        });
      } else {
        const created = await pb.collection("factories").create(payload);
        await createStaffActionLog({
          actor: currentUser,
          targetCollection: "factories",
          targetRecord: created.id,
          action: "create",
          after: payload,
          note: "Admin tạo nhà máy mới",
        });
      }
      toast.success("Đã lưu");
      setEditing(null);
      loadFactories();
    } catch (e: any) {
      toast.error(e?.message || "Lỗi lưu");
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Xoá nhà máy này?")) return;
    try {
      const before = items.find((it) => it.id === id);
      await pb.collection("factories").delete(id);
      await createStaffActionLog({
        actor: currentUser,
        targetCollection: "factories",
        targetRecord: id,
        action: "delete",
        before,
        note: "Admin xoá nhà máy",
      });
      toast.success("Đã xoá");
      loadFactories();
    } catch (e: any) {
      toast.error(e?.message || "Lỗi xoá");
    }
  };

  const saveArea = async () => {
    const name = editingArea?.name?.trim();
    if (!name) {
      toast.error("Tên khu vực bắt buộc");
      return;
    }
    try {
      const payload = {
        name,
        note: editingArea?.note || "",
      };
      if (editingArea?.id) {
        const before = areas.find((a) => a.id === editingArea.id);
        await pb.collection("recruitment_areas").update(editingArea.id, payload);
        await createStaffActionLog({
          actor: currentUser,
          targetCollection: "recruitment_areas",
          targetRecord: editingArea.id,
          action: "update",
          before,
          after: payload,
          note: "Admin cập nhật khu vực tuyển dụng",
        });
      } else {
        const created = await pb.collection("recruitment_areas").create(payload);
        await createStaffActionLog({
          actor: currentUser,
          targetCollection: "recruitment_areas",
          targetRecord: created.id,
          action: "create",
          after: payload,
          note: "Admin tạo khu vực tuyển dụng",
        });
      }
      toast.success("Đã lưu khu vực");
      setEditingArea(null);
      loadAreas();
    } catch (e: any) {
      toast.error(e?.message || "Lỗi lưu khu vực");
    }
  };

  const removeArea = async (id: string) => {
    if (!confirm("Xoá khu vực này?")) return;
    try {
      const before = areas.find((a) => a.id === id);
      await pb.collection("recruitment_areas").delete(id);
      await createStaffActionLog({
        actor: currentUser,
        targetCollection: "recruitment_areas",
        targetRecord: id,
        action: "delete",
        before,
        note: "Admin xoá khu vực tuyển dụng",
      });
      toast.success("Đã xoá khu vực");
      loadAreas();
    } catch (e: any) {
      toast.error(e?.message || "Lỗi xoá khu vực");
    }
  };

  return (
    <div className="space-y-3">
      <Collapsible open={factoriesOpen} onOpenChange={setFactoriesOpen}>
        <div className="rounded-2xl border border-border/70 bg-card p-3 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                aria-label="Thu gọn hoặc mở rộng danh sách nhà máy"
              >
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${factoriesOpen ? "rotate-0" : "-rotate-90"}`}
                />
                <h2 className="text-sm font-semibold">
                  Nhà máy <span className="text-muted-foreground">({items.length})</span>
                </h2>
              </button>
            </CollapsibleTrigger>
            <button
              onClick={() => setEditing({})}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-soft active:scale-95"
              aria-label="Thêm nhà máy"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <CollapsibleContent className="mt-3 space-y-3">
            {items.length > 3 && (
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="rounded-xl pl-9 text-xs"
                  placeholder="Tìm nhà máy..."
                  value={factorySearch}
                  onChange={(e) => setFactorySearch(e.target.value)}
                />
              </div>
            )}
            {loading && items.length === 0 ? (
              <DataLoadingState variant="list" label="Đang tải danh sách nhà máy..." rows={3} />
            ) : loading ? (
              <DataLoadingState variant="inline" label="Đang cập nhật danh sách nhà máy..." />
            ) : null}
            {!loading && items.length === 0 && (
              <div className="rounded-2xl border border-dashed border-border bg-card/50 py-10 text-center text-sm text-muted-foreground">
                Chưa có nhà máy. Bấm nút + để thêm.
              </div>
            )}
            {!loading && items.length > 0 && filteredFactories.length === 0 && (
              <div className="py-4 text-center text-xs text-muted-foreground">
                Không tìm thấy nhà máy phù hợp
              </div>
            )}
            {filteredFactories.map((f) => (
              <div
                key={f.id}
                className="list-card border-l-[color:var(--status-info)] flex items-start gap-3"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Factory className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{f.name}</div>
                  {f.address && (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(f.address)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="mt-0.5 block truncate text-[11px] text-muted-foreground hover:text-primary hover:underline"
                    >
                      📍 {f.address}
                    </a>
                  )}
                  {f.hotline && (
                    <div className="text-[11px] text-muted-foreground">📞 {f.hotline}</div>
                  )}
                  <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                    <CalendarDays className="h-3 w-3" />
                    Chốt công ngày {f.attendance_cutoff_day || 31}
                  </div>
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => setManagingFactory(f)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-primary hover:bg-primary/10"
                    aria-label="Cấp quyền quản lý"
                    title="Cấp quyền quản lý"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setEditing(f)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
                    aria-label="Sửa"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => remove(f.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10"
                    aria-label="Xoá"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </CollapsibleContent>
        </div>
      </Collapsible>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Sửa nhà máy" : "Thêm nhà máy"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Field
              label="Tên nhà máy *"
              value={editing?.name || ""}
              onChange={(v) => setEditing({ ...editing, name: v })}
            />
            <Field
              label="Địa chỉ"
              value={editing?.address || ""}
              onChange={(v) => setEditing({ ...editing, address: v })}
            />
            <Field
              label="Hotline"
              value={editing?.hotline || ""}
              onChange={(v) => setEditing({ ...editing, hotline: v })}
            />
            <div>
              <Label className="text-xs">Ngày chốt công</Label>
              <Input
                className="mt-1 rounded-xl"
                type="number"
                inputMode="numeric"
                min={1}
                max={31}
                value={editing?.attendance_cutoff_day || 31}
                onChange={(e) =>
                  setEditing({ ...editing, attendance_cutoff_day: Number(e.target.value) })
                }
              />
              <div className="mt-1 text-[11px] text-muted-foreground">
                Ví dụ: chốt ngày 25 thì kỳ công bắt đầu từ ngày 26 tháng trước đến ngày 25 tháng
                này.
              </div>
            </div>
            <div>
              <Label className="text-xs">Ghi chú</Label>
              <Textarea
                className="mt-1 rounded-xl"
                rows={3}
                value={editing?.note || ""}
                onChange={(e) => setEditing({ ...editing, note: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} className="rounded-xl">
              Huỷ
            </Button>
            <Button onClick={save} className="rounded-xl">
              <Save className="h-4 w-4" /> Lưu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FactoryManagersDialog
        factoryId={managingFactory?.id || null}
        factoryName={managingFactory?.name || ""}
        open={!!managingFactory}
        onOpenChange={(open) => !open && setManagingFactory(null)}
      />

      <Collapsible open={areasOpen} onOpenChange={setAreasOpen}>
        <div className="rounded-2xl border border-border/70 bg-card p-3 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                aria-label="Thu gọn hoặc mở rộng danh sách khu vực"
              >
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${areasOpen ? "rotate-0" : "-rotate-90"}`}
                />
                <h2 className="text-sm font-semibold">
                  Khu vực <span className="text-muted-foreground">({areas.length})</span>
                </h2>
              </button>
            </CollapsibleTrigger>
            <button
              onClick={() => setEditingArea({})}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-soft active:scale-95"
              aria-label="Thêm khu vực"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <CollapsibleContent className="mt-3 space-y-3">
            {areas.length > 3 && (
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="rounded-xl pl-9 text-xs"
                  placeholder="Tìm khu vực..."
                  value={areaSearch}
                  onChange={(e) => setAreaSearch(e.target.value)}
                />
              </div>
            )}
            {areasLoading && areas.length === 0 ? (
              <DataLoadingState variant="list" label="Đang tải khu vực tuyển dụng..." rows={3} />
            ) : areasLoading ? (
              <DataLoadingState variant="inline" label="Đang cập nhật khu vực tuyển dụng..." />
            ) : null}
            {!areasLoading && areas.length === 0 && (
              <div className="rounded-2xl border border-dashed border-border bg-card/50 py-10 text-center text-sm text-muted-foreground">
                Chưa có khu vực. Bấm nút + để thêm.
              </div>
            )}
            {!areasLoading && areas.length > 0 && filteredAreas.length === 0 && (
              <div className="py-4 text-center text-xs text-muted-foreground">
                Không tìm thấy khu vực phù hợp
              </div>
            )}
            {filteredAreas.map((area) => (
              <div
                key={area.id}
                className="list-card border-l-[color:var(--status-success)] flex items-start gap-3"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <MapPin className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{area.name}</div>
                  {area.note && (
                    <div className="mt-0.5 text-[11px] text-muted-foreground">{area.note}</div>
                  )}
                </div>
                <div className="flex gap-1">
                  <button
                    onClick={() => setEditingArea(area)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
                    aria-label="Sửa khu vực"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => removeArea(area.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10"
                    aria-label="Xoá khu vực"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </CollapsibleContent>
        </div>
      </Collapsible>

      <Dialog open={!!editingArea} onOpenChange={(o) => !o && setEditingArea(null)}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>{editingArea?.id ? "Sửa khu vực" : "Thêm khu vực"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Field
              label="Tên khu vực *"
              value={editingArea?.name || ""}
              onChange={(v) => setEditingArea({ ...editingArea, name: v })}
            />
            <div>
              <Label className="text-xs">Ghi chú</Label>
              <Textarea
                className="mt-1 rounded-xl"
                rows={3}
                value={editingArea?.note || ""}
                onChange={(e) => setEditingArea({ ...editingArea, note: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingArea(null)} className="rounded-xl">
              Huỷ
            </Button>
            <Button onClick={saveArea} className="rounded-xl">
              <Save className="h-4 w-4" /> Lưu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ───────── GAMES ───────── */

function GamesTab() {
  const currentUser = pb.authStore.record as UserRecord | null;
  const [settings, setSettings] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadGameSettings();
  }, []);

  const loadGameSettings = async () => {
    setLoading(true);
    try {
      const records = await pb.collection("coin_settings").getFullList({
        filter: 'category = "game"',
        sort: "setting_key",
      });

      const map: Record<string, number> = {};
      records.forEach((r: any) => {
        // Đọc field active thay vì coin_amount
        map[r.setting_key] = r.active ? 1 : 0;
      });

      // Set defaults nếu chưa có
      if (map.game_enabled === undefined) map.game_enabled = 1;
      if (map.gems_game_enabled === undefined) map.gems_game_enabled = 1;
      if (map.minesweeper_game_enabled === undefined) map.minesweeper_game_enabled = 1;

      setSettings(map);
    } catch (error) {
      console.error("Error loading game settings:", error);
      toast.error("Không thể tải cài đặt trò chơi");
    } finally {
      setLoading(false);
    }
  };

  const handleGameToggle = async (gameKey: string, gameName: string, checked: boolean) => {
    // Cập nhật state local ngay lập tức
    setSettings((prev) => ({ ...prev, [gameKey]: checked ? 1 : 0 }));

    try {
      // Lưu lên PocketBase ngay lập tức
      const existing = await pb
        .collection("coin_settings")
        .getFirstListItem(`setting_key = "${gameKey}"`)
        .catch(() => null);

      if (existing) {
        // Cập nhật: Dùng field active thay vì coin_amount = 0
        await pb.collection("coin_settings").update(existing.id, {
          active: checked,
        });
      } else {
        await pb.collection("coin_settings").create({
          setting_key: gameKey,
          coin_amount: 1, // Giá trị mặc định khi tạo mới
          description: `Bật/tắt trò chơi ${gameName}`,
          category: "game",
          active: checked,
        });
      }

      // Ghi log thay đổi
      if (currentUser?.id) {
        await createStaffActionLog({
          staff_id: currentUser.id,
          action_type: "setting_update",
          description: `${checked ? "Bật" : "Tắt"} trò chơi ${gameName}`,
          metadata: { setting_key: gameKey, active: checked },
        });
      }

      toast.success(checked ? `Đã bật trò chơi ${gameName}` : `Đã tắt trò chơi ${gameName}`);
    } catch (error: any) {
      console.error(`Error toggling ${gameKey}:`, error);
      console.error('Error details:', error.response?.data);
      toast.error(error.response?.data?.message || "Không thể thay đổi trạng thái trò chơi");
      // Rollback state nếu lỗi
      setSettings((prev) => ({ ...prev, [gameKey]: checked ? 0 : 1 }));
    }
  };

  if (loading) {
    return <DataLoadingState message="Đang tải cài đặt trò chơi..." />;
  }

  return (
    <Card className="space-y-4 rounded-2xl border-border/60 p-4 shadow-soft">
      <div className="flex items-center gap-2 pb-2 border-b">
        <Activity className="h-5 w-5 text-purple-600" />
        <h3 className="font-semibold text-sm">Quản lý trò chơi</h3>
      </div>

      <div className="space-y-3">
        {/* Trò chơi nông trại */}
        <div className="flex items-center justify-between rounded-xl border p-4">
          <div className="space-y-1">
            <Label className="text-sm font-medium">Trò chơi nông trại</Label>
            <p className="text-xs text-muted-foreground">
              Bật/tắt chức năng trò chơi nông trại cho người dùng
            </p>
          </div>
          <Switch
            checked={(settings["game_enabled"] ?? 1) === 1}
            onCheckedChange={(checked) => handleGameToggle("game_enabled", "nông trại", checked)}
          />
        </div>

        {/* Trò chơi kim cương */}
        <div className="flex items-center justify-between rounded-xl border p-4">
          <div className="space-y-1">
            <Label className="text-sm font-medium">Trò chơi kim cương</Label>
            <p className="text-xs text-muted-foreground">
              Bật/tắt chức năng trò chơi thu thập kim cương
            </p>
          </div>
          <Switch
            checked={(settings["gems_game_enabled"] ?? 1) === 1}
            onCheckedChange={(checked) =>
              handleGameToggle("gems_game_enabled", "kim cương", checked)
            }
          />
        </div>

        {/* Trò chơi dò mìn */}
        <div className="flex items-center justify-between rounded-xl border p-4">
          <div className="space-y-1">
            <Label className="text-sm font-medium">Trò chơi dò mìn</Label>
            <p className="text-xs text-muted-foreground">
              Bật/tắt chức năng trò chơi dò mìn
            </p>
          </div>
          <Switch
            checked={(settings["minesweeper_game_enabled"] ?? 1) === 1}
            onCheckedChange={(checked) =>
              handleGameToggle("minesweeper_game_enabled", "dò mìn", checked)
            }
          />
        </div>
      </div>
    </Card>
  );
}
