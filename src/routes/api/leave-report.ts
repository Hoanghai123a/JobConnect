import { createFileRoute } from "@tanstack/react-router";
import { handleLeaveReport } from "@/lib/leave-report-server";

export const Route = createFileRoute("/api/leave-report")({
  server: {
    handlers: {
      POST: async ({ request }) => handleLeaveReport(request),
    },
  },
});
