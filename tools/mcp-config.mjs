#!/usr/bin/env node
// Prints the snippet to add to the Claude desktop app's config so it can start the ScottMud MCP server.
//   npm run mcp-config
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const script = join(root, 'dist', 'mcp.js');
if (!existsSync(script)) { console.error('dist/mcp.js is missing — run `npm run build` first.'); process.exit(1); }

const snippet = { mcpServers: { scottmud: { command: process.execPath, args: [script] } } };
console.log(`
Add this to the Claude app's config (Claude → Settings → Developer → Edit Config).
If the file already has an "mcpServers" section, add just the "scottmud" entry inside it.
Then quit and reopen the Claude app.

${JSON.stringify(snippet, null, 2)}
`);
