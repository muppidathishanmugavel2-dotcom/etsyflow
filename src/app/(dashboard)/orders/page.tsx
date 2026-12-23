import { getDashboardContext } from "@/lib/dashboard-data";
import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function OrdersPage() {
  const { supabase, user } = await getDashboardContext();
  let orders: Array<{
    id: string;
    etsy_receipt_id: number;
    purchased_at: string;
    gross_amount_cents: number;
    refund_amount_cents: number;
    estimated_fees_cents: number;
    net_revenue_cents: number;
    currency: string;
    order_status: string;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("orders")
      .select("*")
      .eq("user_id", user.id)
      .order("purchased_at", { ascending: false })
      .limit(100);
    orders = data ?? [];
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Orders & Sales</h1>
        <p className="text-sm text-muted-foreground">
          Incremental Etsy receipt synchronization. Customer personal data is omitted for privacy.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Order History ({orders.length})</CardTitle>
          <CardDescription>Estimated fees are displayed separately from gross sales.</CardDescription>
        </CardHeader>
        <CardContent>
          {orders.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No Etsy orders synchronized yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-4">Receipt ID</th>
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">Gross</th>
                    <th className="py-2 pr-4">Est. Fees</th>
                    <th className="py-2 pr-4">Est. Net</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} className="border-b border-border/60">
                      <td className="py-2.5 pr-4 font-mono text-xs">{o.etsy_receipt_id}</td>
                      <td className="py-2.5 pr-4 text-xs">
                        {new Date(o.purchased_at).toLocaleDateString()}
                      </td>
                      <td className="py-2.5 pr-4">{formatCurrency(o.gross_amount_cents, o.currency)}</td>
                      <td className="py-2.5 pr-4 text-muted-foreground">
                        {formatCurrency(o.estimated_fees_cents, o.currency)}
                      </td>
                      <td className="py-2.5 pr-4 font-medium">
                        {formatCurrency(o.net_revenue_cents, o.currency)}
                      </td>
                      <td className="py-2.5">
                        <Badge variant="secondary">{o.order_status}</Badge>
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
