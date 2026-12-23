import { getDashboardContext } from "@/lib/dashboard-data";
import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function CategoriesPage() {
  const { supabase, user } = await getDashboardContext();
  let categories: Array<{
    id: string;
    name: string;
    slug: string;
    etsy_taxonomy_id: number | null;
    default_price_cents: number | null;
    is_allowed: boolean;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("categories")
      .select("*")
      .eq("user_id", user.id)
      .order("name", { ascending: true });
    categories = data ?? [];
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Categories</h1>
        <p className="text-sm text-muted-foreground">
          Product categories, Etsy taxonomy mappings, and category-level default pricing.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Configured Categories</CardTitle>
          <CardDescription>
            Categories are automatically suggested during file scanning and AI generation.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No custom categories saved yet. Categories are created automatically as products are generated.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {categories.map((cat) => (
                <div key={cat.id} className="rounded-md border border-border p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm">{cat.name}</span>
                    <Badge variant={cat.is_allowed ? "success" : "destructive"}>
                      {cat.is_allowed ? "Allowed" : "Excluded"}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Taxonomy ID: {cat.etsy_taxonomy_id ?? "Default (2078)"} • Default Price:{" "}
                    {cat.default_price_cents ? formatCurrency(cat.default_price_cents) : "Auto"}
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
