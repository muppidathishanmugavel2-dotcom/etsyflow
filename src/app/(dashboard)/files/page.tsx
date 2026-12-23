import Link from "next/link";
import { getDashboardContext } from "@/lib/dashboard-data";
import { formatBytes } from "@/lib/utils";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

export default async function FilesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string; status?: string; page?: string }>;
}) {
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const kind = params.kind ?? "all";
  const status = params.status ?? "all";
  const page = Math.max(1, Number(params.page ?? 1));
  const pageSize = 25;

  const { supabase, user } = await getDashboardContext();

  let files: Array<{
    id: string;
    original_name: string;
    original_folder: string;
    mime_type: string;
    file_size: number;
    file_kind: string;
    processing_status: string;
    suggested_category_name: string | null;
    is_duplicate: boolean;
    drive_file_id: string;
  }> = [];
  let totalCount = 0;

  if (supabase && user) {
    let query = supabase
      .from("files")
      .select("*", { count: "exact" })
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);

    if (q) query = query.ilike("original_name", `%${q}%`);
    if (kind !== "all") query = query.eq("file_kind", kind);
    if (status !== "all") query = query.eq("processing_status", status);

    const { data, count } = await query;
    files = data ?? [];
    totalCount = count ?? 0;
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">File Manager</h1>
          <p className="text-sm text-muted-foreground">
            {totalCount.toLocaleString()} scanned digital file(s) from Google Drive.
          </p>
        </div>
        <Link href="/products/new">
          <Button size="sm">Create Product from Files</Button>
        </Link>
      </div>

      <Card>
        <CardHeader>
          <form className="grid gap-3 sm:grid-cols-4">
            <Input name="q" defaultValue={q} placeholder="Search file name..." />
            <Select name="kind" defaultValue={kind}>
              <option value="all">All file types</option>
              <option value="image">Images</option>
              <option value="design_asset">Design Assets</option>
              <option value="document">Documents</option>
              <option value="spreadsheet">Spreadsheets</option>
              <option value="archive">Archives</option>
              <option value="unsupported">Unsupported</option>
            </Select>
            <Select name="status" defaultValue={status}>
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="downloaded">Downloaded</option>
              <option value="analyzed">Analyzed</option>
              <option value="duplicate">Duplicate</option>
              <option value="unsupported">Unsupported</option>
              <option value="quarantined">Quarantined</option>
            </Select>
            <Button type="submit" variant="outline">Apply Filters</Button>
          </form>
        </CardHeader>
        <CardContent>
          {files.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No files match the current filter. Import files from Google Drive first.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-4">File Name</th>
                    <th className="py-2 pr-4">Folder</th>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Size</th>
                    <th className="py-2 pr-4">Suggested Category</th>
                    <th className="py-2 pr-4">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((f) => (
                    <tr key={f.id} className="border-b border-border/60">
                      <td className="py-2.5 pr-4 font-medium max-w-[260px] truncate">{f.original_name}</td>
                      <td className="py-2.5 pr-4 text-xs text-muted-foreground max-w-[180px] truncate">
                        {f.original_folder}
                      </td>
                      <td className="py-2.5 pr-4 text-xs">{f.file_kind}</td>
                      <td className="py-2.5 pr-4 text-xs">{formatBytes(f.file_size)}</td>
                      <td className="py-2.5 pr-4 text-xs">{f.suggested_category_name ?? "—"}</td>
                      <td className="py-2.5 pr-4">
                        <Badge
                          variant={
                            f.is_duplicate || f.processing_status === "unsupported"
                              ? "warning"
                              : f.processing_status === "quarantined"
                              ? "destructive"
                              : "secondary"
                          }
                        >
                          {f.processing_status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between pt-4 text-xs text-muted-foreground">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link href={`/files?q=${encodeURIComponent(q)}&kind=${kind}&status=${status}&page=${page - 1}`}>
                  <Button variant="outline" size="sm">Previous</Button>
                </Link>
              )}
              {page < totalPages && (
                <Link href={`/files?q=${encodeURIComponent(q)}&kind=${kind}&status=${status}&page=${page + 1}`}>
                  <Button variant="outline" size="sm">Next</Button>
                </Link>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
