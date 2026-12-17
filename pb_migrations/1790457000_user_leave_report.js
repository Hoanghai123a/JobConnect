migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  for (const name of ["leave_date", "leave_reported_at"]) {
    if (!users.fields.getByName(name)) users.fields.add(new DateField({ name }));
  }
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("leave_date");
  users.fields.removeByName("leave_reported_at");
  app.save(users);
});
