import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const t = new StdioClientTransport({ command: process.argv[2], args: ['--project-dir', process.argv[3]], stderr: 'pipe' });
const c = new Client({ name: 'pack-check', version: '0' });
await c.connect(t);
console.log('tools:', (await c.listTools()).tools.map((x) => x.name).join(','));
console.log(
  (await c.callTool({ name: 'remember', arguments: { title: 'Tarball works', body: 'Installed from npm pack.' } })).content[0].text,
);
console.log('view bytes:', (await c.readResource({ uri: 'ui://throughline/board' })).contents[0].text.length);
await c.close();
