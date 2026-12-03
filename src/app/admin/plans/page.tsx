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
  const rows = plans.map(planRow);
  return (
    <div>
      <PageHeader title="Service plans" description="Create and manage monthly service plans. Payments are recorded manually by an administrator.">
        <NewPlanButton />
      </PageHeader>
      <HomepageStatus plans={rows} />

      <section className="mb-10">
        <h2 className="mb-3 font-display text-lg font-semibold">Plans</h2>
        <PlansList plans={rows} counts={Object.fromEntries(counts.map((c) => [String(c._id), c.n]))} />
      </section>
      <p className="text-sm text-muted">No payment gateway is connected. Record received payments from the Payments section in the admin dashboard.</p>
    </div>
  );
}

/** Says whether the homepage "Plans" section is showing, and what to do when it isn't. */
function HomepageStatus({ plans }: { plans: ReturnType<typeof planRow>[] }) {
  const shown = plans.filter((p) => p.showOnSite && Object.keys(p.prices).length > 0);
  const featured = shown.filter((p) => p.featured).length;
  if (!shown.length)
    return (
      <div className="mb-8 rounded-2xl border border-brass/50 bg-brass/10 p-4 text-sm">
        <p className="font-semibold text-brass">The homepage “Plans” section is hidden</p>
        <p className="mt-1 text-muted">
          No plan is set to appear there yet. Press <b>Edit</b> on a plan, tick <b>Show on homepage</b> under <i>Homepage pricing section</i>, and save. The section and its menu link appear straight away.
        </p>
      </div>
    );
  return (
    <div className="mb-8 rounded-2xl border border-accent/40 bg-accent/10 p-4 text-sm">
      <p className="font-semibold text-accent-fg">
        Showing on your homepage: {shown.map((p) => p.name).join(', ')}
      </p>
      {featured > 1 && <p className="mt-1 text-muted">More than one plan is marked “Most popular”. Keep it on one, so the highlight means something.</p>}
    </div>
  );
}
