/// <reference path="../pb_data/types.d.ts" />

migrate(
  (db) => {
    const dao = new Dao(db);
    const collection = dao.findCollectionByNameOrId("employment_histories");
    if (!collection) return;

    if (!collection.schema.getFieldByName("leave_reported_at")) {
      collection.schema.addField(
        new SchemaField({
          system: false,
          id: "date_emphist_leave_reported",
          name: "leave_reported_at",
          type: "date",
          required: false,
          presentable: false,
          unique: false,
          options: { min: "", max: "" },
        }),
      );
    }
    const indexSql =
      "CREATE INDEX idx_emphist_leave_reported ON employment_histories (leave_reported_at, leave_date)";
    if (!(collection.indexes || []).some((index) => index.includes("idx_emphist_leave_reported"))) {
      collection.indexes = [...(collection.indexes || []), indexSql];
    }
    dao.saveCollection(collection);
  },
  (db) => {
    const dao = new Dao(db);
    const collection = dao.findCollectionByNameOrId("employment_histories");
    if (!collection) return;
    const field = collection.schema.getFieldByName("leave_reported_at");
    if (field) {
      collection.schema.removeField(field.id);
    }
    collection.indexes = (collection.indexes || []).filter(
      (index) => !index.includes("idx_emphist_leave_reported"),
    );
    dao.saveCollection(collection);
  },
);
