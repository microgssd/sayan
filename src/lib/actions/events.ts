'use server';

import { requireClient } from '../auth';
import { connectDB } from '../db';
import { ClientEvent } from '../models/ClientEvent';

/** Marks the signed-in client's update feed as read. */
export async function markEventsRead(): Promise<void> {
  const session = await requireClient();
  await connectDB();
  await ClientEvent.updateMany({ client: session.sub, readAt: null }, { $set: { readAt: new Date() } });
}
