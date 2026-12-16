import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { careProfileSchema, doctorReplySchema, type CareProfile, type DoctorReply, type Location } from "@/lib/ficus/types";

const MODEL = "claude-sonnet-5-5";

export type ImageInput = { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string };

export class FicusAiError extends Error {}

async function ask<T extends z.ZodType>(
  schema: T,
  system: string,
  messages: Anthropic.Beta.BetaMessageParam[],
  effort: "low" | "medium" | "high",
  what: string,
): Promise<z.infer<T>> {
  const response = await new Anthropic().beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort, format: betaZodOutputFormat(schema) },
    system,
    messages,
  });
  if (response.stop_reason === "refusal") throw new FicusAiError(`The AI declined to ${what}.`);
  if (response.stop_reason === "max_tokens") throw new FicusAiError(`The AI's answer was too long. Please try again.`);
  if (!response.parsed_output) throw new FicusAiError("The AI's answer couldn't be read. Please try again.");
  return response.parsed_output as z.infer<T>;
}

const imageBlocks = (images: ImageInput[]): Anthropic.Beta.BetaImageBlockParam[] =>
  images.map((image) => ({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } }));

// --- Identifying a plant -------------------------------------------------------------

const identifySchema = z.object({
  /** False if the photo doesn't show a plant. */
  is_plant: z.boolean(),
  /** Best guess first; at most three. */
  candidates: z.array(
    z.object({
      species: z.string(),
      common_name: z.string(),
      confidence: z.enum(["sure", "fairly sure", "unsure"]),
    }),
  ),
  /** Anything visible worth knowing straight away (e.g. it looks thirsty), or empty. */
  remark: z.string(),
});
export type Identification = z.infer<typeof identifySchema>;

const IDENTIFY_PROMPT = `You identify houseplants from photos for Ficus, the indoor-plants section of Simone and Kat's household app. Give your best guess first and up to two alternatives that it could plausibly be, each with its scientific name ("Ficus lyrata"), the common name used in Australia ("Fiddle-leaf fig") and how sure you are. Use the cultivar when you can tell it ("Epipremnum aureum 'Marble Queen'"). If the photo doesn't show a plant, set is_plant to false and leave candidates empty. In "remark", mention briefly anything visible that they should know straight away (e.g. yellowing leaves, a pot without drainage, pests), or leave it empty. Write in British English.`;

export async function identifyPlant(images: ImageInput[]): Promise<Identification> {
  return ask(
    identifySchema,
    IDENTIFY_PROMPT,
    [{ role: "user", content: [...imageBlocks(images), { type: "text", text: "What plant is this?" }] }],
    "medium",
    "identify this plant",
  );
}

// --- Care profile -------------------------------------------------------------------------

export type PlantSituation = {
  species: string;
  common_name: string | null;
  room: string;
  window_direction: string;
  window_distance: string;
  direct_sun: boolean;
  pot_size: string;
  has_drainage: boolean;
};

const CARE_PROMPT = `You write care profiles for indoor plants in Ficus, the plants section of Simone and Kat's household app. Their plants keep dying, so the profile must be practical and specific to this plant, in this spot, in their climate, not generic.

The profile drives reminders: a weekly round where they feel the soil and water only if it's dry, plus a mid-week check for plants that need water more than once a week.

- water: the number of days between soil checks in each season, for this species in this spot, pot and climate (smaller pots, brighter spots and hot weather dry faster; winter and low light slow everything down). Overwatering is the commonest killer, so don't check more often than the plant needs. Use 3 or 4 days only for genuinely thirsty plants in summer. "how_to_tell": one short sentence on when to water, e.g. "Water when the top 2–3 cm of soil is dry" or "Let the soil dry out completely".
- light: what it needs, whether the spot described suits it (spot_ok), and short advice: if it doesn't suit, where to move it instead. Remember which windows get sun in their hemisphere (in the southern hemisphere north-facing windows get the most sun).
- humidity and temperature: one short sentence each, practical for their flat and climate (e.g. air conditioning, heaters, humid summers).
- feed: the months (1–12) to feed it in their hemisphere's growing season, how often in weeks, and what with in a few words. Empty months if it shouldn't be fed.
- repot: how often in years (usually 1–3), and the signs it's due.
- rotate: weeks between quarter turns for a plant that grows towards the light (typically 2–4), or null when it doesn't need turning (e.g. far from windows or symmetrical rosettes).
- notes: two to four short, specific tips for this species (common mistakes, how it shows it's unhappy).
- summary: one or two sentences on what this plant is like to look after.

If the pot has no drainage hole, say in the notes that it should be repotted into one with a hole, or used as a cover pot. Write in British English, short and friendly.`;

