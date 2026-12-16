/**
 * Keeping Agenda's round tasks in step with Ficus. `planRounds` compares
 * the jobs with the round tasks and says what to change; db.ts carries it
 * out. It's pure, so both phones agree on the plan.
 */
import { zonedToUtc } from "@/lib/agenda/time";
import { isMainRound, liveRounds, type Job, type JobKind } from "./schedule";
import type { Ficus, FicusSettings, Plant, RoundTask } from "./types";

export const TASK_PREFIX = "🌿 Plants";

const VERBS: Record<JobKind, string> = {
  water: "Check water",
  feed: "Feed",
  repot: "Repot",
  rotate: "Turn a quarter",
  follow_up: "Follow up",
};

/** "the fern, the peace lily and the monstera" → plain list of nicknames. */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const nameOf = (plants: Plant[], id: string) => plants.find((p) => p.id === id)?.nickname ?? "a plant";

/** The task's title: what kind of round, and any jobs besides watering. */
export function roundTitle(date: string, jobs: Job[], plants: Plant[], settings: FicusSettings): string {
  const base = isMainRound(date, settings) ? "water check" : "mid-week check";
  const hasWater = jobs.some((j) => j.kind === "water");
  const others = jobs.filter((j) => j.kind !== "water");
  const describe = (j: Job) => `${j.kind === "follow_up" ? "check on" : VERBS[j.kind].toLowerCase()} ${nameOf(plants, j.plant_id)}`;
  const extra =
    others.length === 0 ? null : others.length === 1 ? describe(others[0]) : `${others.length} more jobs`;
  if (!hasWater) return `${TASK_PREFIX}: ${others.length === 1 ? describe(others[0]) : `${others.length} jobs`}`;
  return `${TASK_PREFIX}: ${base}${extra ? ` + ${extra}` : ""}`;
}

/** The task's note: one line per kind of job, then where to tick them off. */
export function roundNote(jobs: Job[], plants: Plant[], link: string | null): string {
  const lines: string[] = [];
  for (const kind of ["water", "feed", "repot", "rotate"] as const) {
    const names = jobs.filter((j) => j.kind === kind).map((j) => nameOf(plants, j.plant_id));
    if (names.length > 0) lines.push(`${VERBS[kind]}: ${listNames(names)}`);
  }
  for (const job of jobs.filter((j) => j.kind === "follow_up")) {
    lines.push(`Follow up: ${nameOf(plants, job.plant_id)}${job.look_for ? ` (${job.look_for})` : ""}. Take a new photo.`);
  }
  lines.push("", "Feel the soil first: water only if it's dry. Tick plants off one by one in Ficus" + (link ? `: ${link}` : "."));
  return lines.join("\n");
}

export type RoundTaskFields = {
  title: string;
  note: string;
  starts_at: string;
  reminder_minutes: number | null;
};

export function roundTaskFields(
  date: string,
  jobs: Job[],
  data: Pick<Ficus, "plants" | "settings" | "location">,
  link: string | null,
): RoundTaskFields {
  return {
    title: roundTitle(date, jobs, data.plants, data.settings),
    note: roundNote(jobs, data.plants, link),
    starts_at: zonedToUtc(date, data.settings.round_time, data.location.time_zone).toISOString(),
    reminder_minutes: data.settings.reminders ? 0 : null,
  };
}

export type RoundAction =
  | { type: "create"; round: string; fields: RoundTaskFields }
  | { type: "update"; round: string; taskId: string; fields: Partial<RoundTaskFields> }
  /** Every job is done: tick the task off. */
  | { type: "complete"; round: string; taskId: string }
  /** The task was ticked off in Agenda or Google: record the jobs left as done. */
  | { type: "ticked"; round: string; jobs: Job[]; by: string | null }
  /** A job came back (a history entry was removed): open the task again. */
  | { type: "reopen"; round: string; taskId: string; fields: RoundTaskFields }
  /** Nothing on the round any more and nothing was done on it. */
  | { type: "remove"; round: string; taskId: string };

const sameInstant = (a: string | null, b: string) => a !== null && new Date(a).getTime() === new Date(b).getTime();

function changedFields(task: RoundTask, fields: RoundTaskFields): Partial<RoundTaskFields> {
  const changed: Partial<RoundTaskFields> = {};
  if (task.title !== fields.title) changed.title = fields.title;
  if ((task.note ?? "") !== fields.note) changed.note = fields.note;
  if (!sameInstant(task.starts_at, fields.starts_at)) changed.starts_at = fields.starts_at;
  if (task.reminder_minutes !== fields.reminder_minutes) changed.reminder_minutes = fields.reminder_minutes;
  return changed;
}

/** What to change in Agenda so each live round has a task listing its open jobs. */
export function planRounds(data: Ficus, jobs: Job[], today: string, link: string | null): RoundAction[] {
  const live = new Set(liveRounds(jobs, today, data.settings));
  const dates = new Set([...live, ...data.rounds.map((r) => r.round_date)]);
  const actions: RoundAction[] = [];

  for (const round of [...dates].sort()) {
    const onRound = jobs.filter((j) => j.round === round);
    const row = data.rounds.find((r) => r.round_date === round);
    const task = row ? data.tasks.find((t) => t.id === row.agenda_item_id) : undefined;
    // Deleted in Agenda: leave the round alone (its jobs still show in Ficus).
    if (row && !task) continue;
    const anythingDone = data.events.some((e) => e.round_date === round);

    if (onRound.length > 0) {
      if (!row || !task) {
        if (live.has(round)) actions.push({ type: "create", round, fields: roundTaskFields(round, onRound, data, link) });
        continue;
      }
      const fields = roundTaskFields(round, onRound, data, link);
      if (task.task_status === "done") {
        if (row.completed_at === null) actions.push({ type: "ticked", round, jobs: onRound, by: task.done_by });
        else actions.push({ type: "reopen", round, taskId: task.id, fields });
        continue;
      }
      const changed = changedFields(task, fields);
      if (Object.keys(changed).length > 0) actions.push({ type: "update", round, taskId: task.id, fields: changed });
      continue;
    }

    if (!row || !task) continue;
    if (anythingDone) {
      if (task.task_status !== "done" || row.completed_at === null) actions.push({ type: "complete", round, taskId: task.id });
    } else {
      actions.push({ type: "remove", round, taskId: task.id });
    }
  }
  return actions;
}
