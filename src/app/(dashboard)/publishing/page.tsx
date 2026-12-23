import { getDashboardContext } from "@/lib/dashboard-data";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function PublishingPage() {
  const { supabase, user } = await getDashboardContext();
  let queue: Array<{
    id: string;
    mode: string;
    processing_status: string;
    current_step: string;
    retry_count: number;
    error_message: string | null;
    products?: { title: string } | null;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("publishing_queue")
      .select("*, products:product_id(title)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50);
    queue = (data ?? []) as typeof queue;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Etsy Publishing</h1>
        <p className="text-sm text-muted-foreground">
          Monitor the 16-step background publishing workflow, retries, and quarantined items.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Publishing Queue</CardTitle>
          <CardDescription>Real-time PGMQ & publishing job status</CardDescription>
        </CardHeader>
        <CardContent>
          {queue.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No publishing jobs queued yet.
            </p>
          ) : (
            <div className="space-y-3">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border border-border p-3"
                >
                  <div>
                    <div className="font-medium text-sm">
                      {item.products?.title ?? "Untitled Product"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Mode: {item.mode} • Step: {item.current_step} • Retries: {item.retry_count}
                    </div>
                    {item.error_message && (
                      <div className="text-xs text-destructive mt-1">{item.error_message}</div>
                    )}
                  </div>
                  <Badge
                    variant={
                      item.processing_status === "completed"
                        ? "success"
                        : item.processing_status === "failed" || item.processing_status === "dead_letter"
                        ? "destructive"
                        : "secondary"
                    }
                  >
                    {item.processing_status}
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
