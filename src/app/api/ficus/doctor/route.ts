import { NextResponse } from "next/server";
import { z } from "zod";
import { describeClaudeError } from "@/lib/ai/errors";
import { FicusAiError, plantDoctor, type DoctorTurn } from "@/lib/ai/ficus";
import { addDays, isDate, todayIn } from "@/lib/agenda/time";
import { SEASON_NAMES } from "@/lib/ficus/actions";
import { describeEvent, spotText } from "@/lib/ficus/format";
import { seasonOf, waterDays } from "@/lib/ficus/schedule";
import { loadImages } from "@/lib/ficus/server";
import {
  DEFAULT_LOCATION,
  SEASONS,
  type Diagnosis,
  type DoctorMessage,
  type DoctorVisit,
  type Location,
  type Plant,
  type PlantEvent,
  type PlantPhoto,
} from "@/lib/ficus/types";
import { currentMember } from "@/lib/supabase/server";

export const maxDuration = 120;

const requestSchema = z.object({
  visit_id: z.string().uuid(),
  /** Set when this message answers a follow-up that was on a round. */
  follow_up_round: z.string().refine(isDate).nullable().optional(),
});

export type DoctorResponse = { visit: DoctorVisit } | { error: string };

/** Photos sent to Claude per message, and messages whose photos are sent. */
const PHOTOS_PER_MESSAGE = 4;
const MESSAGES_WITH_PHOTOS = 3;

function diagnosisText(d: Diagnosis): string {
  const lines = [
    `Causes: ${d.causes.map((c) => `${c.cause} (${c.likelihood})`).join("; ")}.`,
    `Steps: ${d.steps.join(" ")}`,
  ];
  if (d.follow_up) lines.push(`Follow-up: in ${d.follow_up.in_days} days, look for ${d.follow_up.look_for}`);
  return lines.join("\n");
}

function plantText(plant: Plant, location: Location, today: string): string {
  const season = seasonOf(today, location.hemisphere);
  const profile = plant.care_profile;
  const intervals = SEASONS.map((s) => `${SEASON_NAMES[s].toLowerCase()} every ${waterDays(plant, s)} days`).join(", ");
  return [
    `Today: ${today} (${season}) in ${location.location_name}, ${location.hemisphere}ern hemisphere. Climate: ${location.climate}.`,
    `The plant: "${plant.nickname}", ${plant.species ?? "species unknown"}${plant.common_name ? ` (${plant.common_name})` : ""}.`,
    `Spot: ${spotText(plant)}. Pot: ${plant.pot_size}, ${plant.has_drainage ? "with" : "without"} a drainage hole.`,
    `Soil checks: ${intervals}.${profile ? ` ${profile.water.how_to_tell}` : ""}`,
    profile ? `Care profile: ${profile.summary} Light: ${profile.light.needs}` : "No care profile yet.",
  ].join("\n");
}

function historyText(events: PlantEvent[]): string {
  const recent = [...events].sort((a, b) => b.done_at.localeCompare(a.done_at)).slice(0, 25);
  if (recent.length === 0) return "History: nothing recorded yet.";
  return `History, newest first:\n${recent.map((e) => `- ${e.done_on}: ${describeEvent(e)}`).join("\n")}`;
}

