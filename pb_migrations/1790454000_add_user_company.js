/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  if (!users.fields.getByName("company")) {
    users.fields.add(new TextField({ name: "company", max: 255 }));
    return app.save(users);
  }
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  const field = users.fields.getByName("company");
  if (field) users.fields.removeById(field.id);
  return app.save(users);
});
