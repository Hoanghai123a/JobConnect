import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/uid-counter")({
  server: {
    handlers: {
      POST: async () => Response.json(
        { message: "Ứng dụng đã ngừng cấp UID tự động. Vui lòng tải lại trang để tiếp tục." },
        { status: 410 },
      ),
    },
  },
});
