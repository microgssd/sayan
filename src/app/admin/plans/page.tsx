import { requireAdmin } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Plan } from '@/lib/models/Plan';
import { Subscription } from '@/lib/models/Subscription';
import { planRow } from '@/lib/subscriptions';
import { PageHeader } from '@/components/admin/shell';
import { NewPlanButton, PlansList } from '@/components/admin/plans';

export const dynamic = 'force-dynamic';

export default async function PlansPage() {
  await requireAdmin();
  await connectDB();
  const [plans, counts] = await Promise.all([
    Plan.find().sort({ sortOrder: 1, createdAt: 1 }).lean(),
    Subscription.aggregate([{ $match: { plan: { $ne: null }, status: 'active' } }, { $group: { _id: '$plan', n: { $sum: 1 } } }]),
  ]);
  return (
    <div>
      <PageHeader title="Service plans" description="Create and manage monthly service plans. Payments are recorded manually by an administrator.">
        <NewPlanButton />
      </PageHeader>
      <section className="mb-10">
        <h2 className="mb-3 font-display text-lg font-semibold">Plans</h2>
        <PlansList plans={plans.map(planRow)} counts={Object.fromEntries(counts.map((c) => [String(c._id), c.n]))} />
      </section>
      <p className="text-sm text-muted">No payment gateway is connected. Record received payments from the Payments section in the admin dashboard.</p>
    </div>
  );
}
