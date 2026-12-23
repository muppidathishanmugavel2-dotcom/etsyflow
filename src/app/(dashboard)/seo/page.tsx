import { getDashboardContext } from "@/lib/dashboard-data";
import { validateEtsySeo } from "@/lib/seo/etsy-seo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function SeoPage() {
  const { supabase, user } = await getDashboardContext();
  let products: Array<{
    id: string;
    title: string;
    seo_title: string | null;
    description: string | null;
    etsy_tags: unknown;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("products")
      .select("id, title, seo_title, description, etsy_tags")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(50);
    products = data ?? [];
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">SEO Manager</h1>
        <p className="text-sm text-muted-foreground">
          Validate Etsy titles (≤140 chars), tags (≤13 tags, ≤20 chars each), and natural keyword coverage.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Product SEO Audit</CardTitle>
          <CardDescription>Real-time validation against Etsy listing limits</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {products.length === 0 ? (
            <p className="text-sm text-muted-foreground">No products to audit yet.</p>
          ) : (
            products.map((p) => {
              const tags = Array.isArray(p.etsy_tags) ? (p.etsy_tags as string[]) : [];
              const seoTitle = p.seo_title || p.title;
              const check = validateEtsySeo({
                title: seoTitle,
                description: p.description || "",
                tags,
              });
              return (
                <div key={p.id} className="rounded-md border border-border p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium text-sm">{seoTitle}</div>
                    <Badge variant={check.valid ? "success" : "warning"}>
                      {check.valid ? "SEO Valid" : `${check.issues.length} issue(s)`}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Title length: {seoTitle.length}/140 • Tags: {tags.length}/13
                  </div>
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((t) => (
                        <Badge key={t} variant="outline">{t}</Badge>
                      ))}
                    </div>
                  )}
                  {!check.valid && (
                    <ul className="list-disc pl-5 text-xs text-amber-700 dark:text-amber-400">
                      {check.issues.map((iss) => (
                        <li key={iss}>{iss}</li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