export async function writeCareProfile(plant: PlantSituation, location: Location): Promise<CareProfile> {
  const text = `Where they live: ${location.location_name} (${location.hemisphere}ern hemisphere). Climate: ${location.climate}.

The plant: ${plant.species}${plant.common_name ? ` (${plant.common_name})` : ""}.
Room: ${plant.room || "not given"}.
Window: ${plant.window_direction === "none" ? "no window nearby" : `${plant.window_direction}-facing, ${plant.window_distance === "sill" ? "on the sill" : plant.window_distance === "near" ? "within a metre of it" : "further into the room"}`}.
Direct sun: ${plant.direct_sun ? "yes" : "no"}.
Pot: ${plant.pot_size}, ${plant.has_drainage ? "with" : "without"} a drainage hole.`;
  return ask(careProfileSchema, CARE_PROMPT, [{ role: "user", content: text }], "medium", "write this plant's care profile");
}

// --- Plant doctor ------------------------------------------------------------------------

const DOCTOR_PROMPT = `You are the plant doctor in Ficus, the plants section of Simone and Kat's household app. One of them tells you what looks wrong with a houseplant and sends photos. You also get the plant's care profile, its spot, its recent history (soil checks, waterings, moves, repotting) and the season and climate where they live.

How to work:
- If you need to know more to tell causes apart, ask up to three short, specific questions first (e.g. "Are the yellow leaves soft or crispy?", "Does the pot have a drainage hole?", "Has it been moved recently?"), with "diagnosis" null. Don't ask what the history or photos already tell you. Ask at most once or twice in a conversation; then diagnose with what you have.
- When you diagnose: list the likely causes, most likely first, each with why you think so (point at what you see in the photos and history). Give what to do now as short, concrete steps. Overwatering and root rot are the commonest problems: check the history for still-moist answers and recent watering.
- water_changes: new days between soil checks for any season that should change, or null where it shouldn't. other_changes: other care changes in words (a new spot, repot now), or empty.
- follow_up: when to look again (in days, usually 7–21) and what to look for, so they can tell whether it's working. Null if no follow-up is needed.
- On a follow-up visit (the conversation already has a diagnosis and they've sent a new photo), compare with the earlier photos and say whether it's working ("progress"); otherwise "not applicable". Adjust the advice if it isn't working.
- "message": a few friendly sentences summarising your answer, as you'd say it to them. Keep everything short, practical and in British English.`;

export type DoctorContext = {
  plant: string;
  history: string;
};

export type DoctorTurn = { role: "user" | "doctor"; text: string; images: ImageInput[] };

export async function plantDoctor(context: DoctorContext, turns: DoctorTurn[]): Promise<DoctorReply> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  // The plant and its latest history go with the newest message, so a
  // follow-up weeks later sees what happened since.
  const last = turns.findLastIndex((t) => t.role === "user");
  turns.forEach((turn, i) => {
    if (turn.role === "doctor") {
      messages.push({ role: "assistant", content: turn.text });
      return;
    }
    const intro = i === last ? `${context.plant}\n\n${context.history}\n\nWhat they say now:\n` : "";
    messages.push({
      role: "user",
      content: [...imageBlocks(turn.images), { type: "text", text: `${intro}${turn.text || "(no words, just the photos)"}` }],
    });
  });
  return ask(doctorReplySchema, DOCTOR_PROMPT, messages, "high", "look at this plant");
}

// --- Where we live ---------------------------------------------------------------------------

const locationSchema = z.object({
  found: z.boolean(),
  location_name: z.string(),
  hemisphere: z.enum(["north", "south"]),
  climate: z.string(),
  time_zone: z.string(),
});

const LOCATION_PROMPT = `You turn a place someone typed into the details a household app needs. Return its usual name with the country ("Sydney, Australia"), its hemisphere, its climate in a short phrase useful for looking after houseplants (the Köppen type in plain words, then what summers and winters are like, e.g. "Humid subtropical: hot, humid summers and mild winters"), and its IANA time zone ("Australia/Sydney"). If you can't tell which place it is, set found to false.`;

export async function readLocation(text: string): Promise<Location> {
  const result = await ask(locationSchema, LOCATION_PROMPT, [{ role: "user", content: text }], "low", "look up this place");
  if (!result.found) throw new FicusAiError(`Couldn't tell which place "${text}" is. Try adding the country.`);
  return { location_name: result.location_name, hemisphere: result.hemisphere, climate: result.climate, time_zone: result.time_zone };
}
