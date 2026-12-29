import { NextRequest, NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { enqueueJob } from "@/lib/queues/pgmq";
import { processQueueWorkers } from "@/lib/queues/worker";

export async function GET(request: NextRequest) {
  const { CRON_SECRET } = getServerEnv();
  if (!CRON_SECRET || request.headers.get("authorization") !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAdminSupabaseClient();
  if (!supabase) return NextResponse.json({ ok: false, reason: "Supabase unconfigured" });

  const { data: etsyIntegrations } = await supabase
    .from("integrations")
    .select("user_id")
    .eq("provider", "etsy")
    .eq("status", "connected");

  let queued = 0;
  for (const row of etsyIntegrations ?? []) {
    await enqueueJob({
      queueName: "order_sync",
      userId: row.user_id,
      jobType: "sync_etsy_orders",
      payload: {},
      idempotencyKey: `order-sync:${row.user_id}:${new Date().toISOString().slice(0, 13)}`,
    });
    queued++;
  }

  const workerResult = await processQueueWorkers(["order_sync"]);

  return NextResponse.json({ ok: true, queued, ...workerResult });
}
