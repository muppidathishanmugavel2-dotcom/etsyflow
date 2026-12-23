import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { publishProductToEtsy } from "@/lib/publishing/engine";
import { toErrorResponse } from "@/lib/errors";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id: productId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { activate?: boolean };
    const result = await publishProductToEtsy({
      userId: user.id,
      productId,
      activate: Boolean(body.activate),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
