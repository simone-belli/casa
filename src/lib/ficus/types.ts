import { z } from "zod";

export const SEASONS = ["summer", "autumn", "winter", "spring"] as const;
export type Season = (typeof SEASONS)[number];

export const WINDOW_DIRECTIONS = ["north", "east", "south", "west", "none"] as const;
export type WindowDirection = (typeof WINDOW_DIRECTIONS)[number];
export const WINDOW_DISTANCES = ["sill", "near", "far"] as const;
export type WindowDistance = (typeof WINDOW_DISTANCES)[number];
export const POT_SIZES = ["small", "medium", "large"] as const;
export type PotSize = (typeof POT_SIZES)[number];

/** Claude's care profile for one plant in its spot (stored in plants.care_profile). */
export const careProfileSchema = z.object({
  /** One or two sentences: what this plant is like to look after. */
  summary: z.string(),
  water: z.object({
    /** Days between soil checks, per season, for this plant in this spot and climate. */
    summer_days: z.number(),
    autumn_days: z.number(),
    winter_days: z.number(),
    spring_days: z.number(),
    /** How to tell it needs water, e.g. "Water when the top 2–3 cm is dry". */
    how_to_tell: z.string(),
  }),
  light: z.object({
    needs: z.string(),
    /** Whether the plant's current spot suits it. */
    spot_ok: z.boolean(),
    /** Advice on the spot, e.g. a better place if it doesn't suit. */
    advice: z.string(),
  }),
  humidity: z.string(),
  temperature: z.string(),
  feed: z.object({
    /** Months (1–12) when it should be fed; empty if it doesn't need feeding. */
    months: z.array(z.number()),
    every_weeks: z.number(),
    what: z.string(),
  }),
  repot: z.object({
    every_years: z.number(),
    signs: z.string(),
  }),
  rotate: z.object({
    /** Weeks between quarter turns, or null if it doesn't need turning. */
    every_weeks: z.number().nullable(),
    why: z.string(),
  }),
  /** Things particular to the species. */
  notes: z.array(z.string()),
});
export type CareProfile = z.infer<typeof careProfileSchema>;

export type WaterOverride = { days: number; source: "ours" | "learned" };
export type WaterOverrides = Partial<Record<Season, WaterOverride>>;

export type Plant = {
  id: string;
  nickname: string;
  species: string | null;
  common_name: string | null;
  room: string;
  window_direction: WindowDirection;
  window_distance: WindowDistance;
  direct_sun: boolean;
  pot_size: PotSize;
  has_drainage: boolean;
  care_profile: CareProfile | null;
  water_overrides: WaterOverrides;
  last_watered_on: string | null;
  last_moist_on: string | null;
  last_fed_on: string | null;
  last_repotted_on: string | null;
  last_rotated_on: string | null;
  moist_streak: number;
  dry_streak: number;
  cover_photo: string | null;
  archived_at: string | null;
  created_on: string;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export const EVENT_KINDS = [
  "watered",
  "very_dry",
  "still_moist",
  "fed",
  "repotted",
  "rotated",
  "follow_up",
  "moved",
  "interval_changed",
  "note",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export type PlantEvent = {
  id: string;
  plant_id: string;
  kind: EventKind;
  round_date: string | null;
  done_on: string;
  detail: Record<string, unknown> | null;
  done_by: string | null;
  done_at: string;
};

export type PlantPhoto = {
  id: string;
  plant_id: string;
  path: string;
  taken_on: string;
  doctor_visit_id: string | null;
  created_by: string | null;
  created_at: string;
};

/** The plant doctor's answer: questions first if it needs to know more, then a diagnosis. */
export const doctorReplySchema = z.object({
  /** What the doctor says, in a few friendly sentences. */
  message: z.string(),
  /** Follow-up questions; empty once it's ready to diagnose. */
  questions: z.array(z.string()),
  /** Null while it's still asking questions. */
  diagnosis: z
    .object({
      causes: z.array(
        z.object({
          cause: z.string(),
          likelihood: z.enum(["likely", "possible", "less likely"]),
          why: z.string(),
        }),
      ),
      steps: z.array(z.string()),
      /** New watering intervals in days, per season; null where unchanged. */
      water_changes: z.object({
        summer_days: z.number().nullable(),
        autumn_days: z.number().nullable(),
        winter_days: z.number().nullable(),
        spring_days: z.number().nullable(),
      }),
      /** Other care changes in words (a new spot, repot now), or empty. */
      other_changes: z.array(z.string()),
      follow_up: z
        .object({
          in_days: z.number(),
          look_for: z.string(),
        })
        .nullable(),
      /** On a follow-up: whether the treatment seems to be working. */
      progress: z.enum(["better", "same", "worse", "not applicable"]),
    })
    .nullable(),
});
export type DoctorReply = z.infer<typeof doctorReplySchema>;
export type Diagnosis = NonNullable<DoctorReply["diagnosis"]>;

export type DoctorMessage = {
  role: "user" | "doctor";
  text: string;
  /** Storage paths of photos sent with the message. */
  photos?: string[];
  /** The doctor's questions, if it asked any. */
  questions?: string[];
  at: string;
};

export type DoctorVisit = {
  id: string;
  plant_id: string;
  status: "open" | "resolved";
  messages: DoctorMessage[];
  diagnosis: Diagnosis | null;
  follow_up_on: string | null;
  follow_up_note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type FicusRound = {
  round_date: string;
  agenda_item_id: string;
  completed_at: string | null;
  created_at: string;
};

export type FicusSettings = {
  /** 0 = Sunday … 6 = Saturday. */
  round_weekday: number;
  round_time: string;
  midweek_weekday: number;
  reminders: boolean;
};

export const DEFAULT_FICUS_SETTINGS: FicusSettings = { round_weekday: 6, round_time: "09:00", midweek_weekday: 3, reminders: true };

/** Where we live (Casa setting). */
export type Location = {
  location_name: string;
  hemisphere: "north" | "south";
  climate: string;
  time_zone: string;
};

export const DEFAULT_LOCATION: Location = {
  location_name: "Sydney, Australia",
  hemisphere: "south",
  climate: "Humid subtropical: hot, humid summers and mild winters",
  time_zone: "Australia/Sydney",
};

/** The round tasks' Agenda rows, as far as Ficus needs them. */
export type RoundTask = {
  id: string;
  title: string;
  note: string | null;
  task_status: "open" | "done" | null;
  done_by: string | null;
  starts_at: string | null;
  reminder_minutes: number | null;
};

/** Everything in Ficus, loaded in one go (it's small). */
export type Ficus = {
  plants: Plant[];
  events: PlantEvent[];
  photos: PlantPhoto[];
  visits: DoctorVisit[];
  rounds: FicusRound[];
  tasks: RoundTask[];
  settings: FicusSettings;
  location: Location;
};
