/** Words for plants, jobs and history entries, shared by the screens and the plant doctor. */
import { daysBetween, weekday } from "@/lib/agenda/time";
import { SEASON_NAMES } from "./actions";
import type { JobKind } from "./schedule";
import type { Plant, PlantEvent, Season } from "./types";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function spotText(plant: Pick<Plant, "room" | "window_direction" | "window_distance" | "direct_sun">): string {
  const room = plant.room.trim() || "No room given";
  if (plant.window_direction === "none") return `${room}, away from windows`;
  const distance = plant.window_distance === "sill" ? "on the sill of" : plant.window_distance === "near" ? "near" : "away from";
  return `${room}, ${distance} a ${plant.window_direction}-facing window${plant.direct_sun ? ", some direct sun" : ""}`;
}

/** "Today", "Tomorrow", "Saturday", "Sat 3 Jan", or "last Saturday" for a recent past date. */
export function dayText(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff === -1) return "yesterday";
  if (diff > 1 && diff < 7) return WEEKDAYS[weekday(date)];
  if (diff < -1 && diff > -7) return `last ${WEEKDAYS[weekday(date)]}`;
  return shortDate(date);
}

export function shortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS[weekday(date)].slice(0, 3)} ${d} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ""}`;
}

export const JOB_LABELS: Record<JobKind, string> = {
  water: "Water check",
  feed: "Feed",
  repot: "Repot",
  rotate: "Turn a quarter",
  follow_up: "Plant doctor follow-up",
};

export const JOB_ICONS: Record<JobKind, string> = { water: "💧", feed: "🧪", repot: "🪴", rotate: "🔄", follow_up: "🩺" };

export const daysText = (days: number) => (days === 1 ? "every day" : `every ${days} days`);

export function seasonName(season: Season): string {
  return SEASON_NAMES[season];
}

/** A history entry in words. */
export function describeEvent(event: PlantEvent): string {
  const d = event.detail ?? {};
  switch (event.kind) {
    case "watered":
      return d.estimated ? "Last watered (roughly, when added)" : "Watered";
    case "very_dry":
      return "Watered: the soil was bone dry";
    case "still_moist":
      return "Checked: still moist, no water";
    case "fed":
      return "Fed";
    case "repotted":
      return "Repotted";
    case "rotated":
      return "Turned a quarter";
    case "follow_up": {
      const progress = typeof d.progress === "string" && d.progress !== "not applicable" ? `: ${d.progress}` : "";
      return `Plant doctor follow-up${progress}${typeof d.note === "string" ? ` (${d.note})` : ""}`;
    }
    case "moved":
      return `Moved: ${typeof d.to === "string" ? d.to : "a new spot"}`;
    case "interval_changed": {
      const season = typeof d.season === "string" ? SEASON_NAMES[d.season as Season] : "";
      const why = typeof d.reason === "string" ? `: ${d.reason}` : "";
      return `${season} watering changed from every ${d.from} to every ${d.to} days${why}`;
    }
    case "note":
      return typeof d.text === "string" ? d.text : "Note";
  }
}
