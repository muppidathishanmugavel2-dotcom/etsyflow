import { getAnalyticsData, getOverviewStats } from "@/lib/dashboard-data";
import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const params = await searchParams;
  const days = Math.min(365, Math.max(7, Number(params.days ?? 30)));

  const [stats, { completedJobs, failedJobs, ordersInRange }] = await Promise.all([
    getOverviewStats(),
    getAnalyticsData(days),
  ]);

  const totalJobs = completedJobs + failedJobs;
  const successRate = totalJobs > 0 ? Math.round((completedJobs / totalJobs) * 100) : 100;
  const rangeSalesCents = ordersInRange.reduce((s, o) => s + (o.gross_amount_cents ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Analytics</h1>
          <p className="text-sm text-muted-foreground">
            Performance metrics computed directly from live PostgreSQL records (last {days} days).
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          {[7, 30, 90].map((d) => (
            <a
              key={d}
              href={`/analytics?days=${d}`}
              className={`rounded-md border px-3 py-1.5 ${
                days === d ? "border-primary bg-primary/10 text-primary font-medium" : "border-border"
              }`}
            >
              {d}d
            </a>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Sales ({days}d)</CardDescription>
            <CardTitle className="text-2xl">
              {formatCurrency(rangeSalesCents, stats.currency)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Orders ({days}d)</CardDescription>
            <CardTitle className="text-2xl">{ordersInRange.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Job Success Rate ({days}d)</CardDescription>
            <CardTitle className="text-2xl">{successRate}%</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Etsy Listings</CardDescription>
            <CardTitle className="text-2xl">{stats.activeListings}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pipeline & Revenue Breakdown</CardTitle>
          <CardDescription>
            Real-time funnel from scanned Drive files to published Etsy listings
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {[
            { label: "Drive Files Discovered", count: stats.filesDiscovered },
            { label: "Files Imported to Storage", count: stats.filesImported },
            { label: "Products Generated", count: stats.productsGenerated },
            { label: "Products Published", count: stats.productsPublished },
          ].map((step) => {
            const pct =
              stats.filesDiscovered > 0
                ? Math.min(100, Math.round((step.count / stats.filesDiscovered) * 100))
                : 0;
            return (
              <div key={step.label} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>{step.label}</span>
                  <span className="font-medium">{step.count.toLocaleString()}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
