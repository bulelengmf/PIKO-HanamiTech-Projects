import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { ApiError } from "@/lib/supabase";
import { session } from "@/lib/auth";

export default async function Home() {
  let destination = "/stock";
  try {
    await session();
  } catch (error) {
    if (!(error instanceof ApiError) || ![401, 403].includes(error.status)) throw error;
    destination = error.status === 401 && (await cookies()).has("piko_refresh") ? "/login?refresh=1" : "/login";
  }
  redirect(destination);
}
