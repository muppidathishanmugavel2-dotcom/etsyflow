"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { ConfigStatus } from "@/lib/env";

export function SettingsForm({
  initialSettings,
  initialSellerRightsConfirmed,
  config,
}: {
  initialSettings: Record<string, unknown> | null;
  initialSellerRightsConfirmed: boolean;
  config: ConfigStatus;
}) {
  const router = useRouter();
  const [sellerRights, setSellerRights] = useState(initialSellerRightsConfirmed);
  const [sandboxMode, setSandboxMode] = useState(
    typeof initialSettings?.sandbox_mode === "boolean" ? initialSettings.sandbox_mode : true
  );
  const [publishingMode, setPublishingMode] = useState(
    String(initialSettings?.publishing_mode ?? "generate_and_queue")
  );
  const [dailyLimit, setDailyLimit] = useState(
    Number(initialSettings?.daily_publishing_limit ?? 10)
  );
  const [minConfidence, setMinConfidence] = useState(
    Number(initialSettings?.min_ai_confidence ?? 0.75)
  );
  const [defaultPriceCents, setDefaultPriceCents] = useState(
    Number(initialSettings?.default_price_cents ?? 499)
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seller_rights_confirmed: sellerRights,
          sandbox_mode: sandboxMode,
          publishing_mode: publishingMode,
          daily_publishing_limit: dailyLimit,
          min_ai_confidence: minConfidence,
          default_price_cents: defaultPriceCents,
        }),
      });
      if (res.ok) {
        setMessage("Settings saved.");
        router.refresh();
      } else {
        setMessage("Failed to save settings.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Environment & Secret Status</CardTitle>
          <CardDescription>Secrets are stored server-side and never exposed to the browser.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          <div className="flex justify-between border border-border rounded p-2.5">
            <span>Supabase</span>
            <Badge variant={config.supabaseConfigured ? "success" : "warning"}>
              {config.supabaseConfigured ? "Ready" : "Missing"}
            </Badge>
          </div>
          <div className="flex justify-between border border-border rounded p-2.5">
            <span>Google OAuth</span>
            <Badge variant={config.googleConfigured ? "success" : "warning"}>
              {config.googleConfigured ? "Ready" : "Missing"}
            </Badge>
          </div>
          <div className="flex justify-between border border-border rounded p-2.5">
            <span>Etsy API v3</span>
            <Badge variant={config.etsyConfigured ? "success" : "warning"}>
              {config.etsyConfigured ? "Ready" : "Missing"}
            </Badge>
          </div>
          <div className="flex justify-between border border-border rounded p-2.5">
            <span>AI Provider ({config.aiProvider})</span>
            <Badge variant={config.aiConfigured ? "success" : "warning"}>
              {config.aiConfigured ? "Ready" : "Missing"}
            </Badge>
          </div>
          <div className="flex justify-between border border-border rounded p-2.5">
            <span>Token Encryption</span>
            <Badge variant={config.encryptionConfigured ? "success" : "warning"}>
              {config.encryptionConfigured ? "Ready" : "Missing"}
            </Badge>
          </div>
          <div className="flex justify-between border border-border rounded p-2.5">
            <span>Cron Secret</span>
            <Badge variant={config.cronConfigured ? "success" : "warning"}>
              {config.cronConfigured ? "Ready" : "Missing"}
            </Badge>
          </div>
        </CardContent>
      </Card>

      <form onSubmit={handleSave}>
        <Card>
          <CardHeader>
            <CardTitle>Publishing, Pricing & Compliance</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-start gap-2.5 text-sm cursor-pointer rounded-md border border-border p-3">
              <input
                type="checkbox"
                checked={sellerRights}
                onChange={(e) => setSellerRights(e.target.checked)}
                className="mt-1 h-4 w-4"
              />
              <div>
                <div className="font-medium">Seller Rights & Etsy Creativity Standards Declaration</div>
                <div className="text-xs text-muted-foreground">
                  I declare that all files I publish are original works I created or hold explicit commercial resale rights for, and comply with Etsy&apos;s Seller Policy and Digital Product Requirements.
                </div>
              </div>
            </label>

            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={sandboxMode}
                onChange={(e) => setSandboxMode(e.target.checked)}
                className="h-4 w-4"
              />
              <span>Sandbox / Test Mode (blocks live Etsy shop mutations)</span>
            </label>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="pubMode">Publishing Mode</Label>
                <Select
                  id="pubMode"
                  value={publishingMode}
                  onChange={(e) => setPublishingMode(e.target.value)}
                >
                  <option value="scan_only">Scan only</option>
                  <option value="generate_and_queue">Generate and queue</option>
                  <option value="auto_publish">Automatic publishing</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dailyLimit">Max Listings / Day</Label>
                <Input
                  id="dailyLimit"
                  type="number"
                  min={1}
                  max={200}
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="minConf">Min AI Confidence</Label>
                <Input
                  id="minConf"
                  type="number"
                  step="0.05"
                  min={0.1}
                  max={1}
                  value={minConfidence}
                  onChange={(e) => setMinConfidence(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="defPrice">Default Price (cents)</Label>
                <Input
                  id="defPrice"
                  type="number"
                  min={100}
                  value={defaultPriceCents}
                  onChange={(e) => setDefaultPriceCents(Number(e.target.value))}
                />
              </div>
            </div>

            {message && <p className="text-xs text-muted-foreground">{message}</p>}

            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Settings"}
            </Button>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