/** The plant doctor's answer to the latest message of a visit, saved on the visit. */
export async function POST(request: Request): Promise<NextResponse<DoctorResponse>> {
  const member = await currentMember();
  if (!member) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Nothing to look at." }, { status: 400 });
  const db = member.supabase;

  const { data: visit } = await db.from("plant_doctor_visits").select("*").eq("id", body.data.visit_id).maybeSingle<DoctorVisit>();
  if (!visit) return NextResponse.json({ error: "That visit no longer exists." }, { status: 404 });
  const [{ data: plant }, { data: events }, { data: photos }, { data: location }] = await Promise.all([
    db.from("plants").select("*").eq("id", visit.plant_id).maybeSingle<Plant>(),
    db.from("plant_events").select("*").eq("plant_id", visit.plant_id),
    db.from("plant_photos").select("*").eq("plant_id", visit.plant_id),
    db.from("household_settings").select("location_name, hemisphere, climate, time_zone").eq("id", 1).maybeSingle<Location>(),
  ]);
  if (!plant) return NextResponse.json({ error: "That plant no longer exists." }, { status: 404 });
  const where = location ?? DEFAULT_LOCATION;
  const today = todayIn(where.time_zone);

  try {
    // Photos of the newest few messages, plus the latest photo from before the visit to compare with.
    const userIndexes = visit.messages.flatMap((m, i) => (m.role === "user" ? [i] : [])).slice(-MESSAGES_WITH_PHOTOS);
    const turns: DoctorTurn[] = await Promise.all(
      visit.messages.map(async (m, i): Promise<DoctorTurn> => {
        if (m.role === "doctor") {
          const extra = [m.questions?.length ? `Questions: ${m.questions.join(" ")}` : ""].filter(Boolean);
          return { role: "doctor", text: [m.text, ...extra].join("\n"), images: [] };
        }
        const paths = userIndexes.includes(i) ? (m.photos ?? []).slice(0, PHOTOS_PER_MESSAGE) : [];
        return { role: "user", text: m.text, images: await loadImages(db, paths) };
      }),
    );
    const earlier = ((photos ?? []) as PlantPhoto[])
      .filter((p) => p.doctor_visit_id !== visit.id && p.created_at < visit.created_at)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const lastUser = turns.findLastIndex((t) => t.role === "user");
    if (earlier && lastUser >= 0) {
      turns[lastUser] = {
        ...turns[lastUser],
        images: [...(await loadImages(db, [earlier.path])), ...turns[lastUser].images],
        text: `(The first photo is an earlier one, from ${earlier.taken_on}, for comparison.)\n${turns[lastUser].text}`,
      };
    }
    // Earlier diagnoses, so the doctor remembers what it said.
    const withDiagnosis = visit.diagnosis
      ? turns.map((t, i) => (i === turns.findLastIndex((x) => x.role === "doctor") ? { ...t, text: `${t.text}\n${diagnosisText(visit.diagnosis!)}` } : t))
      : turns;

    const reply = await plantDoctor(
      { plant: plantText(plant, where, today), history: historyText((events ?? []) as PlantEvent[]) },
      withDiagnosis,
    );

    const message: DoctorMessage = { role: "doctor", text: reply.message, questions: reply.questions, at: new Date().toISOString() };
    const patch: Partial<DoctorVisit> = { messages: [...visit.messages, message] };
    if (reply.diagnosis) {
      patch.diagnosis = reply.diagnosis;
      patch.follow_up_on = reply.diagnosis.follow_up ? addDays(today, Math.max(1, Math.round(reply.diagnosis.follow_up.in_days))) : null;
      patch.follow_up_note = reply.diagnosis.follow_up?.look_for ?? null;
    } else if (body.data.follow_up_round) {
      // The follow-up is answered, even if the doctor has questions first.
      patch.follow_up_on = null;
    }
    const { data: saved, error } = await db
      .from("plant_doctor_visits")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", visit.id)
      .select("*")
      .single<DoctorVisit>();
    if (error) throw error;

    if (body.data.follow_up_round) {
      await db.from("plant_events").insert({
        plant_id: plant.id,
        kind: "follow_up",
        round_date: body.data.follow_up_round,
        done_on: today,
        detail: { visit_id: visit.id, progress: reply.diagnosis?.progress ?? null },
      });
    }
    return NextResponse.json({ visit: saved });
  } catch (error) {
    if (error instanceof FicusAiError) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("The plant doctor failed", error);
    return NextResponse.json({ error: describeClaudeError(error) }, { status: 502 });
  }
}
