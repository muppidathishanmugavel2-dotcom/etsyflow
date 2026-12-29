"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  HardDrive,
  FolderOpen,
  Sparkles,
  Package,
  Boxes,
  Search,
  Send,
  Store,
  ShoppingBag,
  BarChart3,
  Workflow,
  Plug,
  ScrollText,
  Settings,
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  Tags,
  Download,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/drive", label: "Google Drive Import", icon: HardDrive },
  { href: "/files", label: "File Manager", icon: FolderOpen },
  { href: "/categories", label: "Categories", icon: Tags },
  { href: "/products/new", label: "AI Product Generator", icon: Sparkles },
  { href: "/products", label: "Product Catalog", icon: Package },
  { href: "/bundles", label: "Digital Bundles", icon: Boxes },
  { href: "/seo", label: "SEO Manager", icon: Search },
  { href: "/publishing", label: "Etsy Publishing", icon: Send },
  { href: "/etsy", label: "Etsy Listings", icon: Store },
  { href: "/orders", label: "Orders & Sales", icon: ShoppingBag },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/automation", label: "Automation Rules", icon: Workflow },
  { href: "/integrations", label: "Integrations", icon: Plug },
  { href: "/activity", label: "Activity Logs", icon: ScrollText },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({
  children,
  userEmail,
  sandboxMode = true,
}: {
  children: React.ReactNode;
  userEmail?: string;
  sandboxMode?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<{
    prompt: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem("etsyflow-theme");
    const prefersDark =
      saved === "dark" ||
      (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", prefersDark);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void> });
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const toggleTheme = () => {
    const next = !document.documentElement.classList.contains("dark");
    setDark(next);
    localStorage.setItem("etsyflow-theme", next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
  };

  const handleSignOut = async () => {
    const supabase = createBrowserSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.push("/login");
    router.refresh();
  };

  const navContent = (
    <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          item.href === "/products"
            ? pathname === "/products" ||
              (pathname.startsWith("/products/") && pathname !== "/products/new")
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium",
              active
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-card">
        <div className="flex h-14 items-center gap-2 border-b border-border px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground font-bold">
            EF
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-bold tracking-tight">EtsyFlow</span>
            <span className="text-[11px] text-muted-foreground">Digital Commerce OS</span>
          </div>
        </div>
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-card border-r border-border">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <span className="font-bold">EtsyFlow</span>
              <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-card/95 px-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <Badge variant={sandboxMode ? "warning" : "success"}>
              {sandboxMode ? "Sandbox Mode" : "Live Etsy Mode"}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            {installPrompt && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
              >
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Install App</span>
              </Button>
            )}
            {userEmail && (
              <span className="hidden sm:inline text-xs text-muted-foreground truncate max-w-[200px]">
                {userEmail}
              </span>
            )}
            <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="sm" onClick={handleSignOut}>
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
