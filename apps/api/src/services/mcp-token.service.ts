import type { AdminMcpTokenDto, McpTokenDto } from '@mobcomm/shared';
import { desc, eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/index.js';
import {
  agentTokens,
  assistants,
  jabatanPositions,
  type AgentTokenRow,
} from '../db/schema.js';
import { hashSessionToken } from '../middleware/auth.js';
import { AuditLogService } from './audit.service.js';

function serializeToken(row: AgentTokenRow): McpTokenDto {
  return {
    id: row.id,
    assistant_id: row.assistant_id,
    name: row.name,
    auth_type: row.auth_type === 'oauth' ? 'oauth' : 'personal',
    oauth_client_id: row.oauth_client_id ?? null,
    token_prefix: row.token_prefix,
    is_active: row.is_active,
    expires_at: row.expires_at ?? null,
    last_used_at: row.last_used_at,
    revoked_at: row.revoked_at,
    created_at: row.created_at,
  };
}

export class McpTokenService {
  private readonly auditService: AuditLogService;

  constructor(private readonly db: AppDatabase) {
    this.auditService = new AuditLogService(db);
  }

  async listForAssistant(assistantId: string): Promise<McpTokenDto[]> {
    const rows = await this.db
      .select()
      .from(agentTokens)
      .where(eq(agentTokens.assistant_id, assistantId))
      .orderBy(desc(agentTokens.created_at));

    return rows.map(serializeToken);
  }

  async createForAssistant(
    assistantId: string,
    assistantNim: string,
    name: string
  ): Promise<{ token: McpTokenDto; raw_token: string }> {
    const rawToken = `mobcomm_mcp_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = hashSessionToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 18);

    const [created] = await this.db
      .insert(agentTokens)
      .values({
        assistant_id: assistantId,
        name,
        token_hash: tokenHash,
        token_prefix: tokenPrefix,
        is_active: true,
      })
      .returning();

    if (!created) {
      throw new Error('Gagal membuat token MCP');
    }

    await this.auditService.record({
      entity_type: 'agent_token',
      entity_id: created.id,
      action: 'CREATE_MCP_TOKEN',
      performed_by: assistantNim,
      details: { name: created.name, token_prefix: created.token_prefix },
    });

    return {
      token: serializeToken(created),
      raw_token: rawToken,
    };
  }

  async revokeForAssistant(
    tokenId: string,
    assistantId: string,
    assistantNim: string
  ): Promise<'revoked' | 'not_found' | 'forbidden' | 'already_revoked'> {
    const existingRows = await this.db
      .select()
      .from(agentTokens)
      .where(eq(agentTokens.id, tokenId));
    const existing = existingRows[0];

    if (!existing) {
      return 'not_found';
    }
    if (existing.assistant_id !== assistantId) {
      return 'forbidden';
    }
    if (!existing.is_active) {
      return 'already_revoked';
    }

    await this.db
      .update(agentTokens)
      .set({ is_active: false, revoked_at: new Date() })
      .where(eq(agentTokens.id, tokenId));

    await this.auditService.record({
      entity_type: 'agent_token',
      entity_id: tokenId,
      action: 'REVOKE_MY_MCP_TOKEN',
      performed_by: assistantNim,
      details: { name: existing.name, token_prefix: existing.token_prefix },
    });

    return 'revoked';
  }

  async listAllForAdmin(): Promise<AdminMcpTokenDto[]> {
    const rows = await this.db
      .select({
        token: agentTokens,
        assistant: assistants,
        jabatanName: jabatanPositions.name,
      })
      .from(agentTokens)
      .innerJoin(assistants, eq(agentTokens.assistant_id, assistants.id))
      .leftJoin(jabatanPositions, eq(assistants.jabatan_id, jabatanPositions.id))
      .orderBy(desc(agentTokens.created_at));

    return rows.map((row) => ({
      ...serializeToken(row.token),
      assistant: {
        id: row.assistant.id,
        nim: row.assistant.nim,
        full_name: row.assistant.full_name,
        nickname: row.assistant.nickname,
        status: row.assistant.status,
        jabatan_name: row.jabatanName ?? null,
      },
    }));
  }

  async revokeByAdmin(
    tokenId: string,
    adminNim: string
  ): Promise<'revoked' | 'not_found' | 'already_revoked'> {
    const existingRows = await this.db
      .select()
      .from(agentTokens)
      .where(eq(agentTokens.id, tokenId));
    const existing = existingRows[0];

    if (!existing) {
      return 'not_found';
    }
    if (!existing.is_active) {
      return 'already_revoked';
    }

    await this.db
      .update(agentTokens)
      .set({ is_active: false, revoked_at: new Date() })
      .where(eq(agentTokens.id, tokenId));

    await this.auditService.record({
      entity_type: 'agent_token',
      entity_id: tokenId,
      action: 'ADMIN_REVOKE_MCP_TOKEN',
      performed_by: adminNim,
      details: {
        name: existing.name,
        token_prefix: existing.token_prefix,
        target_assistant_id: existing.assistant_id,
      },
    });

    return 'revoked';
  }
}
