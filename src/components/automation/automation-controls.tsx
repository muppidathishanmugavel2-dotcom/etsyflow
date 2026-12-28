"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export function AutomationControls({
  automationPaused,
  publishingPaused,
  publishingMode,
  dailyLimit,
}: {
  automationPaused: boolean;
  publishingPaused: boolean;
  publishingMode: string;
  dailyLimit: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const runAction = async (
    action: "pause_all" | "resume_all" | "stop_publishing" | "resume_publishing" | "retry_failed"
  ) => {
    setBusy(action);
    try {
      await fetch("/api/automation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Global Automation State</CardTitle>
            <CardDescription>
              Mode: {publishingMode} • Daily limit: {dailyLimit} listings/day
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Badge variant={automationPaused ? "warning" : "success"}>
              {automationPaused ? "Automation Paused" : "Automation Active"}
            </Badge>
            <Badge variant={publishingPaused ? "destructive" : "success"}>
              {publishingPaused ? "Publishing Stopped" : "Publishing Enabled"}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {automationPaused ? (
          <Button onClick={() => runAction("resume_all")} disabled={busy !== null}>
            Resume Automation
          </Button>
        ) : (
          <Button variant="outline" onClick={() => runAction("pause_all")} disabled={busy !== null}>
            Pause Automation
          </Button>
        )}

        {publishingPaused ? (
          <Button variant="outline" onClick={() => runAction("resume_publishing")} disabled={busy !== null}>
            Resume Publishing
          </Button>
        ) : (
          <Button variant="destructive" onClick={() => runAction("stop_publishing")} disabled={busy !== null}>
            Stop Publishing Immediately
          </Button>
        )}

        <Button variant="secondary" onClick={() => runAction("retry_failed")} disabled={busy !== null}>
          {busy === "retry_failed" ? "Re-queuing..." : "Retry Failed Jobs"}
        </Button>

        <Button
          variant="outline"
          disabled={busy !== null}
          onClick={async () => {
            setBusy("run_now");
            try {
              await fetch("/api/queues/run", { method: "POST" });
              router.refresh();
            } finally {
              setBusy(null);
            }
          }}
        >
          {busy === "run_now" ? "Running Workers..." : "Process Queued Jobs Now"}
        </Button>
      </CardContent>
    </Card>
  );
}
