migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const reports = new Collection({
    name: "leave_reports", type: "base",
    fields: [
      { type: "relation", name: "user", collectionId: users.id, required: true, maxSelect: 1 },
      { type: "text", name: "company", required: true },
      { type: "text", name: "employee_code" },
      { type: "date", name: "leave_date", required: true },
      { type: "date", name: "leave_reported_at", required: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_leave_reports_user_company ON leave_reports (user, company)"],
    listRule: '@request.auth.role = "admin" || user = @request.auth.id',
    viewRule: '@request.auth.role = "admin" || user = @request.auth.id',
    createRule: '@request.auth.id != "" && user = @request.auth.id && company = @request.auth.company && (@request.auth.role = "user" || @request.auth.role = "")',
    updateRule: null, deleteRule: '@request.auth.role = "admin"',
  });
  app.save(reports);
  const attendance = app.findCollectionByNameOrId("attendance");
  if (!attendance.fields.getByName("company")) {
    attendance.fields.add(new TextField({ name: "company" }));
    app.save(attendance);
  }
  // Preserve reports written by the previous account-based implementation.
  const previous = app.findRecordsByFilter("users", 'leave_reported_at != ""', "", 0, 0);
  for (const user of previous) {
    const report = new Record(reports);
    report.set("user", user.id);
    report.set("company", user.getString("company") || "Chưa xác định");
    report.set("employee_code", user.getString("employee_code"));
    report.set("leave_date", user.getString("leave_date"));
    report.set("leave_reported_at", user.getString("leave_reported_at"));
    app.save(report);
  }
}, () => {
  // Keep report history on rollback to avoid losing employee notifications.
});
