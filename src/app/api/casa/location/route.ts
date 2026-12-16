import { NextResponse } from "next/server";
import { z } from "zod";
import { describeClaudeError } from "@/lib/ai/errors";
import { FicusAiError, readLocation } from "@/lib/ai/ficus";
import { isTimeZone } from "@/lib/agenda/time";
import type { Location } from "@/lib/ficus/types";
import { currentMember } from "@/lib/supabase/server";

export const maxDuration = 60;

const requestSchema = z.object({ text: z.string().trim().min(2).max(200) });

export type LocationResponse = { location: Location } | { error: string };

/** Works out a place's hemisphere, climate and time zone, for Casa's "Where we live". */
export async function POST(request: Request): Promise<NextResponse<LocationResponse>> {
  const member = await currentMember();
  if (!member) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Type a city first." }, { status: 400 });
  try {
    const location = await readLocation(body.data.text);
    if (!isTimeZone(location.time_zone)) throw new FicusAiError("Couldn't work out that place's time zone. Try again.");
    return NextResponse.json({ location });
  } catch (error) {
    if (error instanceof FicusAiError) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("Reading a location failed", error);
    return NextResponse.json({ error: describeClaudeError(error) }, { status: 502 });
  }
}
