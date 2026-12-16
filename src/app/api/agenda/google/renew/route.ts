import { NextResponse } from "next/server";
import { memberIds, renewWatch, syncNow } from "@/lib/google/sync";
import { reconcileRounds } from "@/lib/ficus/store";
import { supabaseService } from "@/lib/supabase/service";

export const maxDuration = 300;

/**
 * Run daily by Vercel Cron (see vercel.json): renews Google's change
 * notifications before they expire, brings Ficus's plant round tasks up
 * to date (so the next round's task appears even if nobody opens Ficus),
 * and syncs once as a safety net.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse(null, { status: 401 });
  }
  try {
    await renewWatch();
  } catch (error) {
    console.error("Renewing Google change notifications failed", error);
  }
  try {
    await reconcileRounds(supabaseService(), await memberIds(), `${new URL(request.url).origin}/ficus`);
  } catch (error) {
    console.error("Updating Ficus's round tasks failed", error);
  }
  return NextResponse.json(await syncNow());
}
