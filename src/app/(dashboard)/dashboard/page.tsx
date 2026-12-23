import Link from "next/link";
import { getOverviewStats } from "@/lib/dashboard-data";
import { getConfigStatus } from "@/lib/env";
import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default async function DashboardPage() {
  const [stats, config] = await Promise.all([getOverviewStats(), Promise.resolve(getConfigStatus())]);

  const metrics = [
    { label: "Drive Files Discovered", value: stats.filesDiscovered.toLocaleString() },
    { label: "Files Imported", value: stats.filesImported.toLocaleString() },
    { label: "Files Processed", value: stats.filesProcessed.toLocaleString() },
    { label: "Duplicates Detected", value: stats.duplicatesDetected.toLocaleString() },
    { label: "Products Generated", value: stats.productsGenerated.toLocaleString() },
    { label: "Bundles Generated", value: stats.bundlesGenerated.toLocaleString() },
    { label: "Awaiting Validation", value: stats.awaitingValidation.toLocaleString() },
    { label: "Products Published", value: stats.productsPublished.toLocaleString() },
    { label: "Active Etsy Listings", value: stats.activeListings.toLocaleString() },
    { label: "Failed Jobs", value: stats.failedJobs.toLocaleString() },
    { label: "Total Orders", value: stats.totalOrders.toLocaleString() },
    { label: "Gross Sales", value: formatCurrency(stats.totalSalesCents, stats.currency) },
    { label: "Est. Net Revenue", value: formatCurrency(stats.estimatedNetCents, stats.currency) },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Live overview of your Google Drive import, AI catalog, and Etsy publishing pipeline.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/drive">
            <Button variant="outline" size="sm">Import Drive Files</Button>
          </Link>
          <Link href="/products/new">
            <Button size="sm">Generate Product</Button>
          </Link>
        </div>
      </div>

      {config.missingRequired.length > 0 && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="text-amber-700 dark:text-amber-400">
              Environment Setup Required
            </CardTitle>
            <CardDescription>
              Add these variables to <code>.env</code> and apply Supabase migrations to enable live sync:
              {" "}{config.missingRequired.join(", ")}
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((m) => (
          <Card key={m.label}>
            <CardHeader className="pb-2">
              <CardDescription>{m.label}</CardDescription>
              <CardTitle className="text-2xl">{m.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Pipeline Readiness</CardTitle>
            <CardDescription>Current integration and safety configuration</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span>Supabase PostgreSQL & Storage</span>
              <Badge variant={config.supabaseConfigured ? "success" : "warning"}>
                {config.supabaseConfigured ? "Configured" : "Pending"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Google Drive OAuth</span>
              <Badge variant={config.googleConfigured ? "success" : "warning"}>
                {config.googleConfigured ? "Configured" : "Pending"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Etsy Open API v3</span>
              <Badge variant={config.etsyConfigured ? "success" : "warning"}>
                {config.etsyConfigured ? "Configured" : "Pending"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>AI Provider ({config.aiProvider} / {config.aiModel})</span>
              <Badge variant={config.aiConfigured ? "success" : "warning"}>
                {config.aiConfigured ? "Configured" : "Pending"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Publishing Safety</span>
              <Badge variant={config.sandboxMode ? "warning" : "success"}>
                {config.sandboxMode ? "Sandbox (Dry Run)" : "Live Publishing Enabled"}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
            <CardDescription>Jump to key operational workflows</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            <Link href="/integrations">
              <Button variant="outline" className="w-full justify-start">Connect Google & Etsy</Button>
            </Link>
            <Link href="/files">
              <Button variant="outline" className="w-full justify-start">Inspect Scanned Files</Button>
            </Link>
            <Link href="/bundles">
              <Button variant="outline" className="w-full justify-start">Digital Bundles</Button>
            </Link>
            <Link href="/publishing">
              <Button variant="outline" className="w-full justify-start">Publishing Queue</Button>
            </Link>
            <Link href="/automation">
              <Button variant="outline" className="w-full justify-start">Automation Controls</Button>
            </Link>
            <Link href="/analytics">
              <Button variant="outline" className="w-full justify-start">View Analytics</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
