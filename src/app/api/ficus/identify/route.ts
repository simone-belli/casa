import { NextResponse } from "next/server";
import { z } from "zod";
import { describeClaudeError } from "@/lib/ai/errors";
import { FicusAiError, identifyPlant, type Identification } from "@/lib/ai/ficus";
import { loadImages } from "@/lib/ficus/server";
import { currentMember } from "@/lib/supabase/server";

export const maxDuration = 120;

const requestSchema = z.object({ paths: z.array(z.string().min(1)).min(1).max(3) });

export type IdentifyResponse = { identification: Identification } | { error: string };

/** Identifies a plant from its photos. */
export async function POST(request: Request): Promise<NextResponse<IdentifyResponse>> {
  const member = await currentMember();
  if (!member) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "No photo to look at." }, { status: 400 });
  try {
    const images = await loadImages(member.supabase, body.data.paths);
    return NextResponse.json({ identification: await identifyPlant(images) });
  } catch (error) {
    if (error instanceof FicusAiError) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("Identifying a plant failed", error);
    return NextResponse.json({ error: describeClaudeError(error) }, { status: 502 });
  }
}
