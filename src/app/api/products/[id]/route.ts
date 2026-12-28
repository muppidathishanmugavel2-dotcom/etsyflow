import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { toErrorResponse } from "@/lib/errors";

const updateSchema = z.object({
  price_cents: z.number().int().min(100).max(10_000_000).optional(),
  currency: z.string().min(3).max(3).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = updateSchema.parse(await request.json());

    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const { data: etsyConn } = await supabase
      .from("integrations")
      .select("metadata")
      .eq("user_id", user.id)
      .eq("provider", "etsy")
      .maybeSingle();

    const shopCurrency = (etsyConn?.metadata as { currency?: string } | null)?.currency;
    const updates = shopCurrency && !body.currency ? { ...body, currency: shopCurrency } : body;

    const { error } = await supabase
      .from("products")
      .update(updates)
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
