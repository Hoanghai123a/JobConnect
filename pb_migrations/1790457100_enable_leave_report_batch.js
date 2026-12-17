migrate((app) => {
  const settings = app.settings();
  settings.batch.enabled = true;
  if (settings.batch.maxRequests < 32) settings.batch.maxRequests = 32;
  app.save(settings);
}, () => {});
