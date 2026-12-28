import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { prepareProductAssets } from "@/lib/packaging/prepare-product";
import { toErrorResponse } from "@/lib/errors";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id: productId } = await context.params;
    const result = await prepareProductAssets(user.id, productId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
