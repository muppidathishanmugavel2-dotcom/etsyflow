import { getDashboardContext } from "@/lib/dashboard-data";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function ActivityPage() {
  const { supabase, user } = await getDashboardContext();
  let logs: Array<{
    id: string;
    level: string;
    category: string;
    action: string;
    message: string;
    created_at: string;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("activity_logs")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);
    logs = data ?? [];
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Activity Logs</h1>
        <p className="text-sm text-muted-foreground">
          Protected audit trail of scans, AI generations, packaging, publishing, and errors.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Events ({logs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">No activity logged yet.</p>
          ) : (
            <div className="space-y-2">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border border-border p-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-medium text-sm">{log.message}</div>
                    <div className="text-muted-foreground">
                      {log.category} • {log.action} • {new Date(log.created_at).toLocaleString()}
                    </div>
                  </div>
                  <Badge
                    variant={
                      log.level === "error"
                        ? "destructive"
                        : log.level === "warning"
                        ? "warning"
                        : log.level === "success"
                        ? "success"
                        : "secondary"
                    }
                  >
                    {log.level}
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
