import { app } from './app.js';
import { config } from './config.js';
import { tick } from './jobs.js';
import { log } from './privacy.js';

app.listen(config.port, () => console.log(`http://localhost:${config.port}`));
setInterval(() => tick().catch((e) => log('tick_failed', { error: e.name })), 60000);
