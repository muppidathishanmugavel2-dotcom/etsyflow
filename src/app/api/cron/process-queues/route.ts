import { NextRequest, NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { processQueueWorkers } from "@/lib/queues/worker";

function verifyCronSecret(request: NextRequest): boolean {
  const { CRON_SECRET } = getServerEnv();
  if (!CRON_SECRET) return false;
  const authHeader = request.headers.get("authorization");
  return authHeader === `Bearer ${CRON_SECRET}`;
}

export async function GET(request: NextRequest) {
  if (!verifyCronSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await processQueueWorkers();
  return NextResponse.json({ ok: true, ...result });
}
