import { eq, inArray } from 'drizzle-orm';
import * as webpushModule from 'web-push';
import type { AppDatabase } from '../db/index.js';
import { pushSubscriptions, systemSettings } from '../db/schema.js';
import { decryptSettingJson, encryptSettingJson } from './calendar.service.js';

const webpush = (
  'default' in webpushModule &&
  webpushModule.default &&
  typeof (webpushModule.default as { generateVAPIDKeys?: unknown }).generateVAPIDKeys === 'function'
    ? webpushModule.default
    : webpushModule
) as unknown as typeof import('web-push');

export const WEB_PUSH_VAPID_SETTING_KEY = 'web_push_vapid_keys';

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string | null;
  eventKey: string;
  tag?: string;
}

export type PushTransportSender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  vapid: VapidKeyPair
) => Promise<void>;

const defaultPushSender: PushTransportSender = async (
  subscription,
  payload,
  vapid
) => {
  await webpush.sendNotification(subscription, payload, {
    vapidDetails: {
      subject: vapid.subject,
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
    },
    TTL: 60 * 60 * 12,
  });
};

export class WebPushService {
  private cachedVapid: VapidKeyPair | null = null;
  private readonly sender: PushTransportSender;

  constructor(
    private readonly db: AppDatabase,
    sender?: PushTransportSender
  ) {
    this.sender = sender ?? defaultPushSender;
  }

  async getOrCreateVapidKeys(): Promise<VapidKeyPair> {
    const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
    const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
    const envSub =
      process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@mobcommlab.my.id';

    if (envPub && envPriv) {
      return {
        publicKey: envPub,
        privateKey: envPriv,
        subject: envSub,
      };
    }

    if (this.cachedVapid) {
      return this.cachedVapid;
    }

    const [existing] = await this.db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, WEB_PUSH_VAPID_SETTING_KEY));

    if (existing) {
      try {
        const parsed = decryptSettingJson<VapidKeyPair>(existing.encrypted_value);
        if (parsed.publicKey && parsed.privateKey) {
          this.cachedVapid = {
            publicKey: parsed.publicKey,
            privateKey: parsed.privateKey,
            subject: parsed.subject || envSub,
          };
          return this.cachedVapid;
        }
      } catch {
        // Regenerate if decryption failed due to rotated secret
      }
    }

    const generated = webpush.generateVAPIDKeys();
    const keys: VapidKeyPair = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: envSub,
    };

    await this.db
      .insert(systemSettings)
      .values({
        key: WEB_PUSH_VAPID_SETTING_KEY,
        encrypted_value: encryptSettingJson(keys),
        updated_at: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          encrypted_value: encryptSettingJson(keys),
          updated_at: new Date(),
        },
      });

    this.cachedVapid = keys;
    return keys;
  }

  async getPublicKey(): Promise<string> {
    const keys = await this.getOrCreateVapidKeys();
    return keys.publicKey;
  }

  async sendToAssistants(
    assistantIds: readonly string[],
    payload: WebPushPayload
  ): Promise<{ sent: number; removed: number; failed: number }> {
    if (assistantIds.length === 0) {
      return { sent: 0, removed: 0, failed: 0 };
    }

    const subs = await this.db
      .select()
      .from(pushSubscriptions)
      .where(inArray(pushSubscriptions.assistant_id, [...assistantIds]));

    if (subs.length === 0) {
      return { sent: 0, removed: 0, failed: 0 };
    }

    const vapid = await this.getOrCreateVapidKeys();
    const serialized = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url || '/',
      eventKey: payload.eventKey,
      tag: payload.tag || payload.eventKey,
    });

    let sent = 0;
    let removed = 0;
    let failed = 0;

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await this.sender(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            serialized,
            vapid
          );
          sent += 1;
          await this.db
            .update(pushSubscriptions)
            .set({ last_used_at: new Date() })
            .where(eq(pushSubscriptions.id, sub.id));
        } catch (err: unknown) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            await this.db
              .delete(pushSubscriptions)
              .where(eq(pushSubscriptions.id, sub.id));
            removed += 1;
          } else {
            failed += 1;
          }
        }
      })
    );

    return { sent, removed, failed };
  }
}
