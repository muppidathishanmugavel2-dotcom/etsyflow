import { getDashboardContext } from "@/lib/dashboard-data";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AutomationControls } from "@/components/automation/automation-controls";

export default async function AutomationPage() {
  const { supabase, user } = await getDashboardContext();
  let settings: {
    automation_paused: boolean;
    publishing_paused: boolean;
    publishing_mode: string;
    daily_publishing_limit: number;
    min_ai_confidence: number;
  } | null = null;
  let recentJobs: Array<{
    id: string;
    queue_name: string;
    job_type: string;
    processing_status: string;
    retry_count: number;
    error_message: string | null;
    created_at: string;
  }> = [];

  if (supabase && user) {
    const [sRes, jRes] = await Promise.all([
      supabase.from("app_settings").select("*").eq("user_id", user.id).maybeSingle(),
      supabase
        .from("sync_jobs")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    settings = sRes.data;
    recentJobs = jRes.data ?? [];
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Automation Rules & Control Center</h1>
        <p className="text-sm text-muted-foreground">
          Pause or resume PGMQ background workers without losing queued jobs, or retry failed tasks.
        </p>
      </div>

      <AutomationControls
        automationPaused={settings?.automation_paused ?? false}
        publishingPaused={settings?.publishing_paused ?? false}
        publishingMode={settings?.publishing_mode ?? "generate_and_queue"}
        dailyLimit={settings?.daily_publishing_limit ?? 10}
      />

      <Card>
        <CardHeader>
          <CardTitle>Recent Background Jobs (PGMQ)</CardTitle>
          <CardDescription>Latest 20 jobs across all 10 independent queues</CardDescription>
        </CardHeader>
        <CardContent>
          {recentJobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No background jobs recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {recentJobs.map((j) => (
                <div
                  key={j.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border border-border p-3 text-xs"
                >
                  <div>
                    <span className="font-semibold">{j.queue_name}</span> • {j.job_type} • Retries:{" "}
                    {j.retry_count}
                    {j.error_message && (
                      <div className="text-destructive mt-1">{j.error_message}</div>
                    )}
                  </div>
                  <Badge
                    variant={
                      j.processing_status === "completed"
                        ? "success"
                        : j.processing_status === "failed" || j.processing_status === "dead_letter"
                        ? "destructive"
                        : "secondary"
                    }
                  >
                    {j.processing_status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
