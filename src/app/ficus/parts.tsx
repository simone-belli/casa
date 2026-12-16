"use client";

import { useEffect, useState } from "react";
import { SafeLink } from "@/components/safe-link";
import { ui } from "@/components/ui";
import { jobDone, type NewEvent } from "@/lib/ficus/actions";
import { plantPhotoUrls, recordJob } from "@/lib/ficus/db";
import { JOB_ICONS, JOB_LABELS, dayText } from "@/lib/ficus/format";
import type { Job, WaterAnswer } from "@/lib/ficus/schedule";
import type { Ficus, Plant, PlantEvent } from "@/lib/ficus/types";
import type { useFicus } from "@/lib/ficus/use-ficus";
import { uid } from "@/lib/uid";

export type Change = ReturnType<typeof useFicus>["change"];

/** Temporary URLs for private photos, by path. */
export function usePhotoUrls(paths: (string | null | undefined)[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = paths.filter(Boolean).sort().join("|");
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    plantPhotoUrls(key.split("|")).then(
      (found) => !cancelled && setUrls((u) => ({ ...u, ...found })),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [key]);
  return urls;
}

/** A plant's photo, or a leaf while there's none. */
export function PlantThumb({ url, size = "h-16 w-16", rounded = "rounded-xl" }: { url: string | undefined; size?: string; rounded?: string }) {
  if (!url) {
    return <div className={`${size} ${rounded} flex shrink-0 items-center justify-center bg-line/60 text-2xl`}>🌿</div>;
  }
  // eslint-disable-next-line @next/next/no-img-element -- signed URLs from private storage
  return <img src={url} alt="" className={`${size} ${rounded} shrink-0 border border-line object-cover`} />;
}

/** A bottom sheet, like the other sections' edit sheets. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col gap-5 overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] shadow-xl"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-2xl">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-2xl text-muted active:bg-line">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The events and plant changes as they'll look once saved, shown straight away. */
function optimistic(data: Ficus, plantId: string, patch: Partial<Plant>, events: NewEvent[], me: string | null): Ficus {
  const now = new Date().toISOString();
  const added: PlantEvent[] = events.map((e) => ({ ...e, id: uid(), done_by: me, done_at: now }));
  return {
    ...data,
    plants: data.plants.map((p) => (p.id === plantId ? { ...p, ...patch } : p)),
    events: [...data.events, ...added],
  };
}

/** Ticks a job off: the plant's dates, its history, and the round's task follow. */
export async function tickJob(
  change: Change,
  data: Ficus,
  job: Job,
  today: string,
  me: string | null,
  answer: WaterAnswer = "watered",
): Promise<boolean> {
  const plant = data.plants.find((p) => p.id === job.plant_id);
  if (!plant) return false;
  // Done ahead of its round (from the plant's page): it belongs to no round.
  const roundDate = job.round <= today || data.rounds.some((r) => r.round_date === job.round) ? job.round : null;
  const { patch, events } = jobDone(plant, job, today, data.location.hemisphere, answer, roundDate);
  return change(
    (d) => optimistic(d, plant.id, patch, events, me),
    () => recordJob(plant.id, patch, events),
  );
}

const button = "rounded-full px-3 py-1.5 text-sm font-semibold shadow-sm active:opacity-80 disabled:opacity-50";

type RowContext = { data: Ficus; change: Change; today: string; me: string | null };

/**
 * One job's line and buttons. Water checks: Watered, Still moist, and a
 * smaller Very dry. Follow-ups open the plant doctor.
 */
function JobLine({ job, plant, showDay, data, change, today, me }: { job: Job; plant: Plant; showDay?: boolean } & RowContext) {
  const [busy, setBusy] = useState(false);
  const act = async (answer?: WaterAnswer) => {
    setBusy(true);
    await tickJob(change, data, job, today, me, answer);
    setBusy(false);
  };
  const howToTell = plant.care_profile?.water.how_to_tell;

  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm">
        <span className="font-semibold">
          {JOB_ICONS[job.kind]} {JOB_LABELS[job.kind]}
        </span>
        {showDay && <span className={job.round < today ? "text-danger" : "text-muted"}> · {job.round < today ? "missed " : ""}{dayText(job.round, today)}</span>}
        {job.kind === "water" && howToTell && <span className="text-muted"> · {howToTell}</span>}
        {job.kind === "follow_up" && job.look_for && <span className="text-muted"> · {job.look_for}</span>}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {job.kind === "water" ? (
          <>
            <button type="button" disabled={busy} onClick={() => act("watered")} className={`${button} bg-brand text-brand-ink`}>
              💧 Watered
            </button>
            <button type="button" disabled={busy} onClick={() => act("still_moist")} className={`${button} border border-line bg-surface`}>
              Still moist
            </button>
            <button type="button" disabled={busy} onClick={() => act("very_dry")} className="px-1 text-sm text-muted underline underline-offset-2 disabled:opacity-50">
              Very dry
            </button>
          </>
        ) : job.kind === "follow_up" ? (
          <SafeLink href={`/ficus/${plant.id}/doctor?visit=${job.visit_id}&round=${job.round}`} className={`${button} bg-brand text-brand-ink`}>
            📷 Take a new photo
          </SafeLink>
        ) : (
          <button type="button" disabled={busy} onClick={() => act()} className={`${button} bg-brand text-brand-ink`}>
            ✓ Done
          </button>
        )}
      </div>
    </div>
  );
}

/** A plant and its jobs on a round (or all its coming jobs, on its own page). */
export function PlantJobs({
  plant,
  jobs,
  photoUrl,
  showDay,
  hidePlant,
  ...context
}: {
  plant: Plant;
  jobs: Job[];
  photoUrl: string | undefined;
  /** Show which day each job is due (missed rounds, the plant's page). */
  showDay?: boolean;
  /** On the plant's own page: just the jobs. */
  hidePlant?: boolean;
} & RowContext) {
  const lines = jobs.map((job) => <JobLine key={`${job.kind}:${job.visit_id ?? ""}`} job={job} plant={plant} showDay={showDay} {...context} />);
  if (hidePlant) return <li className="flex flex-col gap-4 py-3">{lines}</li>;
  return (
    <li className="flex gap-3 py-3">
      <SafeLink href={`/ficus/${plant.id}`} className="shrink-0">
        <PlantThumb url={photoUrl} size="h-14 w-14" />
      </SafeLink>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <SafeLink href={`/ficus/${plant.id}`} className="font-semibold leading-tight">
          {plant.nickname}
        </SafeLink>
        {lines}
      </div>
    </li>
  );
}

/** Jobs grouped by plant, in the order the plants first appear. */
export function byPlant(jobs: Job[]): Job[][] {
  const groups = new Map<string, Job[]>();
  for (const job of jobs) groups.set(job.plant_id, [...(groups.get(job.plant_id) ?? []), job]);
  return [...groups.values()];
}

/** "Loading…" or the reason it couldn't load. */
export function Loading({ failed }: { failed: boolean }) {
  return (
    <p className="py-10 text-center text-muted">
      {failed ? "Couldn't load Ficus. Check your connection, and that the Ficus database migration has been run." : "Loading…"}
    </p>
  );
}

export function ErrorBanner({ error, onClose }: { error: string | null; onClose: () => void }) {
  if (!error) return null;
  return (
    <div className={`${ui.error} flex items-start justify-between gap-3`}>
      <span>{error}</span>
      <button type="button" onClick={onClose} className="font-semibold">
        OK
      </button>
    </div>
  );
}
