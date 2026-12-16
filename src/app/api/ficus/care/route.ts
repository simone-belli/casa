import { NextResponse } from "next/server";
import { z } from "zod";
import { describeClaudeError } from "@/lib/ai/errors";
import { FicusAiError, writeCareProfile } from "@/lib/ai/ficus";
import { DEFAULT_LOCATION, POT_SIZES, WINDOW_DIRECTIONS, WINDOW_DISTANCES, type CareProfile, type Location } from "@/lib/ficus/types";
import { currentMember } from "@/lib/supabase/server";

export const maxDuration = 120;

const requestSchema = z.object({
  species: z.string().trim().min(1).max(200),
  common_name: z.string().trim().max(200).nullable(),
  room: z.string().trim().max(100),
  window_direction: z.enum(WINDOW_DIRECTIONS),
  window_distance: z.enum(WINDOW_DISTANCES),
  direct_sun: z.boolean(),
  pot_size: z.enum(POT_SIZES),
  has_drainage: z.boolean(),
});

export type CareResponse = { profile: CareProfile } | { error: string };

/** Writes a plant's care profile for its species, spot and where we live. */
export async function POST(request: Request): Promise<NextResponse<CareResponse>> {
  const member = await currentMember();
  if (!member) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Say which plant it is first." }, { status: 400 });
  const { data: location } = await member.supabase
    .from("household_settings")
    .select("location_name, hemisphere, climate, time_zone")
    .eq("id", 1)
    .maybeSingle();
  try {
    return NextResponse.json({ profile: await writeCareProfile(body.data, (location as Location | null) ?? DEFAULT_LOCATION) });
  } catch (error) {
    if (error instanceof FicusAiError) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("Writing a care profile failed", error);
    return NextResponse.json({ error: describeClaudeError(error) }, { status: 502 });
  }
}
