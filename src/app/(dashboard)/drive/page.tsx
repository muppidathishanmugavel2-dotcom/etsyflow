import { getDashboardContext } from "@/lib/dashboard-data";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DriveFolderScanner } from "@/components/drive/drive-folder-scanner";
import { RemoveDriveSourceButton } from "@/components/drive/remove-drive-source-button";

export default async function DrivePage() {
  const { supabase, user } = await getDashboardContext();

  let sources: Array<{
    id: string;
    drive_folder_id: string;
    folder_name: string;
    folder_path: string;
    processing_status: string;
    total_files_discovered: number;
    total_files_imported: number;
    last_synced_at: string | null;
  }> = [];
  let isConnected = false;

  if (supabase && user) {
    const [{ data: intData }, { data: srcData }] = await Promise.all([
      supabase
        .from("integrations")
        .select("status")
        .eq("user_id", user.id)
        .eq("provider", "google_drive")
        .maybeSingle(),
      supabase
        .from("drive_sources")
        .select("*")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false }),
    ]);
    isConnected = intData?.status === "connected";
    sources = srcData ?? [];
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Google Drive Import</h1>
        <p className="text-sm text-muted-foreground">
          Select folders to scan and stream 1,000–5,000 files into Supabase Storage with incremental sync.
        </p>
      </div>

      <DriveFolderScanner isConnected={isConnected} />

      <Card>
        <CardHeader>
          <CardTitle>Configured Drive Sources</CardTitle>
          <CardDescription>Folders tracked for bulk import and incremental changes</CardDescription>
        </CardHeader>
        <CardContent>
          {sources.length === 0 ? (
            <p className="text-sm text-muted-foreground">No folders queued yet.</p>
          ) : (
            <div className="space-y-3">
              {sources.map((src) => (
                <div
                  key={src.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border border-border p-3"
                >
                  <div>
                    <div className="font-medium text-sm">{src.folder_name}</div>
                    <div className="text-xs text-muted-foreground">
                      ID: {src.drive_folder_id} • Path: {src.folder_path}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted-foreground">
                      {src.total_files_imported}/{src.total_files_discovered} imported
                    </span>
                    <Badge variant={src.processing_status === "failed" ? "destructive" : "default"}>
                      {src.processing_status}
                    </Badge>
                    <RemoveDriveSourceButton sourceId={src.id} />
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
