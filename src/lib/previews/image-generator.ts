import sharp, { type OverlayOptions } from "sharp";

export const ETSY_IMAGE_WIDTH = 2000;
export const ETSY_IMAGE_HEIGHT = 1600;

export interface GeneratedPreview {
  role: "cover" | "overview" | "whats_included" | "features";
  rank: number;
  buffer: Buffer;
  width: number;
  height: number;
  mimeType: "image/png";
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generates clean, accurate Etsy listing preview images (2000x1600 PNG)
 * using actual product thumbnails when available and verified metadata only.
 */
export async function generateProductPreviews(params: {
  title: string;
  category: string;
  whatsIncluded: string[];
  features: string[];
  sampleImageBuffers?: Buffer[];
}): Promise<GeneratedPreview[]> {
  const previews: GeneratedPreview[] = [];

  // 1. Main Cover Image (2000x1600)
  const coverBuffer = await renderCoverImage({
    title: params.title,
    category: params.category,
    itemCount: params.whatsIncluded.length,
    sampleImageBuffers: params.sampleImageBuffers ?? [],
  });

  previews.push({
    role: "cover",
    rank: 1,
    buffer: coverBuffer,
    width: ETSY_IMAGE_WIDTH,
    height: ETSY_IMAGE_HEIGHT,
    mimeType: "image/png",
  });

  // 2. What's Included Card (2000x1600)
  const includedBuffer = await renderListCard({
    heading: "What's Included",
    subheading: params.title,
    items: params.whatsIncluded.slice(0, 10),
    accentHex: "#ea580c",
  });

  previews.push({
    role: "whats_included",
    rank: 2,
    buffer: includedBuffer,
    width: ETSY_IMAGE_WIDTH,
    height: ETSY_IMAGE_HEIGHT,
    mimeType: "image/png",
  });

  // 3. Key Features Card (2000x1600)
  if (params.features.length > 0) {
    const featuresBuffer = await renderListCard({
      heading: "Product Highlights",
      subheading: `${params.category} • Instant Digital Download`,
      items: params.features.slice(0, 8),
      accentHex: "#0f172a",
    });

    previews.push({
      role: "features",
      rank: 3,
      buffer: featuresBuffer,
      width: ETSY_IMAGE_WIDTH,
      height: ETSY_IMAGE_HEIGHT,
      mimeType: "image/png",
    });
  }

  return previews;
}

async function renderCoverImage(params: {
  title: string;
  category: string;
  itemCount: number;
  sampleImageBuffers: Buffer[];
}): Promise<Buffer> {
  const safeTitle = escapeXml(params.title.slice(0, 72));
  const safeCategory = escapeXml(params.category.slice(0, 48));

  const svgOverlay = `
    <svg width="${ETSY_IMAGE_WIDTH}" height="${ETSY_IMAGE_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#f8fafc"/>
      <rect x="70" y="70" width="1860" height="1460" rx="28" fill="#ffffff" stroke="#e2e8f0" stroke-width="4"/>
      <rect x="130" y="130" width="380" height="56" rx="28" fill="#fff7ed" stroke="#fdba74" stroke-width="2"/>
      <text x="320" y="167" text-anchor="middle" font-family="Arial, sans-serif" font-size="24" font-weight="bold" fill="#c2410c">${safeCategory}</text>
      <text x="130" y="290" font-family="Arial, sans-serif" font-size="56" font-weight="bold" fill="#0f172a">${safeTitle}</text>
      <text x="130" y="360" font-family="Arial, sans-serif" font-size="30" fill="#475569">Instant Digital Download • ${params.itemCount} Included Item(s)</text>
    </svg>
  `;

  let compositeBase = sharp(Buffer.from(svgOverlay));

  const validSamples = params.sampleImageBuffers.slice(0, 3);
  if (validSamples.length > 0) {
    const composites: OverlayOptions[] = [];
    const thumbWidth = 520;
    const thumbHeight = 820;

    for (let i = 0; i < validSamples.length; i++) {
      try {
        const resized = await sharp(validSamples[i])
          .resize(thumbWidth, thumbHeight, { fit: "cover" })
          .png()
          .toBuffer();
        composites.push({
          input: resized,
          left: 130 + i * (thumbWidth + 60),
          top: 460,
        });
      } catch {
        // Skip unreadable sample
      }
    }

    if (composites.length > 0) {
      compositeBase = compositeBase.composite(composites);
    }
  }

  return compositeBase.png().toBuffer();
}

async function renderListCard(params: {
  heading: string;
  subheading: string;
  items: string[];
  accentHex: string;
}): Promise<Buffer> {
  const safeHeading = escapeXml(params.heading);
  const safeSub = escapeXml(params.subheading.slice(0, 75));

  const listSvg = params.items
    .map((item, idx) => {
      const y = 380 + idx * 100;
      const safeItem = escapeXml(item.slice(0, 82));
      return `
        <circle cx="165" cy="${y - 10}" r="12" fill="${params.accentHex}"/>
        <text x="200" y="${y}" font-family="Arial, sans-serif" font-size="34" fill="#1e293b">${safeItem}</text>
      `;
    })
    .join("");

  const svg = `
    <svg width="${ETSY_IMAGE_WIDTH}" height="${ETSY_IMAGE_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#f8fafc"/>
      <rect x="70" y="70" width="1860" height="1460" rx="28" fill="#ffffff" stroke="#e2e8f0" stroke-width="4"/>
      <rect x="70" y="70" width="1860" height="180" rx="28" fill="${params.accentHex}"/>
      <text x="140" y="160" font-family="Arial, sans-serif" font-size="56" font-weight="bold" fill="#ffffff">${safeHeading}</text>
      <text x="140" y="215" font-family="Arial, sans-serif" font-size="28" fill="#e2e8f0">${safeSub}</text>
      ${listSvg}
    </svg>
  `;

  return sharp(Buffer.from(svg)).png().toBuffer();
}
