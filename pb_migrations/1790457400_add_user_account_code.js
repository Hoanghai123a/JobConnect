/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  if (!users.fields.getByName("account_code")) {
    users.fields.add(new TextField({ name: "account_code", max: 100 }));
    return app.save(users);
  }
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  const field = users.fields.getByName("account_code");
  if (field) users.fields.removeById(field.id);
  return app.save(users);
});
