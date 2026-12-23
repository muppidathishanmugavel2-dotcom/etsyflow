import { getDashboardContext } from "@/lib/dashboard-data";
import { getConfigStatus } from "@/lib/env";
import { SettingsForm } from "@/components/settings/settings-form";

export default async function SettingsPage() {
  const config = getConfigStatus();
  const { supabase, user } = await getDashboardContext();

  let settings: Record<string, unknown> | null = null;
  let sellerRightsConfirmed = false;

  if (supabase && user) {
    const [sRes, pRes] = await Promise.all([
      supabase.from("app_settings").select("*").eq("user_id", user.id).maybeSingle(),
      supabase
        .from("profiles")
        .select("seller_rights_confirmed")
        .eq("id", user.id)
        .maybeSingle(),
    ]);
    settings = sRes.data;
    sellerRightsConfirmed = pRes.data?.seller_rights_confirmed ?? false;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Configure AI parameters, pricing bounds, Etsy sandbox safety, and seller rights compliance.
        </p>
      </div>

      <SettingsForm
        initialSettings={settings}
        initialSellerRightsConfirmed={sellerRightsConfirmed}
        config={config}
      />
    </div>
  );
}
