"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function GenerateBundlesButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const handleClick = async () => {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/bundles/generate", { method: "POST" });
      const json = (await res.json()) as {
        created?: number;
        proposed?: number;
        eligibleFiles?: number;
        error?: string;
      };
      if (!res.ok) {
        setMsg(json.error ?? "Failed to generate bundles");
      } else {
        setMsg(
          `Created ${json.created ?? 0} bundle(s) (${json.proposed ?? 0} proposed from ${
            json.eligibleFiles ?? 0
          } downloaded files).`
        );
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center gap-3">
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      <Button size="sm" onClick={handleClick} disabled={loading}>
        {loading ? "Analyzing Files..." : "Generate Smart Bundles"}
      </Button>
    </div>
  );
}
