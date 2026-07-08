// FILE: src/server.js
const env = require('./config/env');
const buildApp = require('./app');

const app = buildApp();

app.listen({ port: env.PORT, host: '0.0.0.0' }, (err, address) => {
  if (err) {
    app.log.error(err);
    process.exit(1);
  }
  console.log(`Kenya POS backend listening at ${address}`);
});

process.on('SIGTERM', async () => {
  await app.close();
  process.exit(0);
});
process.on('SIGINT', async () => {
  await app.close();
  process.exit(0);
});
