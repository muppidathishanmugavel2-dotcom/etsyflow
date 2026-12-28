import Link from "next/link";
import { getDashboardContext } from "@/lib/dashboard-data";
import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductRowActions } from "@/components/products/product-row-actions";

export default async function ProductsPage() {
  const { supabase, user } = await getDashboardContext();
  let products: Array<{
    id: string;
    title: string;
    price_cents: number;
    currency: string;
    ai_confidence: number | null;
    validation_status: string;
    processing_status: string;
    ownership_verified: boolean;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("products")
      .select("id, title, price_cents, currency, ai_confidence, validation_status, processing_status, ownership_verified")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50);
    products = data ?? [];
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Product Catalog</h1>
          <p className="text-sm text-muted-foreground">
            Prepare download packages, generate preview images, and publish to Etsy.
          </p>
        </div>
        <Link href="/products/new">
          <Button size="sm">AI Product Generator</Button>
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Products ({products.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {products.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No products generated yet. Use the AI Product Generator or Digital Bundles to create products.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-4">Title</th>
                    <th className="py-2 pr-4">Price</th>
                    <th className="py-2 pr-4">Confidence</th>
                    <th className="py-2 pr-4">Validation</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id} className="border-b border-border/60">
                      <td className="py-2.5 pr-4 font-medium max-w-[280px] truncate">{p.title}</td>
                      <td className="py-2.5 pr-4">{formatCurrency(p.price_cents, p.currency)}</td>
                      <td className="py-2.5 pr-4 text-xs">
                        {p.ai_confidence !== null ? `${Math.round(p.ai_confidence * 100)}%` : "—"}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge
                          variant={
                            p.validation_status === "valid"
                              ? "success"
                              : p.validation_status === "quarantined" || p.validation_status === "failed"
                              ? "destructive"
                              : "secondary"
                          }
                        >
                          {p.validation_status}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge variant="outline">{p.processing_status}</Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <ProductRowActions productId={p.id} priceCents={p.price_cents} />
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
