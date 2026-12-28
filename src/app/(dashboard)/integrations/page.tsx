import { getDashboardContext } from "@/lib/dashboard-data";
import { getConfigStatus } from "@/lib/env";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DisconnectButton } from "@/components/integrations/disconnect-button";

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string }>;
}) {
  const params = await searchParams;
  const config = getConfigStatus();
  const { supabase, user } = await getDashboardContext();

  let googleConn: { status: string; account_identifier?: string; last_verified_at?: string } | null = null;
  let etsyConn: { status: string; account_identifier?: string; last_verified_at?: string; metadata?: Record<string, unknown> } | null = null;

  if (supabase && user) {
    const { data } = await supabase
      .from("integrations")
      .select("provider, status, account_identifier, last_verified_at, metadata")
      .eq("user_id", user.id);
    for (const row of data ?? []) {
      if (row.provider === "google_drive") googleConn = row;
      if (row.provider === "etsy") etsyConn = row;
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Integrations</h1>
        <p className="text-sm text-muted-foreground">
          Connect Google Drive (read-only OAuth 2.0) and your Etsy Shop (Open API v3 OAuth 2.0 + PKCE).
        </p>
      </div>

      {params.connected && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
          Successfully connected {params.connected.replace("_", " ")}.
        </div>
      )}
      {params.error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          Integration error: {params.error}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Google Drive</CardTitle>
              <Badge variant={googleConn?.status === "connected" ? "success" : "secondary"}>
                {googleConn?.status ?? "disconnected"}
              </Badge>
            </div>
            <CardDescription>
              Read-only access (`drive.readonly`) to scan and stream 1,000–5,000 files into Supabase Storage.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="text-xs text-muted-foreground space-y-1">
              <div>OAuth Credentials: {config.googleConfigured ? "Configured" : "Missing GOOGLE_CLIENT_ID / SECRET"}</div>
              {googleConn?.account_identifier && <div>Connected Account: {googleConn.account_identifier}</div>}
            </div>
            <div className="flex gap-2">
              {config.googleConfigured ? (
                <a href="/api/integrations/google/connect">
                  <Button>
                    {googleConn?.status === "connected" ? "Reconnect Google Drive" : "Connect Google Drive"}
                  </Button>
                </a>
              ) : (
                <Button disabled title="Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel">
                  Connect Google Drive
                </Button>
              )}
              {googleConn?.status === "connected" && (
                <DisconnectButton endpoint="/api/integrations/google/disconnect" label="Disconnect" />
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Etsy Open API v3</CardTitle>
              <Badge variant={etsyConn?.status === "connected" ? "success" : "secondary"}>
                {etsyConn?.status ?? "disconnected"}
              </Badge>
            </div>
            <CardDescription>
              Scopes: <code>listings_r</code>, <code>listings_w</code>, <code>transactions_r</code> via PKCE.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="text-xs text-muted-foreground space-y-1">
              <div>API Keystring: {config.etsyConfigured ? "Configured" : "Missing ETSY_API_KEYSTRING / SECRET"}</div>
              {etsyConn?.account_identifier && <div>Shop: {etsyConn.account_identifier}</div>}
            </div>
            <div className="flex gap-2">
              {config.etsyConfigured ? (
                <a href="/api/integrations/etsy/connect">
                  <Button>
                    {etsyConn?.status === "connected" ? "Reconnect Etsy Shop" : "Connect Etsy Shop"}
                  </Button>
                </a>
              ) : (
                <Button disabled title="Configure ETSY_API_KEYSTRING and ETSY_SHARED_SECRET in Vercel">
                  Connect Etsy Shop
                </Button>
              )}
              {etsyConn?.status === "connected" && (
                <DisconnectButton endpoint="/api/integrations/etsy/disconnect" label="Disconnect" />
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
