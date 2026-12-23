import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors";

export interface AuthenticatedUser {
  id: string;
  email: string;
}

export async function requireUser(): Promise<AuthenticatedUser> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    throw new AppError("CONFIGURATION_MISSING", "Supabase is not configured.", { statusCode: 503 });
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new AppError("UNAUTHORIZED", "You must be signed in.", { statusCode: 401 });
  }
  return {
    id: user.id,
    email: user.email ?? "",
  };
}
