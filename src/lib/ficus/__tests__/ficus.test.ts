import { describe, expect, it } from "vitest";
import { jobDone, lastDates } from "../actions";
import { planRounds, roundNote, roundTitle } from "../rounds";
import { allJobs, answerWater, firstOnOrAfter, keepsStayingMoist, plantJobs, seasonOf, waterDays, waterJob } from "../schedule";
import {
  DEFAULT_FICUS_SETTINGS,
  DEFAULT_LOCATION,
  type CareProfile,
  type DoctorVisit,
  type Ficus,
  type Plant,
  type PlantEvent,
} from "../types";

const settings = DEFAULT_FICUS_SETTINGS; // Saturday 09:00, mid-week Wednesday

const profile = (water: Partial<CareProfile["water"]> = {}, extra: Partial<CareProfile> = {}): CareProfile => ({
  summary: "",
  water: { summer_days: 7, autumn_days: 10, winter_days: 14, spring_days: 7, how_to_tell: "", ...water },
  light: { needs: "", spot_ok: true, advice: "" },
  humidity: "",
  temperature: "",
  feed: { months: [], every_weeks: 0, what: "" },
  repot: { every_years: 0, signs: "" },
  rotate: { every_weeks: null, why: "" },
  notes: [],
  ...extra,
});

