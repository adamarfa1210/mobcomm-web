import { and, eq, ne } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { calendarEvents, prokers, prokerTasks } from '../db/schema.js';
import type { NotificationService } from './notification.service.js';

function formatJakartaDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export class NotificationSchedulerService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly db: AppDatabase,
    private readonly notificationService: NotificationService
  ) {}

  async runDueReminders(now: Date = new Date()): Promise<{
    taskRemindersDispatched: number;
    calendarRemindersDispatched: number;
  }> {
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowKey = formatJakartaDate(tomorrow);

    let taskRemindersDispatched = 0;
    let calendarRemindersDispatched = 0;

    const dueTasks = await this.db
      .select({
        task: prokerTasks,
        prokerName: prokers.name,
      })
      .from(prokerTasks)
      .innerJoin(prokers, eq(prokerTasks.proker_id, prokers.id))
      .where(
        and(
          eq(prokerTasks.due_date, tomorrowKey),
          ne(prokerTasks.status, 'Done'),
          eq(prokerTasks.is_hidden, false),
          eq(prokers.status, 'BERJALAN')
        )
      );

    for (const row of dueTasks) {
      const res = await this.notificationService.dispatchForProker({
        eventKey: 'proker.task_deadline_reminder',
        prokerId: row.task.proker_id,
        targetDivisionId: row.task.target_division_id,
        isAllDivisions: row.task.is_all_divisions,
        requireKanbanVisible: true,
        dedupeKeyPrefix: `deadline:${row.task.id}:${tomorrowKey}`,
        title: `Deadline Besok · ${row.prokerName}`,
        body: `Task "${row.task.title}" jatuh tempo besok (${tomorrowKey}).`,
        actionUrl: `/proker/${row.task.proker_id}`,
        entityType: 'proker_task',
        entityId: row.task.id,
      });
      if (res.createdAssistantIds.length > 0) {
        taskRemindersDispatched += res.createdAssistantIds.length;
      }
    }

    const allEvents = await this.db.select().from(calendarEvents);
    const dueEvents = allEvents.filter((evt) => {
      const startDateOnly = evt.start_date.slice(0, 10);
      return startDateOnly === tomorrowKey;
    });

    for (const evt of dueEvents) {
      const res = await this.notificationService.dispatchToAllActiveAssistants({
        eventKey: 'calendar.event_reminder',
        excludeHiddenRuleKey: 'kalender.lab',
        dedupeKeyPrefix: `calendar:${evt.id}:${tomorrowKey}`,
        title: 'Pengingat Agenda Lab Besok',
        body: `${evt.title} (${evt.start_date})`,
        actionUrl: '/kalender',
        entityType: 'calendar_event',
        entityId: evt.id,
      });
      if (res.createdAssistantIds.length > 0) {
        calendarRemindersDispatched += res.createdAssistantIds.length;
      }
    }

    return {
      taskRemindersDispatched,
      calendarRemindersDispatched,
    };
  }

  start(intervalMs = 15 * 60 * 1000): void {
    this.stop();
    this.startupTimer = setTimeout(() => {
      void this.runDueReminders().catch((err) => {
        console.error('[NotificationScheduler] Initial run failed:', err);
      });
    }, 15_000);
    if (typeof this.startupTimer.unref === 'function') {
      this.startupTimer.unref();
    }

    this.timer = setInterval(() => {
      void this.runDueReminders().catch((err) => {
        console.error('[NotificationScheduler] Periodic run failed:', err);
      });
    }, intervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
