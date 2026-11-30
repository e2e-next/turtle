// Starts Pond's server: `npm start`, or `node src/main.ts`. PORT and HOST override 8787 and 127.0.0.1.
import { createPondServer } from './server.ts';

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';

createPondServer({ log: true }).listen(port, host, () => {
  console.log(`Pond server on http://${host}:${port}`);
});
