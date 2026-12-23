import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function getDashboardContext() {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { supabase: null, user: null };
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function getOverviewStats() {
  const { supabase, user } = await getDashboardContext();
  if (!supabase || !user) {
    return {
      configured: Boolean(supabase),
      filesDiscovered: 0,
      filesImported: 0,
      filesProcessed: 0,
      duplicatesDetected: 0,
      productsGenerated: 0,
      bundlesGenerated: 0,
      awaitingValidation: 0,
      productsPublished: 0,
      failedJobs: 0,
      activeListings: 0,
      totalOrders: 0,
      totalSalesCents: 0,
      estimatedNetCents: 0,
      currency: "USD",
    };
  }

  const [
    filesDiscovered,
    filesImported,
    filesProcessed,
    duplicatesDetected,
    productsGenerated,
    bundlesGenerated,
    awaitingValidation,
    productsPublished,
    failedJobs,
    activeListings,
    ordersData,
    settingsData,
  ] = await Promise.all([
    supabase.from("files").select("*", { count: "exact", head: true }).eq("user_id", user.id),
    supabase
      .from("files")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .not("storage_path", "is", null),
    supabase
      .from("files")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .in("processing_status", ["downloaded", "analyzed"]),
    supabase
      .from("files")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("is_duplicate", true),
    supabase.from("products").select("*", { count: "exact", head: true }).eq("user_id", user.id),
    supabase.from("bundles").select("*", { count: "exact", head: true }).eq("user_id", user.id),
    supabase
      .from("products")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("validation_status", "pending"),
    supabase
      .from("products")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("processing_status", "published"),
    supabase
      .from("sync_jobs")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .in("processing_status", ["failed", "dead_letter"]),
    supabase
      .from("etsy_listings")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("state", "active"),
    supabase
      .from("orders")
      .select("gross_amount_cents, net_revenue_cents, currency")
      .eq("user_id", user.id),
    supabase
      .from("app_settings")
      .select("default_currency")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const orders = ordersData.data ?? [];
  const totalSalesCents = orders.reduce((sum, o) => sum + (o.gross_amount_cents ?? 0), 0);
  const estimatedNetCents = orders.reduce((sum, o) => sum + (o.net_revenue_cents ?? 0), 0);

  return {
    configured: true,
    filesDiscovered: filesDiscovered.count ?? 0,
    filesImported: filesImported.count ?? 0,
    filesProcessed: filesProcessed.count ?? 0,
    duplicatesDetected: duplicatesDetected.count ?? 0,
    productsGenerated: productsGenerated.count ?? 0,
    bundlesGenerated: bundlesGenerated.count ?? 0,
    awaitingValidation: awaitingValidation.count ?? 0,
    productsPublished: productsPublished.count ?? 0,
    failedJobs: failedJobs.count ?? 0,
    activeListings: activeListings.count ?? 0,
    totalOrders: orders.length,
    totalSalesCents,
    estimatedNetCents,
    currency: settingsData.data?.default_currency ?? "USD",
  };
}

export async function getAnalyticsData(days: number) {
  const since = new Date(Date.now() - days * 86400 * 1000).toISOString();
  const { supabase, user } = await getDashboardContext();
  let completedJobs = 0;
  let failedJobs = 0;
  let ordersInRange: Array<{ purchased_at: string; gross_amount_cents: number }> = [];

  if (supabase && user) {
    const [jobsRes, ordersRes] = await Promise.all([
      supabase
        .from("sync_jobs")
        .select("processing_status")
        .eq("user_id", user.id)
        .gte("created_at", since),
      supabase
        .from("orders")
        .select("purchased_at, gross_amount_cents")
        .eq("user_id", user.id)
        .gte("purchased_at", since),
    ]);

    for (const j of jobsRes.data ?? []) {
      if (j.processing_status === "completed") completedJobs++;
      if (j.processing_status === "failed" || j.processing_status === "dead_letter") failedJobs++;
    }
    ordersInRange = ordersRes.data ?? [];
  }

  return { completedJobs, failedJobs, ordersInRange };
}
