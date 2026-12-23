import React, { Suspense } from "react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getServerEnv } from "@/lib/env";
import { AppShell } from "@/components/layout/app-shell";

async function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  const env = getServerEnv();
  const supabase = await createServerSupabaseClient();
  let userEmail: string | undefined;
  let sandboxMode = env.ETSY_SANDBOX_MODE;

  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userEmail = user?.email ?? undefined;
    if (user) {
      const { data: settings } = await supabase
        .from("app_settings")
        .select("sandbox_mode")
        .eq("user_id", user.id)
        .maybeSingle();
      if (settings && typeof settings.sandbox_mode === "boolean") {
        sandboxMode = settings.sandbox_mode;
      }
    }
  }

  return (
    <AppShell userEmail={userEmail} sandboxMode={sandboxMode}>
      {children}
    </AppShell>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
          Loading EtsyFlow...
        </div>
      }
    >
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}
