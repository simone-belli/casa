/** What ticking off a job changes on a plant, and recalculating after an entry is removed. */
import { answerWater, seasonOf, type Job, type WaterAnswer } from "./schedule";
import type { EventKind, Plant, PlantEvent, Season } from "./types";

export type NewEvent = {
  plant_id: string;
  kind: EventKind;
  round_date: string | null;
  done_on: string;
  detail: Record<string, unknown> | null;
};

export const SEASON_NAMES: Record<Season, string> = { summer: "Summer", autumn: "Autumn", winter: "Winter", spring: "Spring" };

/**
 * Ticking off a job (follow-ups are done through the plant doctor instead).
 * `answer` is for watering: watered, very dry or still moist.
 */
export function jobDone(
  plant: Plant,
  job: Pick<Job, "kind" | "round">,
  today: string,
  hemisphere: "north" | "south",
  answer: WaterAnswer = "watered",
  roundDate: string | null = job.round,
): { patch: Partial<Plant>; events: NewEvent[] } {
  const event = (kind: EventKind, detail: Record<string, unknown> | null = null): NewEvent => ({
    plant_id: plant.id,
    kind,
    round_date: roundDate,
    done_on: today,
    detail,
  });
  switch (job.kind) {
    case "water": {
      const season = seasonOf(today, hemisphere);
      const { patch, change } = answerWater(plant, answer, today, season);
      const events = [event(answer)];
      if (change) {
        events.push({
          ...event("interval_changed", { ...change, source: "learned" }),
          round_date: null,
        });
      }
      return { patch, events };
    }
    case "feed":
      return { patch: { last_fed_on: today }, events: [event("fed")] };
    case "repot":
      return { patch: { last_repotted_on: today }, events: [event("repotted")] };
    case "rotate":
      return { patch: { last_rotated_on: today }, events: [event("rotated")] };
    case "follow_up":
      return { patch: {}, events: [] };
  }
}

/** The plant's last-done dates as its remaining history has them (after an entry is removed). */
export function lastDates(
  plant: Plant,
  events: PlantEvent[],
): Pick<Plant, "last_watered_on" | "last_moist_on" | "last_fed_on" | "last_repotted_on" | "last_rotated_on"> {
  const mine = events.filter((e) => e.plant_id === plant.id);
  const latest = (...kinds: EventKind[]) =>
    mine
      .filter((e) => kinds.includes(e.kind))
      .map((e) => e.done_on)
      .sort()
      .at(-1) ?? null;
  const watered = latest("watered", "very_dry");
  const moist = latest("still_moist");
  // When a plant is added, its last watering is recorded as an entry too, so
  // the history alone says when everything was last done.
  return {
    last_watered_on: watered,
    last_moist_on: moist && (!watered || moist >= watered) ? moist : null,
    last_fed_on: latest("fed"),
    last_repotted_on: latest("repotted"),
    last_rotated_on: latest("rotated"),
  };
}

/** History entries that tick off a job, and so can be undone. */
export const UNDOABLE: EventKind[] = ["watered", "very_dry", "still_moist", "fed", "repotted", "rotated"];
