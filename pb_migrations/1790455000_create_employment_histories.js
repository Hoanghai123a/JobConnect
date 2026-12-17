/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
    try {
      app.findCollectionByNameOrId("employment_histories");
      return;
    } catch {
      // Collection does not exist yet.
    }

    const users = app.findCollectionByNameOrId("users");
    const factories = app.findCollectionByNameOrId("factories");
    if (!users || !factories) {
      throw new Error("Cần có sẵn collection users và factories trước khi tạo employment_histories");
    }

    const collection = new Collection({
      id: "employment_histories_col",
      name: "employment_histories",
      type: "base",
      system: false,
      fields: [
        {
          id: "employment_user_field",
          name: "user",
          type: "relation",
          required: true,
          collectionId: "_pb_users_auth_", cascadeDelete: false, minSelect: 0, maxSelect: 1,
        },
        {
          id: "employment_factory_field",
          name: "factory",
          type: "relation",
          required: true,
          collectionId: factories.id, cascadeDelete: false, minSelect: 0, maxSelect: 1,
        },
        { id: "employment_code_field", name: "employee_code", type: "text", required: false, options: { min: null, max: 255, pattern: "" } },
        { id: "employment_name_snapshot_field", name: "worker_name_snapshot", type: "text", required: false, options: { min: null, max: 255, pattern: "" } },
        { id: "employment_join_date_field", name: "join_date", type: "date", required: true, options: { min: "", max: "" } },
        { id: "employment_leave_date_field", name: "leave_date", type: "date", required: false, options: { min: "", max: "" } },
        { id: "employment_leave_reported_field", name: "leave_reported_at", type: "date", required: false, options: { min: "", max: "" } },
        { id: "employment_status_field", name: "status", type: "select", required: false, maxSelect: 1, values: ["working", "left"] },
        { id: "employment_created_field", name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { id: "employment_updated_field", name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: [
        "CREATE INDEX idx_employment_user ON employment_histories (user)",
        "CREATE INDEX idx_employment_factory ON employment_histories (factory)",
        "CREATE INDEX idx_employment_dates ON employment_histories (join_date, leave_date)",
      ],
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.role = 'admin'",
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
    });

    return app.save(collection);
  }, (app) => {
    try {
      return app.delete(app.findCollectionByNameOrId("employment_histories"));
    } catch {
      return;
    }
  });
