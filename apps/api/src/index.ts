import { serve } from '@hono/node-server';
import { createApp } from './app.js';

const port = Number(process.env.API_PORT ?? 4000);
const app = createApp({ startNotificationScheduler: true });

serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`ERP Mobcomm API listening on http://localhost:${info.port}`);
  }
);
