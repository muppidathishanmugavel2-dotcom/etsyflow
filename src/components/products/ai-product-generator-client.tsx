"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/utils";

interface FileRow {
  id: string;
  original_name: string;
  original_folder: string;
  file_kind: string;
  file_size: number;
}

export function AIProductGeneratorClient({ files }: { files: FileRow[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [ownershipVerified, setOwnershipVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const handleGenerate = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/products/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileIds: Array.from(selected),
          ownershipVerified,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "AI generation failed.");
        return;
      }
      router.push("/products");
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Select Source Files ({selected.size} selected)</CardTitle>
        <CardDescription>
          AI analyzes only actual file metadata and never invents features not present in your files.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {files.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No eligible files available. Import files from Google Drive first.
          </p>
        ) : (
          <div className="max-h-96 overflow-y-auto divide-y divide-border rounded-md border border-border">
            {files.map((f) => (
              <label
                key={f.id}
                className="flex items-center justify-between gap-3 p-3 text-sm hover:bg-muted/50 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={selected.has(f.id)}
                    onChange={() => toggle(f.id)}
                    className="h-4 w-4"
                  />
                  <div className="min-w-0">
                    <div className="font-medium truncate">{f.original_name}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {f.original_folder} • {f.file_kind} • {formatBytes(f.file_size)}
                    </div>
                  </div>
                </div>
              </label>
            ))}
          </div>
        )}

        <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={ownershipVerified}
            onChange={(e) => setOwnershipVerified(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            I confirm I own the copyright or hold valid commercial resale rights to these selected files and they comply with Etsy&apos;s Creativity Standards.
          </span>
        </label>

        {error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            {error}
          </div>
        )}

        <Button
          onClick={handleGenerate}
          disabled={selected.size === 0 || loading}
        >
          {loading ? "Generating with AI..." : "Generate Digital Product"}
        </Button>
      </CardContent>
    </Card>
  );
}
