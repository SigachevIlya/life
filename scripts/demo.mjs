import { createDemoServer, DEMO_BASE_PATH } from '../demo/server.mjs';

const portIndex = process.argv.indexOf('--port');
const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4174;
const server = createDemoServer();
server.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log(`LIFE. demo http://127.0.0.1:${port}${DEMO_BASE_PATH}`));
