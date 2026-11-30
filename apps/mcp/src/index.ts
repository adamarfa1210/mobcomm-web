#!/usr/bin/env node
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const mcpUrl = (process.env.MOBCOMM_MCP_URL ?? 'http://127.0.0.1:4000/mcp').trim();
const mcpToken = (process.env.MOBCOMM_MCP_TOKEN ?? '').trim();

if (!mcpToken) {
  console.error(
    '[mobcomm-mcp] MOBCOMM_MCP_TOKEN wajib disetel (buat token pribadi Anda di menu Profil Saya -> Koneksi MCP).'
  );
  process.exit(1);
}

const stdio = new StdioServerTransport();
const remote = new StreamableHTTPClientTransport(new URL(mcpUrl), {
  requestInit: {
    headers: {
      Authorization: `Bearer ${mcpToken}`,
    },
  },
});

stdio.onmessage = (message) => {
  void remote.send(message).catch((err: unknown) => {
    console.error('[mobcomm-mcp] Gagal meneruskan pesan ke /mcp:', err);
  });
};

remote.onmessage = (message) => {
  void stdio.send(message).catch((err: unknown) => {
    console.error('[mobcomm-mcp] Gagal mengirim respons ke stdio:', err);
  });
};

remote.onerror = (err) => {
  console.error('[mobcomm-mcp] Error koneksi remote /mcp:', err);
};

stdio.onerror = (err) => {
  console.error('[mobcomm-mcp] Error transport stdio:', err);
};

stdio.onclose = () => {
  void remote.close();
};

await remote.start();
await stdio.start();
