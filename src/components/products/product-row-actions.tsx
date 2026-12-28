"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ProductRowActions({
  productId,
  priceCents,
}: {
  productId: string;
  priceCents?: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [priceInput, setPriceInput] = useState(
    priceCents ? String((priceCents / 100).toFixed(2)) : "249.00"
  );

  const savePrice = async () => {
    const parsed = Math.round(Number(priceInput) * 100);
    if (!Number.isFinite(parsed) || parsed < 100) {
      setMsg("Enter a valid price");
      return;
    }
    setBusy("price");
    setMsg(null);
    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price_cents: parsed }),
      });
      if (res.ok) {
        setMsg("Price updated!");
        router.refresh();
      } else {
        setMsg("Failed to update price");
      }
    } finally {
      setBusy(null);
    }
  };

  const runAction = async (type: "prepare" | "publish") => {
    setBusy(type);
    setMsg(null);
    try {
      const res = await fetch(`/api/products/${productId}/${type}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(type === "publish" ? { activate: false } : {}),
      });
      const json = (await res.json()) as {
        error?: string;
        state?: string;
        etsyListingId?: number | null;
      };
      if (!res.ok) {
        setMsg(json.error ?? "Action failed");
      } else {
        setMsg(
          type === "prepare"
            ? "Prepared!"
            : json.etsyListingId
            ? `Etsy Draft #${json.etsyListingId} (${json.state})`
            : `Result: ${json.state ?? "done"}`
        );
        router.refresh();
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="inline-flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <Input
          type="number"
          step="1"
          min="1"
          value={priceInput}
          onChange={(e) => setPriceInput(e.target.value)}
          className="h-8 w-20 text-xs"
          aria-label="Product price"
        />
        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={savePrice}>
          {busy === "price" ? "..." : "Set Price"}
        </Button>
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
      {msg && <span className="text-[11px] text-muted-foreground max-w-md text-right">{msg}</span>}
    </div>
  );
}
