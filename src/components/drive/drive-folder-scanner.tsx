"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

interface FolderItem {
  id: string;
  name: string;
}

export function DriveFolderScanner({ isConnected }: { isConnected: boolean }) {
  const router = useRouter();
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [manualFolderId, setManualFolderId] = useState("");
  const [manualFolderName, setManualFolderName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadFolders = async () => {
    setError(null);
    setLoadingFolders(true);
    try {
      const res = await fetch("/api/drive/folders?parentId=root");
      const json = (await res.json()) as { folders?: FolderItem[]; error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to list Google Drive folders.");
        return;
      }
      setFolders(json.folders ?? []);
    } finally {
      setLoadingFolders(false);
    }
  };

  const startScan = async (folderId: string, folderName: string) => {
    setError(null);
    setMessage(null);
    setScanningId(folderId);
    try {
      const res = await fetch("/api/drive/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          driveFolderId: folderId,
          folderName,
          folderPath: `/${folderName}`,
          includeSubfolders: true,
        }),
      });
      const json = (await res.json()) as { error?: string; jobId?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to queue scan.");
        return;
      }
      setMessage(`Queued background scan job ${json.jobId} for "${folderName}".`);
      router.refresh();
    } finally {
      setScanningId(null);
    }
  };

  if (!isConnected) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Connect Google Drive First</CardTitle>
          <CardDescription>
            Authorize read-only Google Drive access in Integrations before selecting folders.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/integrations">
            <Button>Go to Integrations</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle>Select Google Drive Folder</CardTitle>
            <CardDescription>Browse root folders or enter a specific Drive Folder ID</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={loadFolders} disabled={loadingFolders}>
              {loadingFolders ? "Loading..." : "Browse Root Folders"}
            </Button>
            <Button
              variant="secondary"
              disabled={scanningId !== null}
              onClick={async () => {
                setError(null);
                setMessage(null);
                setScanningId("worker");
                try {
                  const res = await fetch("/api/queues/run", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ queues: ["drive_scan", "file_download"] }),
                  });
                  const json = (await res.json()) as { processed?: number; errors?: number; error?: string };
                  if (!res.ok) {
                    setError(json.error ?? "Worker failed");
                  } else {
                    setMessage(`Processed ${json.processed ?? 0} queued job(s) (${json.errors ?? 0} error(s)).`);
                    router.refresh();
                  }
                } finally {
                  setScanningId(null);
                }
              }}
            >
              {scanningId === "worker" ? "Processing..." : "Process Queue Now"}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            {error}
          </div>
        )}
        {message && (
          <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-400">
            {message}
          </div>
        )}

        {folders.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {folders.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between rounded-md border border-border p-3"
              >
                <span className="text-sm font-medium truncate pr-2">{f.name}</span>
                <Button
                  size="sm"
                  onClick={() => startScan(f.id, f.name)}
                  disabled={scanningId === f.id}
                >
                  {scanningId === f.id ? "Queuing..." : "Scan"}
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3 items-end pt-2 border-t border-border">
          <div className="space-y-1">
            <Label htmlFor="folderId">Drive Folder ID</Label>
            <Input
              id="folderId"
              placeholder="e.g. 1A2B3C4D..."
              value={manualFolderId}
              onChange={(e) => setManualFolderId(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="folderName">Display Name</Label>
            <Input
              id="folderName"
              placeholder="e.g. Printable Wall Art"
              value={manualFolderName}
              onChange={(e) => setManualFolderName(e.target.value)}
            />
          </div>
          <Button
            onClick={() =>
              startScan(manualFolderId.trim(), manualFolderName.trim() || "Selected Folder")
            }
            disabled={!manualFolderId.trim() || scanningId !== null}
          >
            Start Bulk Import
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
