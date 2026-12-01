'use server';

import { isValidObjectId } from 'mongoose';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '../auth';
import { connectDB } from '../db';
import { logEvent } from '../events';
import { ClientEvent } from '../models/ClientEvent';
import { Subscription } from '../models/Subscription';
import { User } from '../models/User';
import { translateTexts, translationProvider, TARGETS } from '../translate';
import type { ActionResult } from '../types';
import { siteStateFor, syncSite, suspendSite: waasSuspendSite, setGracePeriod: waasSetGracePeriod } from '../waas';

const fail = (error: string): ActionResult => ({ ok: false, error });
const refresh = () => {
  revalidatePath('/admin', 'layout');
  revalidatePath('/portal');
};

/** Takes a client's website offline by hand (or lifts that). It holds until you change it. */
export async function suspendSite(subId: string, suspend: boolean): Promise<ActionResult> {
  await requireAdmin();
  if (!isValidObjectId(subId)) return fail('Subscription not found.');
  await connectDB();
  await Subscription.updateOne({ _id: subId }, { siteOverride: suspend ? 'suspend' : 'none' });
  await syncSite(subId);
  refresh();
  return { ok: true, message: suspend ? 'Website suspended. It shows the maintenance page within a minute.' : 'Manual suspension lifted.' };
}

/** Sets a custom maintenance message shown on the neutral maintenance page. */
export async function setMaintenanceMessage(subId: string, message: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isValidObjectId(subId)) return fail('Subscription not found.');
  if (message.length > 500) return fail('Message too long (max 500 characters).');
  await connectDB();
  await Subscription.updateOne({ _id: subId }, { maintenanceMessage: message.trim() });
  refresh();
  return { ok: true, message: message ? 'Maintenance message updated.' : 'Maintenance message cleared.' };
}

/** Sets an emergency grace period (exceptional use only). Default is 0 = immediate suspension. */
export async function setGracePeriod(subId: string, days: number, until: Date | null): Promise<ActionResult> {
  await requireAdmin();
  if (!isValidObjectId(subId)) return fail('Subscription not found.');
  if (!Number.isInteger(days) || days < 0 || days > 60) return fail('Grace days must be 0–60.');
  if (until && until.getTime() <= Date.now()) return fail('Grace until date must be in the future.');
  await connectDB();
  await Subscription.updateOne({ _id: subId }, { graceDays: days, graceUntil: until });
  await syncSite(subId);
  refresh();
  if (days === 0 && !until) return { ok: true, message: 'Emergency grace period cleared. Site suspends immediately when overdue.' };
  return { ok: true, message: `Emergency grace period set: ${days} day${days === 1 ? '' : 's'}${until ? ` (until ${until.toISOString()})` : ''}.` };
}

const noteSchema = z.object({ title: z.string().trim().min(2, 'Write a short title.').max(120), body: z.string().trim().max(1000).default(''), email: z.string().optional() });

/** Posts your own message to a client's Updates feed (translated automatically when a translator is set up). */
export async function postUpdate(clientId: string, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  if (!isValidObjectId(clientId)) return fail('Client not found.');
  const p = noteSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fail(p.error.issues[0]!.message);
  await connectDB();
  if (!(await User.exists({ _id: clientId, role: 'client' }))) return fail('Client not found.');
  const translations: Record<string, { title: string; body: string }> = {};
  if (translationProvider()) {
    for (const l of TARGETS) {
      try {
        const [title, body] = await translateTexts([p.data.title, p.data.body], l);
        translations[l] = { title: title ?? '', body: body ?? '' };
      } catch {
        break; // the English still goes out
      }
    }
  }
  await logEvent({ client: clientId, type: 'note', by: 'admin', title: p.data.title, body: p.data.body, translations, email: p.data.email === 'on' });
  refresh();
  return { ok: true, message: p.data.email === 'on' ? 'Update posted and emailed.' : 'Update posted.' };
}

export async function deleteUpdate(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isValidObjectId(id)) return fail('Update not found.');
  await connectDB();
  await ClientEvent.deleteOne({ _id: id });
  refresh();
  return { ok: true, message: 'Update removed.' };
}
