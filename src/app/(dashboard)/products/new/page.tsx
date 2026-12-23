import { getDashboardContext } from "@/lib/dashboard-data";
import { AIProductGeneratorClient } from "@/components/products/ai-product-generator-client";

export default async function NewProductPage() {
  const { supabase, user } = await getDashboardContext();
  let files: Array<{
    id: string;
    original_name: string;
    original_folder: string;
    file_kind: string;
    file_size: number;
  }> = [];

  if (supabase && user) {
    const { data } = await supabase
      .from("files")
      .select("id, original_name, original_folder, file_kind, file_size")
      .eq("user_id", user.id)
      .in("processing_status", ["downloaded", "analyzed", "pending"])
      .eq("is_duplicate", false)
      .neq("file_kind", "unsupported")
      .order("created_at", { ascending: false })
      .limit(100);
    files = data ?? [];
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">AI Product Generator</h1>
        <p className="text-sm text-muted-foreground">
          Select verified files to generate an Etsy-ready digital product, SEO tags, and pricing recommendation.
        </p>
      </div>

      <AIProductGeneratorClient files={files} />
    </div>
  );
}
