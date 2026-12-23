import { NextResponse } from "next/server";
import { getConfigStatus } from "@/lib/env";

export async function GET() {
  const status = getConfigStatus();
  return NextResponse.json({
    ok: true,
    service: "etsyflow",
    timestamp: new Date().toISOString(),
    config: status,
  });
}
