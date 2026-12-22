import { homedir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.js';
const practice = process.argv.includes('--practice'), host = process.env.AGENCY_HOST || '127.0.0.1', port = +(process.env.PORT || (practice ? 4701 : 4700)), password = process.env.AGENCY_PASSWORD || '';
const hosts = (process.env.AGENCY_DOMAIN || '').toLowerCase().split(',').filter(Boolean);
if ((host !== '127.0.0.1' || hosts.length) && password.length < 12) { console.error('Set AGENCY_PASSWORD (12 characters or more) before opening the app to other computers.'); process.exit(1); }
const shut = async () => { setTimeout(() => process.exit(0), 3000).unref(); await app.close(); process.exit(0); };
const app = createApp({ dir: process.env.AGENCY_DATA || join(homedir(), 'Agency'), practice, password, hosts, quit: process.env.AGENCY_APP ? shut : undefined });
app.server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `The app is already running: http://127.0.0.1:${port}` : e.message); process.exit(1); });
app.server.listen(port, host, () => { app.resume(); console.log(`${practice ? 'Practice office' : 'Your agency'} is open at http://127.0.0.1:${port}\nKeep this window open. Press Control and C to stop.`); });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, shut);
