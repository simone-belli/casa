/**
 * When each plant's care is due and which round it goes on. Everything here
 * is worked out from the plants' last-done dates, so nothing needs a
 * scheduled job: a new season or a changed setting moves the dates at once.
 */
import { addDays, addMonths, dateParts, makeDate, weekday } from "@/lib/agenda/time";
import type { DoctorVisit, FicusSettings, Plant, PlantEvent, Season } from "./types";

// --- Seasons ------------------------------------------------------------------

const SOUTH: Record<number, Season> = {
  12: "summer", 1: "summer", 2: "summer",
  3: "autumn", 4: "autumn", 5: "autumn",
  6: "winter", 7: "winter", 8: "winter",
  9: "spring", 10: "spring", 11: "spring",
};
const OPPOSITE: Record<Season, Season> = { summer: "winter", winter: "summer", autumn: "spring", spring: "autumn" };

export function seasonOf(date: string, hemisphere: "north" | "south"): Season {
  const season = SOUTH[dateParts(date).month];
  return hemisphere === "south" ? season : OPPOSITE[season];
}

/** The months (1–12) of a season, in order. */
export function seasonMonths(season: Season, hemisphere: "north" | "south"): number[] {
  const south = hemisphere === "south" ? season : OPPOSITE[season];
  return Object.entries(SOUTH)
    .filter(([, s]) => s === south)
    .map(([m]) => Number(m))
    .sort((a, b) => ((a + 1) % 12) - ((b + 1) % 12));
}

// --- Watering intervals -----------------------------------------------------------

/** Used until a plant has a care profile. */
export const DEFAULT_WATER_DAYS = 7;
/** Plants watered this often or more are checked twice a week. */
export const TWICE_A_WEEK_MAX_DAYS = 4;

/** Days between soil checks for a plant in a season, ours or learned first, then Claude's. */
export function waterDays(plant: Pick<Plant, "care_profile" | "water_overrides">, season: Season): number {
  const override = plant.water_overrides?.[season]?.days;
  if (override && override > 0) return override;
  const profiled = plant.care_profile?.water[`${season}_days`];
  return profiled && profiled > 0 ? Math.round(profiled) : DEFAULT_WATER_DAYS;
}

export const isTwiceAWeek = (days: number) => days <= TWICE_A_WEEK_MAX_DAYS;

// --- Rounds -------------------------------------------------------------------------

/** The weekdays a job can go on: the main round, plus the mid-week check for twice-a-week watering. */
function roundWeekdays(settings: FicusSettings, twiceAWeek: boolean): number[] {
  return twiceAWeek ? [settings.round_weekday, settings.midweek_weekday] : [settings.round_weekday];
}

/** The first of the given weekdays on or after a date. */
export function firstOnOrAfter(date: string, weekdays: number[]): string {
  for (let i = 0; i < 7; i++) {
    const day = addDays(date, i);
    if (weekdays.includes(weekday(day))) return day;
  }
  return date;
}

export const isMainRound = (date: string, settings: FicusSettings) => weekday(date) === settings.round_weekday;

/** The next main round and mid-week check on or after today. */
export function nextRounds(today: string, settings: FicusSettings): { main: string; midweek: string } {
  return {
    main: firstOnOrAfter(today, [settings.round_weekday]),
    midweek: firstOnOrAfter(today, [settings.midweek_weekday]),
  };
}

// --- Jobs ---------------------------------------------------------------------------

export const JOB_KINDS = ["water", "feed", "repot", "rotate", "follow_up"] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export type Job = {
  plant_id: string;
  kind: JobKind;
  /** The day it's due. */
  due: string;
  /** The round it goes on: the first round on or after the due day. */
  round: string;
  /** Follow-ups: the visit, and what to look for. */
  visit_id?: string;
  look_for?: string | null;
};

/** The weekly due day: whole weeks after it was done, landing on the round within a few days either side. */
function weeksLater(done: string, days: number): string {
  const weeks = Math.max(1, Math.round(days / 7));
  return addDays(done, weeks * 7 - 3);
}

export function waterJob(plant: Plant, today: string, settings: FicusSettings, hemisphere: "north" | "south"): Job {
  const days = waterDays(plant, seasonOf(today, hemisphere));
  const twice = isTwiceAWeek(days);
  let due: string;
  if (plant.last_moist_on && (!plant.last_watered_on || plant.last_moist_on >= plant.last_watered_on)) {
    // Still moist: the next round after the check.
    due = addDays(plant.last_moist_on, 1);
  } else if (plant.last_watered_on) {
    due = twice ? addDays(plant.last_watered_on, Math.max(1, days - 1)) : weeksLater(plant.last_watered_on, days);
  } else {
    due = plant.created_on;
  }
  return { plant_id: plant.id, kind: "water", due, round: firstOnOrAfter(due, roundWeekdays(settings, twice)) };
}

function feedDue(plant: Plant): string | null {
  const feed = plant.care_profile?.feed;
  if (!feed || feed.months.length === 0 || feed.every_weeks <= 0) return null;
  const base = plant.last_fed_on ? weeksLater(plant.last_fed_on, feed.every_weeks * 7) : plant.created_on;
  // Within the feeding months, or else the start of the next one.
  for (let i = 0; i < 12; i++) {
    const day = i === 0 ? base : addMonths(makeDate(dateParts(base).year, dateParts(base).month, 1), i);
    if (feed.months.includes(dateParts(day).month)) return day;
  }
  return null;
}

