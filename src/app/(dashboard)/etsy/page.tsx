import { getDashboardContext } from "@/lib/dashboard-data";
import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function EtsyListingsPage() {
  const { supabase, user } = await getDashboardContext();
  let listings: Array<{
    id: string;
    etsy_listing_id: number;
    title: string;
    state: string;
    listing_type: string;
    price_cents: number;
    currency: string;
    views: number;
    num_favorers: number;
    url: string | null;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("etsy_listings")
      .select("*")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(100);
    listings = data ?? [];
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Etsy Listings</h1>
        <p className="text-sm text-muted-foreground">
          Synchronized digital listings on your connected Etsy shop.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Listings ({listings.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {listings.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No Etsy listings synchronized yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-4">Etsy ID</th>
                    <th className="py-2 pr-4">Title</th>
                    <th className="py-2 pr-4">Price</th>
                    <th className="py-2 pr-4">Views</th>
                    <th className="py-2 pr-4">Favorites</th>
                    <th className="py-2">State</th>
                  </tr>
                </thead>
                <tbody>
                  {listings.map((l) => (
                    <tr key={l.id} className="border-b border-border/60">
                      <td className="py-2.5 pr-4 font-mono text-xs">{l.etsy_listing_id}</td>
                      <td className="py-2.5 pr-4 font-medium max-w-[300px] truncate">{l.title}</td>
                      <td className="py-2.5 pr-4">{formatCurrency(l.price_cents, l.currency)}</td>
                      <td className="py-2.5 pr-4">{l.views}</td>
                      <td className="py-2.5 pr-4">{l.num_favorers}</td>
                      <td className="py-2.5">
                        <Badge variant={l.state === "active" ? "success" : "secondary"}>
                          {l.state}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
