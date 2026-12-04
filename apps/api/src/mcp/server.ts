import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AppDatabase } from '../db/index.js';
import type { GoogleCalendarService } from '../services/calendar.service.js';
import type { NotificationService } from '../services/notification.service.js';
import type { RealtimeEventBus } from '../services/realtime.service.js';
import { mcpToolSuccess, type McpActorContext } from './context.js';
import { registerMcpCreateTools } from './create-tools.js';
import { registerMcpReadTools } from './read-tools.js';

export interface McpServerDeps {
  db: AppDatabase;
  calendarService: GoogleCalendarService;
  realtimeBus: RealtimeEventBus;
  notificationService?: NotificationService;
}

export function createMcpServerForActor(
  actor: McpActorContext,
  deps: McpServerDeps
): McpServer {
  const server = new McpServer({
    name: 'erp-mobcomm-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'get_my_mcp_context',
    {
      description:
        'Mengembalikan identitas akun ERP, jabatan, kategori jabatan, dan ringkasan hak akses modul milik pemegang token MCP saat ini.',
    },
    async () => {
      return mcpToolSuccess({
        assistant: {
          id: actor.assistant.id,
          nim: actor.assistant.nim,
          full_name: actor.assistant.full_name,
          nickname: actor.assistant.nickname,
          assistant_code: actor.assistant.assistant_code,
          status: actor.assistant.status,
          division_id: actor.assistant.division_id,
          jabatan: {
            id: actor.jabatan.id,
            name: actor.jabatan.name,
            category: actor.jabatan.category,
          },
        },
        token_name: actor.token.name,
        permissions: actor.permissions,
      });
    }
  );

  registerMcpReadTools(server, actor, deps);
  registerMcpCreateTools(server, actor, deps);

  return server;
}