function plant(overrides: Partial<Plant> = {}): Plant {
  return {
    id: "p1",
    nickname: "Monstera",
    species: null,
    common_name: null,
    room: "Living room",
    window_direction: "north",
    window_distance: "near",
    direct_sun: false,
    pot_size: "medium",
    has_drainage: true,
    care_profile: profile(),
    water_overrides: {},
    last_watered_on: null,
    last_moist_on: null,
    last_fed_on: null,
    last_repotted_on: null,
    last_rotated_on: null,
    moist_streak: 0,
    dry_streak: 0,
    cover_photo: null,
    archived_at: null,
    created_on: "2026-12-01",
    created_by: null,
    updated_by: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const event = (overrides: Partial<PlantEvent>): PlantEvent => ({
  id: Math.random().toString(36),
  plant_id: "p1",
  kind: "watered",
  round_date: null,
  done_on: "2026-12-12",
  detail: null,
  done_by: null,
  done_at: "2026-12-12T00:00:00Z",
  ...overrides,
});

describe("seasons", () => {
  it("follows the southern hemisphere in Sydney", () => {
    expect(seasonOf("2026-12-16", "south")).toBe("summer");
    expect(seasonOf("2026-07-01", "south")).toBe("winter");
    expect(seasonOf("2026-04-01", "south")).toBe("autumn");
    expect(seasonOf("2026-10-01", "south")).toBe("spring");
  });
  it("flips in the northern hemisphere", () => {
    expect(seasonOf("2026-12-16", "north")).toBe("winter");
    expect(seasonOf("2026-04-01", "north")).toBe("spring");
  });
});

describe("watering", () => {
  it("prefers our interval over Claude's", () => {
    expect(waterDays(plant(), "winter")).toBe(14);
    expect(waterDays(plant({ water_overrides: { winter: { days: 21, source: "ours" } } }), "winter")).toBe(21);
  });

  it("puts a weekly plant on the Saturday a week after watering, even if watered a day late", () => {
    // 2026-12-12 and 2026-12-19 are Saturdays.
    expect(waterJob(plant({ last_watered_on: "2026-12-12" }), "2026-12-16", settings, "south").round).toBe("2026-12-19");
    expect(waterJob(plant({ last_watered_on: "2026-12-13" }), "2026-12-16", settings, "south").round).toBe("2026-12-19");
  });

  it("rounds longer intervals to whole weeks", () => {
    const p = plant({ care_profile: profile({ summer_days: 12 }), last_watered_on: "2026-12-12" });
    expect(waterJob(p, "2026-12-16", settings, "south").round).toBe("2026-12-26");
  });

  it("checks twice-a-week plants on Wednesdays too", () => {
    const p = plant({ care_profile: profile({ summer_days: 3 }), last_watered_on: "2026-12-12" });
    expect(waterJob(p, "2026-12-13", settings, "south").round).toBe("2026-12-16");
    const q = plant({ care_profile: profile({ summer_days: 3 }), last_watered_on: "2026-12-16" });
    expect(waterJob(q, "2026-12-16", settings, "south").round).toBe("2026-12-19");
  });

  it("moves a still-moist plant to the next round", () => {
    const p = plant({ last_watered_on: "2026-12-05", last_moist_on: "2026-12-12" });
    expect(waterJob(p, "2026-12-12", settings, "south").round).toBe("2026-12-19");
  });

  it("checks a new plant on its first round", () => {
    expect(waterJob(plant({ created_on: "2026-12-14" }), "2026-12-14", settings, "south").round).toBe("2026-12-19");
  });

  it("lengthens the interval after two still-moist answers", () => {
    const first = answerWater(plant(), "still_moist", "2026-12-12", "summer");
    expect(first.change).toBeNull();
    expect(first.patch.moist_streak).toBe(1);
    const second = answerWater(plant({ moist_streak: 1 }), "still_moist", "2026-12-19", "summer");
    expect(second.change).toMatchObject({ from: 7, to: 14 });
    expect(second.patch.water_overrides?.summer).toEqual({ days: 14, source: "learned" });
  });

  it("makes a weekly plant twice-a-week after two very dry answers", () => {
    const second = answerWater(plant({ dry_streak: 1 }), "very_dry", "2026-12-19", "summer");
    expect(second.change).toMatchObject({ from: 7, to: 4 });
    expect(second.patch.last_watered_on).toBe("2026-12-19");
  });

  it("notices a plant that keeps staying moist", () => {
    const moist = [1, 2, 3].map((i) => event({ kind: "still_moist", done_at: `2026-12-0${i}T00:00:00Z` }));
    expect(keepsStayingMoist("p1", moist)).toBe(true);
    expect(keepsStayingMoist("p1", [...moist, event({ kind: "watered", done_at: "2026-12-09T00:00:00Z" })])).toBe(false);
  });
});

describe("other jobs", () => {
  it("feeds only in the feeding months", () => {
    const p = plant({
      created_on: "2026-05-10",
      care_profile: profile({}, { feed: { months: [9, 10, 11, 12, 1, 2, 3], every_weeks: 4, what: "" } }),
    });
    const feed = plantJobs(p, [], "2026-05-10", settings, "south").find((j) => j.kind === "feed")!;
    expect(feed.due).toBe("2026-09-01");
    expect(feed.round).toBe("2026-09-05");
  });

  it("rotates every few weeks and adds doctor follow-ups", () => {
    const p = plant({ last_rotated_on: "2026-12-05", care_profile: profile({}, { rotate: { every_weeks: 3, why: "" } }) });
    const visit = { id: "v1", plant_id: "p1", status: "open", follow_up_on: "2026-12-20", follow_up_note: "new leaves?" } as DoctorVisit;
    const jobs = plantJobs(p, [visit], "2026-12-16", settings, "south");
    expect(jobs.find((j) => j.kind === "rotate")?.round).toBe("2026-12-26");
    expect(jobs.find((j) => j.kind === "follow_up")).toMatchObject({ round: "2026-12-26", visit_id: "v1" });
  });

  it("gives archived plants no jobs", () => {
    expect(plantJobs(plant({ archived_at: "2026-12-01T00:00:00Z" }), [], "2026-12-16", settings, "south")).toEqual([]);
  });

  it("records a job and works dates out again from history", () => {
    const done = jobDone(plant(), { kind: "feed", round: "2026-12-19" }, "2026-12-19", "south");
    expect(done.patch).toEqual({ last_fed_on: "2026-12-19" });
    expect(done.events[0]).toMatchObject({ kind: "fed", round_date: "2026-12-19" });
    const dates = lastDates(plant(), [event({ kind: "watered", done_on: "2026-12-05" }), event({ kind: "still_moist", done_on: "2026-12-12" })]);
    expect(dates).toMatchObject({ last_watered_on: "2026-12-05", last_moist_on: "2026-12-12", last_fed_on: null });
  });
});

describe("rounds in Agenda", () => {
  const today = "2026-12-16"; // a Wednesday
  const base = (over: Partial<Ficus> = {}): Ficus => ({
    plants: [plant({ last_watered_on: "2026-12-12" }), plant({ id: "p2", nickname: "Fern", last_watered_on: "2026-12-12" })],
    events: [],
    photos: [],
    visits: [],
    rounds: [],
    tasks: [],
    settings,
    location: DEFAULT_LOCATION,
    ...over,
  });
  const jobsOf = (data: Ficus, day = today) => allJobs(data.plants, data.visits, day, data.settings, "south");

  it("creates the next Saturday's task, at 09:00 Sydney time with a reminder", () => {
    const data = base();
    const actions = planRounds(data, jobsOf(data), today, "https://casa.example/ficus");
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      type: "create",
      round: "2026-12-19",
      fields: { title: "🌿 Plants: water check", starts_at: "2026-12-18T22:00:00.000Z", reminder_minutes: 0 },
    });
    expect((actions[0] as { fields: { note: string } }).fields.note).toContain("Check water: Monstera and Fern");
  });

  it("ticks the task off once every job is done", () => {
    const data = base({
      plants: [plant({ last_watered_on: "2026-12-19" })],
      events: [event({ round_date: "2026-12-19", done_on: "2026-12-19" })],
      rounds: [{ round_date: "2026-12-19", agenda_item_id: "t1", completed_at: null, created_at: "" }],
      tasks: [{ id: "t1", title: "x", note: "", task_status: "open", done_by: null, starts_at: null, reminder_minutes: 0 }],
    });
    expect(planRounds(data, jobsOf(data, "2026-12-19"), "2026-12-19", null)).toEqual([
      { type: "complete", round: "2026-12-19", taskId: "t1" },
    ]);
  });

  it("records the jobs of a task ticked off in Agenda", () => {
    const data = base({
      rounds: [{ round_date: "2026-12-19", agenda_item_id: "t1", completed_at: null, created_at: "" }],
      tasks: [{ id: "t1", title: "x", note: "", task_status: "done", done_by: "kat", starts_at: null, reminder_minutes: 0 }],
    });
    const actions = planRounds(data, jobsOf(data, "2026-12-19"), "2026-12-19", null);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ type: "ticked", round: "2026-12-19", by: "kat" });
    expect((actions[0] as { jobs: unknown[] }).jobs).toHaveLength(2);
  });

  it("removes a task whose jobs went away before anything was done", () => {
    const data = base({
      plants: [],
      rounds: [{ round_date: "2026-12-19", agenda_item_id: "t1", completed_at: null, created_at: "" }],
      tasks: [{ id: "t1", title: "x", note: "", task_status: "open", done_by: null, starts_at: null, reminder_minutes: 0 }],
    });
    expect(planRounds(data, [], today, null)).toEqual([{ type: "remove", round: "2026-12-19", taskId: "t1" }]);
  });

  it("leaves alone a round whose task was deleted in Agenda", () => {
    const data = base({ rounds: [{ round_date: "2026-12-19", agenda_item_id: "gone", completed_at: null, created_at: "" }] });
    expect(planRounds(data, jobsOf(data), today, null)).toEqual([]);
  });

  it("keeps a missed round's task as it is, without copying its jobs onto the next round", () => {
    const data = base({ plants: [plant({ last_watered_on: "2026-12-05" })] });
    const jobs = jobsOf(data, "2026-12-16");
    expect(jobs[0].round).toBe("2026-12-12");
    expect(planRounds(data, jobs, "2026-12-16", null).map((a) => a.round)).toEqual(["2026-12-12"]);
  });

  it("names the extra jobs in the title", () => {
    const p = [plant(), plant({ id: "p2", nickname: "Fern" })];
    const jobs = [
      { plant_id: "p1", kind: "water" as const, due: "", round: "2026-12-19" },
      { plant_id: "p2", kind: "feed" as const, due: "", round: "2026-12-19" },
    ];
    expect(roundTitle("2026-12-19", jobs, p, settings)).toBe("🌿 Plants: water check + feed Fern");
    expect(roundTitle("2026-12-16", jobs.slice(0, 1), p, settings)).toBe("🌿 Plants: mid-week check");
    expect(roundNote(jobs, p, null)).toContain("Feed: Fern");
  });

  it("lands every job on a round day", () => {
    expect(firstOnOrAfter("2026-12-20", [6, 3])).toBe("2026-12-23");
  });
});
