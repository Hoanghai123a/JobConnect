/// <reference path="../pb_data/types.d.ts" />

migrate(
  (db) => {
    const dao = new Dao(db);
    const users = dao.findCollectionByNameOrId("users");
    if (!users) return;
    if (!users.schema.getFieldByName("past_attendance_days")) {
      users.schema.addField(
        new SchemaField({
          system: false,
          id: "number_users_past_attendance_days",
          name: "past_attendance_days",
          type: "number",
          required: false,
          presentable: false,
          unique: false,
          options: { min: 0, max: null, noDecimal: true },
        }),
      );
      dao.saveCollection(users);
    }
  },
  (db) => {
    const dao = new Dao(db);
    const users = dao.findCollectionByNameOrId("users");
    if (!users) return;
    const field = users.schema.getFieldByName("past_attendance_days");
    if (field) {
      users.schema.removeField(field.id);
      dao.saveCollection(users);
    }
  },
);
