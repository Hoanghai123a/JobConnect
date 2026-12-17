
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const factories = app.findCollectionByNameOrId("factories");
  const periods = new Collection({
    name: "attendance_periods", type: "base",
    fields: [
      { type: "relation", name: "user", collectionId: users.id, required: true, maxSelect: 1 },
      { type: "relation", name: "factory", collectionId: factories.id, required: true, maxSelect: 1 },
      { type: "text", name: "company", required: true },
      { type: "text", name: "employee_code" },
      { type: "date", name: "join_date", required: true },
      { type: "date", name: "leave_date" },
      { type: "date", name: "leave_reported_at" },
      ...["lcb", "chuyen_can", "doi_song", "tham_nien", "attendance_cutoff_day"].map(name => ({ type: "number", name })),
    ],
    indexes: ['CREATE UNIQUE INDEX idx_one_open_attendance_period ON attendance_periods (user) WHERE leave_date = ""'],
    listRule: '@request.auth.role = "admin" || user = @request.auth.id',
    viewRule: '@request.auth.role = "admin" || user = @request.auth.id',
    createRule: '@request.auth.id != "" && user = @request.auth.id && leave_date = "" && leave_reported_at = ""',
    updateRule: 'user = @request.auth.id && leave_date = "" && @request.body.leave_date != "" && @request.body.leave_reported_at != ""',
    deleteRule: null,
  });
  app.save(periods);
  const attendance = app.findCollectionByNameOrId("attendance");
  attendance.fields.add(new RelationField({ name: "period", collectionId: periods.id, maxSelect: 1 }));
  if (!attendance.fields.getByName("company")) attendance.fields.add(new TextField({ name: "company" }));
  app.save(attendance);

  // Half-open intervals: join_date is inclusive, leave_date is exclusive.
  const overlap = `EXISTS (SELECT 1 FROM attendance_periods p WHERE p.user=NEW.user AND p.id!=NEW.id
    AND (p.leave_date='' OR substr(p.leave_date,1,10)>substr(NEW.join_date,1,10))
    AND (NEW.leave_date='' OR substr(NEW.leave_date,1,10)>substr(p.join_date,1,10)))`;
  for (const action of ["INSERT", "UPDATE"]) {
    app.db().newQuery(`CREATE TRIGGER periods_validate_${action} BEFORE ${action} ON attendance_periods BEGIN
      SELECT CASE WHEN NEW.leave_date!='' AND substr(NEW.leave_date,1,10)<substr(NEW.join_date,1,10)
        THEN RAISE(ABORT, 'Ngày nghỉ không thể trước ngày bắt đầu') END;
      SELECT CASE WHEN ${overlap} THEN RAISE(ABORT, 'Thời gian làm việc bị trùng nhà máy khác') END;
      SELECT CASE WHEN NEW.leave_date!='' AND EXISTS (SELECT 1 FROM attendance a WHERE a.period=NEW.id AND substr(a.date,1,10)>=substr(NEW.leave_date,1,10))
        THEN RAISE(ABORT, 'Còn ngày công từ ngày nghỉ trở đi. Hãy kiểm tra lịch công trước khi báo nghỉ') END;
    END`).execute();
  }
  app.db().newQuery(`CREATE TRIGGER periods_immutable BEFORE UPDATE ON attendance_periods BEGIN
    SELECT CASE WHEN OLD.leave_date!='' OR NEW.user!=OLD.user OR NEW.factory!=OLD.factory
      OR NEW.company!=OLD.company OR NEW.join_date!=OLD.join_date
      OR NEW.lcb!=OLD.lcb OR NEW.chuyen_can!=OLD.chuyen_can OR NEW.doi_song!=OLD.doi_song
      OR NEW.tham_nien!=OLD.tham_nien OR NEW.attendance_cutoff_day!=OLD.attendance_cutoff_day
      THEN RAISE(ABORT, 'Không thể đổi đợt làm việc hoặc sửa bảng đã đóng') END;
  END`).execute();

  for (const action of ["INSERT", "UPDATE"]) {
    app.db().newQuery(`CREATE TRIGGER attendance_period_${action} BEFORE ${action} ON attendance BEGIN
      SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM attendance_periods p WHERE p.id=NEW.period AND p.user=NEW.user
        AND p.company=NEW.company AND p.leave_date=''
        AND substr(NEW.date,1,10)>=substr(p.join_date,1,10))
        THEN RAISE(ABORT, 'Hãy mở đợt làm việc hợp lệ trước khi chấm công') END;
      SELECT CASE WHEN EXISTS (SELECT 1 FROM attendance a WHERE a.user=NEW.user AND a.id!=NEW.id AND substr(a.date,1,10)=substr(NEW.date,1,10))
        THEN RAISE(ABORT, 'Mỗi ngày chỉ được có một bảng chấm công') END;
    END`).execute();
  }
  app.db().newQuery(`CREATE TRIGGER attendance_period_immutable BEFORE UPDATE ON attendance BEGIN
    SELECT CASE WHEN NEW.period!=OLD.period OR NEW.user!=OLD.user
      THEN RAISE(ABORT, 'Không thể chuyển ngày công sang đợt khác') END;
  END`).execute();
  app.db().newQuery(`CREATE TRIGGER attendance_closed_delete BEFORE DELETE ON attendance BEGIN
    SELECT CASE WHEN OLD.period='' OR EXISTS (SELECT 1 FROM attendance_periods p WHERE p.id=OLD.period AND p.leave_date!='')
      THEN RAISE(ABORT, 'Bảng công cũ chỉ được xem') END;
  END`).execute();
}, () => {
  // Retain periods and constraints to protect historical attendance.
});
