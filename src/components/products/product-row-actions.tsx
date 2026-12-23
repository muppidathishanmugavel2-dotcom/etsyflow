"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function ProductRowActions({ productId }: { productId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const runAction = async (type: "prepare" | "publish") => {
    setBusy(type);
    setMsg(null);
    try {
      const res = await fetch(`/api/products/${productId}/${type}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(type === "publish" ? { activate: false } : {}),
      });
      const json = (await res.json()) as { error?: string; state?: string };
      if (!res.ok) {
        setMsg(json.error ?? "Action failed");
      } else {
        setMsg(type === "prepare" ? "Prepared!" : `Result: ${json.state ?? "done"}`);
        router.refresh();
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <div className="flex gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => runAction("prepare")}
        >
          {busy === "prepare" ? "Packaging..." : "Prepare"}
        </Button>
        <Button
          size="sm"
          disabled={busy !== null}
          onClick={() => runAction("publish")}
        >
          {busy === "publish" ? "Publishing..." : "Publish"}
        </Button>
      </div>
      {msg && <span className="text-[11px] text-muted-foreground">{msg}</span>}
    </div>
  );
}
