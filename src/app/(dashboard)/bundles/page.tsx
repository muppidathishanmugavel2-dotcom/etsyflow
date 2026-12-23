import { getDashboardContext } from "@/lib/dashboard-data";
import { formatBytes } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { GenerateBundlesButton } from "@/components/bundles/generate-bundles-button";

export default async function BundlesPage() {
  const { supabase, user } = await getDashboardContext();
  let bundles: Array<{
    id: string;
    title: string;
    description: string | null;
    bundle_theme: string | null;
    file_count: number;
    total_size_bytes: number;
    processing_status: string;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("bundles")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    bundles = data ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Digital Bundles</h1>
          <p className="text-sm text-muted-foreground">
            Automatically group related files by topic, design, and purpose without mixing unrelated content.
          </p>
        </div>
        <GenerateBundlesButton />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Bundles ({bundles.length})</CardTitle>
          <CardDescription>Original source files are never modified.</CardDescription>
        </CardHeader>
        <CardContent>
          {bundles.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No bundles created yet. Click &ldquo;Generate Smart Bundles&rdquo; once files are downloaded.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {bundles.map((b) => (
                <div key={b.id} className="rounded-md border border-border p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm">{b.title}</div>
                    <Badge variant="secondary">{b.processing_status}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{b.description}</p>
                  <div className="text-xs text-muted-foreground">
                    {b.file_count} files • {formatBytes(b.total_size_bytes)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