function repotDue(plant: Plant): string | null {
  const years = plant.care_profile?.repot.every_years;
  if (!years || years <= 0) return null;
  return addMonths(plant.last_repotted_on ?? plant.created_on, Math.round(years * 12));
}

function rotateDue(plant: Plant): string | null {
  const weeks = plant.care_profile?.rotate.every_weeks;
  if (!weeks || weeks <= 0) return null;
  return weeksLater(plant.last_rotated_on ?? plant.created_on, weeks * 7);
}

/** Every job for a plant, due or not, each on its round. Archived plants have none. */
export function plantJobs(
  plant: Plant,
  visits: DoctorVisit[],
  today: string,
  settings: FicusSettings,
  hemisphere: "north" | "south",
): Job[] {
  if (plant.archived_at) return [];
  const main = [settings.round_weekday];
  const on = (kind: JobKind, due: string | null): Job[] =>
    due ? [{ plant_id: plant.id, kind, due, round: firstOnOrAfter(due, main) }] : [];
  const followUps = visits
    .filter((v) => v.plant_id === plant.id && v.status === "open" && v.follow_up_on)
    .map(
      (v): Job => ({
        plant_id: plant.id,
        kind: "follow_up",
        due: v.follow_up_on!,
        round: firstOnOrAfter(v.follow_up_on!, main),
        visit_id: v.id,
        look_for: v.follow_up_note,
      }),
    );
  return [
    waterJob(plant, today, settings, hemisphere),
    ...on("feed", feedDue(plant)),
    ...on("repot", repotDue(plant)),
    ...on("rotate", rotateDue(plant)),
    ...followUps,
  ];
}

export function allJobs(
  plants: Plant[],
  visits: DoctorVisit[],
  today: string,
  settings: FicusSettings,
  hemisphere: "north" | "south",
): Job[] {
  return plants.flatMap((p) => plantJobs(p, visits, today, settings, hemisphere));
}

/**
 * Round dates that are live: missed rounds with jobs still open, and the next
 * main round and mid-week check if they have any jobs.
 */
export function liveRounds(jobs: Job[], today: string, settings: FicusSettings): string[] {
  const next = nextRounds(today, settings);
  const dates = new Set<string>();
  for (const job of jobs) {
    if (job.round < today || job.round === next.main || job.round === next.midweek) dates.add(job.round);
  }
  return [...dates].sort();
}

// --- Watering answers ----------------------------------------------------------------

export const WATER_ANSWERS = ["watered", "very_dry", "still_moist"] as const;
export type WaterAnswer = (typeof WATER_ANSWERS)[number];

/** Answers in a row before the interval changes. */
const STREAK = 2;

export type IntervalChange = { season: Season; from: number; to: number; reason: string };

/**
 * What a soil check changes on the plant: its last-done dates, its answer
 * streaks and, after two of the same answer in a row, the season's interval.
 */
export function answerWater(
  plant: Plant,
  answer: WaterAnswer,
  today: string,
  season: Season,
): { patch: Partial<Plant>; change: IntervalChange | null } {
  const days = waterDays(plant, season);
  if (answer === "still_moist") {
    const streak = plant.moist_streak + 1;
    if (streak < STREAK) return { patch: { last_moist_on: today, moist_streak: streak, dry_streak: 0 }, change: null };
    const to = isTwiceAWeek(days) ? (days + 2 > TWICE_A_WEEK_MAX_DAYS ? 7 : days + 2) : days + 7;
    return {
      patch: {
        last_moist_on: today,
        moist_streak: 0,
        dry_streak: 0,
        water_overrides: { ...plant.water_overrides, [season]: { days: to, source: "learned" } },
      },
      change: { season, from: days, to, reason: "the soil was still moist twice in a row" },
    };
  }
  const base = { last_watered_on: today, last_moist_on: null, moist_streak: 0 };
  if (answer === "watered") return { patch: { ...base, dry_streak: 0 }, change: null };
  const streak = plant.dry_streak + 1;
  if (streak < STREAK) return { patch: { ...base, dry_streak: streak }, change: null };
  const to = isTwiceAWeek(days) ? Math.max(2, days - 1) : days <= 10 ? TWICE_A_WEEK_MAX_DAYS : days - 7;
  return {
    patch: {
      ...base,
      dry_streak: 0,
      water_overrides: { ...plant.water_overrides, [season]: { days: to, source: "learned" } },
    },
    change: { season, from: days, to, reason: "the soil was bone dry twice in a row" },
  };
}

/** The plant's last few soil checks were all "still moist": too little light, or too much water. */
export function keepsStayingMoist(plantId: string, events: PlantEvent[], count = 3): boolean {
  const checks = events
    .filter((e) => e.plant_id === plantId && (e.kind === "watered" || e.kind === "very_dry" || e.kind === "still_moist"))
    .sort((a, b) => b.done_at.localeCompare(a.done_at))
    .slice(0, count);
  return checks.length === count && checks.every((e) => e.kind === "still_moist");
}
