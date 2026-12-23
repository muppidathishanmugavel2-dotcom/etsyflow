import path from "node:path";

export interface BundleCandidateFile {
  id: string;
  originalName: string;
  originalFolder: string;
  fileKind: string;
  extension: string | null;
  fileSize: number;
  suggestedCategoryName: string | null;
  isDuplicate: boolean;
  suitabilityScore: number | null;
}

export interface ProposedBundle {
  key: string;
  title: string;
  theme: string;
  categoryName: string;
  description: string;
  files: BundleCandidateFile[];
  totalSizeBytes: number;
}

const MIN_BUNDLE_FILES = 3;
const MAX_BUNDLE_FILES = 100;

/**
 * Groups related, non-duplicate, supported files into meaningful digital bundles
 * by folder topic + file kind + category without mixing unrelated content.
 */
export function generateBundleProposals(files: BundleCandidateFile[]): ProposedBundle[] {
  const eligible = files.filter(
    (f) =>
      !f.isDuplicate &&
      f.fileKind !== "unsupported" &&
      (f.suitabilityScore === null || f.suitabilityScore >= 0.4)
  );

  const groups = new Map<string, BundleCandidateFile[]>();

  for (const file of eligible) {
    const folderParts = file.originalFolder
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    const topicFolder = folderParts[folderParts.length - 1] || "General";
    const category = file.suggestedCategoryName || "Uncategorized";
    const compatGroup = mapKindToCompatGroup(file.fileKind);

    const groupKey = `${topicFolder.toLowerCase()}::${category.toLowerCase()}::${compatGroup}`;
    const existing = groups.get(groupKey) ?? [];
    existing.push(file);
    groups.set(groupKey, existing);
  }

  const proposals: ProposedBundle[] = [];

  for (const [key, groupFiles] of groups.entries()) {
    if (groupFiles.length < MIN_BUNDLE_FILES) {
      continue;
    }

    // Chunk oversized groups into coherent collections of up to MAX_BUNDLE_FILES
    for (let i = 0; i < groupFiles.length; i += MAX_BUNDLE_FILES) {
      const slice = groupFiles.slice(i, i + MAX_BUNDLE_FILES);
      if (slice.length < MIN_BUNDLE_FILES) continue;

      const partSuffix = groupFiles.length > MAX_BUNDLE_FILES ? ` (Vol. ${Math.floor(i / MAX_BUNDLE_FILES) + 1})` : "";
      const sample = slice[0];
      const folderName = path.basename(sample.originalFolder || "Digital Collection") || "Digital Collection";
      const categoryName = sample.suggestedCategoryName || "Digital Assets";
      const title = formatBundleTitle(slice.length, folderName, categoryName, partSuffix);
      const totalSizeBytes = slice.reduce((acc, f) => acc + (f.fileSize || 0), 0);

      proposals.push({
        key: `${key}::${i}`,
        title,
        theme: folderName,
        categoryName,
        description: `Curated digital bundle of ${slice.length} ${categoryName.toLowerCase()} files from "${folderName}". Original quality files packaged for instant Etsy digital download.`,
        files: slice,
        totalSizeBytes,
      });
    }
  }

  return proposals;
}

function mapKindToCompatGroup(kind: string): string {
  if (kind === "image" || kind === "design_asset") return "visual";
  if (kind === "spreadsheet") return "spreadsheet";
  if (kind === "document") return "document";
  return kind;
}

function formatBundleTitle(
  count: number,
  folderName: string,
  categoryName: string,
  suffix: string
): string {
  const cleanFolder = folderName.replace(/[_-]+/g, " ").trim();
  const base =
    cleanFolder && cleanFolder.toLowerCase() !== "general" && cleanFolder !== "/"
      ? `${count} ${cleanFolder} ${categoryName} Bundle${suffix}`
      : `${count} ${categoryName} Bundle${suffix}`;
  return base.slice(0, 140);
}
