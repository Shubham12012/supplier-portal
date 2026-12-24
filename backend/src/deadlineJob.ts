import { now } from './_config/clock.js';
import { notifyRole, notifySupplier } from './_config/socket.js';
import { AuditLog } from './models/AuditLog.js';
import { Rfq } from './models/Rfq.js';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface DeadlineRunResult {
  remindersSent: number;
  closedCount: number;
}

// Checks all sent RFQs against the current (possibly simulated) clock:
// 1. Sends a reminder once when <= 24 hours remain before deadline.
// 2. Auto-closes the RFQ when deadline has passed.
export async function processRfqDeadlines(): Promise<DeadlineRunResult> {
  const currentTime = now();
  const reminderCutoff = new Date(currentTime.getTime() + TWENTY_FOUR_HOURS_MS);

  // 1. Send 24-hour reminders
  const toRemind = await Rfq.find({
    status: 'sent',
    reminderSent: false,
    deadline: { $gt: currentTime, $lte: reminderCutoff },
  });

  for (const rfq of toRemind) {
    rfq.reminderSent = true;
    await rfq.save();

    console.log(`[deadline] Reminder sent for RFQ "${rfq.title}" (${rfq._id})`);

    await AuditLog.create({
      actorRole: 'system',
      action: 'rfq.reminder_sent',
      entityType: 'rfq',
      entityId: rfq._id,
      before: { reminderSent: false },
      after: { reminderSent: true, deadline: rfq.deadline, simulatedNow: currentTime },
    });

    await notifyRole('buyer', {
      title: '24h Deadline Reminder',
      message: `"${rfq.title}" closes within 24 hours.`,
      link: `/rfqs/${rfq._id.toString()}`,
    });
    for (const sid of rfq.bidList) {
      await notifySupplier(sid, {
        title: '24h Deadline Reminder',
        message: `Reminder: "${rfq.title}" closes within 24 hours.`,
        link: `/rfqs/${rfq._id.toString()}`,
      });
    }
  }

  // 2. Auto-close RFQs past their deadline
  const toClose = await Rfq.find({
    status: 'sent',
    deadline: { $lte: currentTime },
  });

  for (const rfq of toClose) {
    rfq.status = 'closed';
    await rfq.save();

    console.log(`[deadline] Auto-closed RFQ "${rfq.title}" (${rfq._id})`);

    await AuditLog.create({
      actorRole: 'system',
      action: 'rfq.auto_closed',
      entityType: 'rfq',
      entityId: rfq._id,
      before: { status: 'sent' },
      after: { status: 'closed', deadline: rfq.deadline, simulatedNow: currentTime },
    });

    await notifyRole('buyer', {
      title: 'RFQ Auto-Closed',
      message: `"${rfq.title}" closed automatically at its deadline.`,
      link: `/rfqs/${rfq._id.toString()}`,
    });
    await notifyRole('manager', {
      title: 'RFQ Auto-Closed',
      message: `"${rfq.title}" closed automatically at its deadline.`,
      link: `/rfqs/${rfq._id.toString()}`,
    });
    for (const sid of rfq.bidList) {
      await notifySupplier(sid, {
        title: 'RFQ Closed',
        message: `Submissions for "${rfq.title}" are now closed.`,
        link: `/rfqs/${rfq._id.toString()}`,
      });
    }
  }

  return {
    remindersSent: toRemind.length,
    closedCount: toClose.length,
  };
}

// Run immediately on startup and then every 60 seconds.
export function startDeadlineJob(): void {
  processRfqDeadlines().catch((err) => {
    console.error('[deadline] Initial check failed:', err);
  });

  setInterval(() => {
    processRfqDeadlines().catch((err) => {
      console.error('[deadline] Scheduled check failed:', err);
    });
  }, 60 * 1000);
}
