import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { generateBundleProposals } from "@/lib/bundles/generator";
import { toErrorResponse } from "@/lib/errors";
import { logActivity } from "@/lib/activity";

export async function POST() {
  try {
    const user = await requireUser();
    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const { data: files, error } = await supabase
      .from("files")
      .select(
        "id, original_name, original_folder, file_kind, extension, file_size, suggested_category_name, is_duplicate, suitability_score, processing_status"
      )
      .eq("user_id", user.id)
      .not("storage_path", "is", null)
      .eq("is_duplicate", false)
      .neq("file_kind", "unsupported")
      .limit(2000);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const proposals = generateBundleProposals(
      (files ?? []).map((f) => ({
        id: f.id,
        originalName: f.original_name,
        originalFolder: f.original_folder,
        fileKind: f.file_kind,
        extension: f.extension,
        fileSize: f.file_size,
        suggestedCategoryName: f.suggested_category_name,
        isDuplicate: f.is_duplicate,
        suitabilityScore: f.suitability_score,
      }))
    );

    let created = 0;
    for (const proposal of proposals) {
      const idempotencyKey = `bundle:${user.id}:${proposal.key}`;
      const { data: existing } = await supabase
        .from("bundles")
        .select("id")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();

      if (existing) continue;

      const { data: bundleRow, error: insertErr } = await supabase
        .from("bundles")
        .insert({
          user_id: user.id,
          title: proposal.title,
          description: proposal.description,
          bundle_theme: proposal.theme,
          file_count: proposal.files.length,
          total_size_bytes: proposal.totalSizeBytes,
          processing_status: "ready",
          idempotency_key: idempotencyKey,
        })
        .select("id")
        .single();

      if (insertErr) {
        return NextResponse.json({ error: insertErr.message }, { status: 500 });
      }
      if (bundleRow) created++;
    }

    await logActivity({
      userId: user.id,
      level: "success",
      category: "bundles",
      action: "bundles_generated",
      message: `Generated ${created} new digital bundle(s) from ${files?.length ?? 0} eligible files.`,
    });

    return NextResponse.json({
      ok: true,
      eligibleFiles: files?.length ?? 0,
      proposed: proposals.length,
      created,
    });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
