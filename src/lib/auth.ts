import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { ApiError, supabase, rpc } from "./supabase";
import { roleAllowed, type Profile } from "../features/inventory/domain";

type SessionProfile = Profile & {
  display_name: string;
  user_id: string;
};

const loadSession = cache(async (): Promise<{ token: string; profile: SessionProfile }> => {
  const token = (await cookies()).get("piko_access")?.value;
  if (!token) throw new ApiError(401, "UNAUTHENTICATED", "Silakan masuk.");
  const [user, profile] = await Promise.all([
    supabase("/auth/v1/user", {}, token),
    rpc("piko_profile", {}, token) as Promise<Profile & { display_name: string }>,
  ]);
  if (!user?.id || !roleAllowed(profile, false))
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Akun tidak aktif atau tidak memiliki izin.",
    );
  return { token, profile: { ...profile, user_id: user.id } };
});

export async function session(managementOnly = false) {
  const current = await loadSession();
  if (!roleAllowed(current.profile, managementOnly))
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Akun tidak aktif atau tidak memiliki izin.",
    );
  return current;
}
export async function setSession(data: {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}) {
  const jar = await cookies();
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
  };
  jar.set("piko_access", data.access_token, {
    ...options,
    maxAge: data.expires_in,
  });
  jar.set("piko_refresh", data.refresh_token, {
    ...options,
    maxAge: 60 * 60 * 24 * 7,
  });
}
export async function clearSession() {
  const jar = await cookies();
  jar.delete("piko_access");
  jar.delete("piko_refresh");
}
