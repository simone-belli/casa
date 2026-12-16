/**
 * Loading Ficus and keeping its round tasks in Agenda, with any Supabase
 * client: the phones' (as the signed-in person) or the server's (the daily
 * job, so the next round's task appears even if nobody opens Ficus).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIn } from "@/lib/agenda/time";
import { selectAll } from "@/lib/supabase/select-all";
import { uid } from "@/lib/uid";
import { jobDone } from "./actions";
import { planRounds, type RoundAction } from "./rounds";
import { allJobs } from "./schedule";
import {
  DEFAULT_FICUS_SETTINGS,
  DEFAULT_LOCATION,
  type DoctorVisit,
  type Ficus,
  type FicusRound,
  type FicusSettings,
  type Location,
  type Plant,
  type PlantEvent,
  type PlantPhoto,
  type RoundTask,
} from "./types";

function check(error: { message: string } | null): void {
  if (error) throw error;
}

export async function loadFicusWith(db: SupabaseClient): Promise<Ficus> {
  const [plants, events, photos, visits, rounds, settings, location] = await Promise.all([
    selectAll<Plant>((from, to) => db.from("plants").select("*").order("id").range(from, to)),
    selectAll<PlantEvent>((from, to) => db.from("plant_events").select("*").order("id").range(from, to)),
    selectAll<PlantPhoto>((from, to) => db.from("plant_photos").select("*").order("id").range(from, to)),
    selectAll<DoctorVisit>((from, to) => db.from("plant_doctor_visits").select("*").order("id").range(from, to)),
    selectAll<FicusRound>((from, to) => db.from("ficus_rounds").select("*").order("round_date").range(from, to)),
    db.from("ficus_settings").select("round_weekday, round_time, midweek_weekday, reminders").eq("id", 1).maybeSingle(),
    db.from("household_settings").select("location_name, hemisphere, climate, time_zone").eq("id", 1).maybeSingle(),
  ]);
  check(settings.error);
  check(location.error);
  const ids = rounds.map((r) => r.agenda_item_id);
  const tasks: RoundTask[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db
      .from("agenda_items")
      .select("id, title, note, task_status, done_by, starts_at, reminder_minutes")
      .in("id", ids.slice(i, i + 100));
    check(error);
    tasks.push(...((data ?? []) as RoundTask[]));
  }
  return {
    plants,
    events,
    photos,
    visits,
    rounds,
    tasks,
    settings: (settings.data as FicusSettings | null) ?? DEFAULT_FICUS_SETTINGS,
    location: (location.data as Location | null) ?? DEFAULT_LOCATION,
  };
}

/** Records the jobs left on a round whose task was ticked off in Agenda: watered, fed, and so on. */
async function recordTicked(db: SupabaseClient, data: Ficus, action: Extract<RoundAction, { type: "ticked" }>, today: string) {
  for (const job of action.jobs) {
    const plant = data.plants.find((p) => p.id === job.plant_id);
    if (!plant) continue;
    if (job.kind === "follow_up") {
      if (job.visit_id) {
        check((await db.from("plant_doctor_visits").update({ follow_up_on: null }).eq("id", job.visit_id)).error);
      }
      check(
        (
          await db.from("plant_events").insert({
            plant_id: plant.id,
            kind: "follow_up",
            round_date: action.round,
            done_on: today,
            detail: { visit_id: job.visit_id ?? null, note: "Ticked off in Agenda, without a new photo." },
            done_by: action.by,
          })
        ).error,
      );
      continue;
    }
    const { patch, events } = jobDone(plant, job, today, data.location.hemisphere, "watered", action.round);
    if (Object.keys(patch).length > 0) check((await db.from("plants").update(patch).eq("id", plant.id)).error);
    if (events.length > 0) {
      check((await db.from("plant_events").insert(events.map((e) => ({ ...e, done_by: action.by })))).error);
    }
  }
}

/**
 * Carries out a round plan. Each round's row in ficus_rounds is claimed
 * first, so when both phones (or a phone and the server) plan the same
 * change, only one makes it. Returns whether any Agenda task changed.
 */
async function applyRoundActions(db: SupabaseClient, data: Ficus, actions: RoundAction[], assignees: string[], today: string) {
  let changed = false;
  for (const action of actions) {
    switch (action.type) {
      case "create": {
        const id = uid();
        const { error } = await db.from("ficus_rounds").insert({ round_date: action.round, agenda_item_id: id });
        if (error) {
          // Made a moment ago by the other phone.
          if ("code" in error && error.code === "23505") continue;
          throw error;
        }
        check(
          (
            await db.from("agenda_items").insert({
              id,
              kind: "task",
              all_day: false,
              time_zone: data.location.time_zone,
              assignees,
              task_status: "open",
              ...action.fields,
            })
          ).error,
        );
        changed = true;
        break;
      }
      case "update":
        check((await db.from("agenda_items").update(action.fields).eq("id", action.taskId)).error);
        changed = true;
        break;
      case "complete":
        check((await db.from("ficus_rounds").update({ completed_at: new Date().toISOString() }).eq("round_date", action.round)).error);
        check((await db.from("agenda_items").update({ task_status: "done" }).eq("id", action.taskId).eq("task_status", "open")).error);
        changed = true;
        break;
      case "ticked": {
        // Only whoever claims the round records its jobs.
        const { data: claimed, error } = await db
          .from("ficus_rounds")
          .update({ completed_at: new Date().toISOString() })
          .eq("round_date", action.round)
          .is("completed_at", null)
          .select("round_date");
        check(error);
        if (claimed && claimed.length > 0) await recordTicked(db, data, action, today);
        break;
      }
      case "reopen":
        check((await db.from("ficus_rounds").update({ completed_at: null }).eq("round_date", action.round)).error);
        check((await db.from("agenda_items").update({ ...action.fields, task_status: "open" }).eq("id", action.taskId)).error);
        changed = true;
        break;
      case "remove":
        check((await db.from("ficus_rounds").delete().eq("round_date", action.round)).error);
        check((await db.from("agenda_items").delete().eq("id", action.taskId)).error);
        changed = true;
        break;
    }
  }
  return changed;
}

/**
 * Brings Agenda's round tasks in step with Ficus: creates the next round's
 * task, updates its list, ticks it off when everything's done, and records
 * the jobs of a task ticked off in Agenda. `assignees` are both members'
 * ids; `link` is Ficus's address, for the task's note.
 */
export async function reconcileRounds(
  db: SupabaseClient,
  assignees: string[],
  link: string | null,
): Promise<{ changed: boolean; actions: RoundAction[] }> {
  const data = await loadFicusWith(db);
  const today = todayIn(data.location.time_zone);
  const jobs = allJobs(data.plants, data.visits, today, data.settings, data.location.hemisphere);
  const actions = planRounds(data, jobs, today, link);
  const changed = actions.length > 0 && (await applyRoundActions(db, data, actions, assignees, today));
  return { changed, actions };
}
