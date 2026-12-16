"use client";

import { useMemo } from "react";
import { SafeLink } from "@/components/safe-link";
import { ui } from "@/components/ui";
import { dayText, JOB_LABELS } from "@/lib/ficus/format";
import { describeEvent } from "@/lib/ficus/format";
import { isMainRound, keepsStayingMoist, nextRounds } from "@/lib/ficus/schedule";
import type { Ficus, Plant } from "@/lib/ficus/types";
import { useFicus, useJobs, useToday } from "@/lib/ficus/use-ficus";
import { useHousehold } from "@/lib/household";
import { byPlant, ErrorBanner, Loading, PlantJobs, PlantThumb, usePhotoUrls, type Change } from "./parts";

type Attention = { plant: Plant; reason: string; href: string };

/** Plants that need a look, besides missed jobs. */
function attention(data: Ficus): Attention[] {
  const items: Attention[] = [];
  for (const plant of data.plants.filter((p) => !p.archived_at)) {
    if (keepsStayingMoist(plant.id, data.events)) {
      items.push({
        plant,
        reason: "Still moist three checks running: it may need more light, or less water.",
        href: `/ficus/${plant.id}`,
      });
    }
    // Open visits that are waiting on us; a scheduled follow-up is on its round instead.
    for (const visit of data.visits.filter((v) => v.plant_id === plant.id && v.status === "open" && !v.follow_up_on)) {
      items.push({
        plant,
        reason: visit.diagnosis ? "Plant doctor visit still open: mark it resolved once it's sorted" : "The plant doctor is waiting for your answer",
        href: `/ficus/${plant.id}/doctor?visit=${visit.id}`,
      });
    }
    if (!plant.has_drainage) items.push({ plant, reason: "Its pot has no drainage hole", href: `/ficus/${plant.id}` });
  }
  return items;
}

export function PlantsView() {
  const { data, loadFailed, error, clearError, change } = useFicus();
  const today = useToday(data?.location.time_zone);
  const jobs = useJobs(data, today);
  const { me, nameOf } = useHousehold();
  const urls = usePhotoUrls(data?.plants.map((p) => p.cover_photo) ?? []);

  const view = useMemo(() => {
    if (!data || !today) return null;
    const next = nextRounds(today, data.settings);
    const missed = jobs.filter((j) => j.round < today).sort((a, b) => a.round.localeCompare(b.round));
    const upcoming = [next.main, next.midweek].sort();
    const rounds = upcoming
      .map((date) => ({
        date,
        main: isMainRound(date, data.settings),
        jobs: jobs.filter((j) => j.round === date),
        done: data.events.filter((e) => e.round_date === date),
      }))
      .filter((r) => r.jobs.length > 0 || r.done.length > 0);
    const plants = data.plants.filter((p) => !p.archived_at);
    const rooms = [...new Set(plants.map((p) => p.room.trim() || "Other"))].sort((a, b) => a.localeCompare(b));
    return { missed, rounds, plants, rooms, attention: attention(data) };
  }, [data, today, jobs]);

  if (!data || !today || !view) return <Loading failed={loadFailed} />;

  const plantOf = (id: string) => data.plants.find((p) => p.id === id)!;
  const rowProps = { data, change: change as Change, today, me };
  const nextJob = (plant: Plant) =>
    jobs.filter((j) => j.plant_id === plant.id).sort((a, b) => a.round.localeCompare(b.round))[0];

  return (
    <div className="flex flex-col gap-6 pt-5">
      <ErrorBanner error={error} onClose={clearError} />

      {(view.missed.length > 0 || view.attention.length > 0) && (
        <section className={`${ui.card} border-danger/30`}>
          <h2 className="font-display text-xl text-danger">Needs attention</h2>
          {view.missed.length > 0 && (
            <ul className="divide-y divide-line">
              {byPlant(view.missed).map((group) => (
                <PlantJobs
                  key={group[0].plant_id}
                  plant={plantOf(group[0].plant_id)}
                  jobs={group}
                  photoUrl={urls[plantOf(group[0].plant_id).cover_photo ?? ""]}
                  showDay
                  {...rowProps}
                />
              ))}
            </ul>
          )}
          {view.attention.length > 0 && (
            <ul className="divide-y divide-line">
              {view.attention.map((a, i) => (
                <li key={i}>
                  <SafeLink href={a.href} className="flex items-center gap-3 py-3 active:opacity-70">
                    <PlantThumb url={urls[a.plant.cover_photo ?? ""]} size="h-10 w-10" rounded="rounded-lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold leading-tight">{a.plant.nickname}</span>
                      <span className="block text-sm text-muted">{a.reason}</span>
                    </span>
                    <span className="text-muted">›</span>
                  </SafeLink>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {view.rounds.map((round) => (
        <section key={round.date} className={ui.card}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-xl">
              {round.main ? "Plant round" : "Mid-week check"}, {dayText(round.date, today)}
            </h2>
            <span className="text-sm text-muted">{data.settings.round_time}</span>
          </div>
          {round.jobs.length > 0 ? (
            <ul className="divide-y divide-line">
              {byPlant(round.jobs).map((group) => (
                <PlantJobs
                  key={group[0].plant_id}
                  plant={plantOf(group[0].plant_id)}
                  jobs={group}
                  photoUrl={urls[plantOf(group[0].plant_id).cover_photo ?? ""]}
                  {...rowProps}
                />
              ))}
            </ul>
          ) : (
            <p className="py-3 text-accent">All done 🌿</p>
          )}
          {round.done.length > 0 && (
            <ul className="mt-1 flex flex-col gap-1 border-t border-line pt-3 text-sm text-muted">
              {round.done.map((e) => (
                <li key={e.id}>
                  ✓ {plantOf(e.plant_id)?.nickname ?? "A plant"}: {describeEvent(e).toLowerCase()}
                  {nameOf(e.done_by) && ` · ${nameOf(e.done_by)}`}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl">Our plants</h2>
          <SafeLink href="/ficus/new" className={ui.primary}>
            + Add a plant
          </SafeLink>
        </div>
        {view.plants.length === 0 && (
          <div className={`${ui.card} text-center`}>
            <p className="text-4xl">🪴</p>
            <p className="mt-2 font-semibold">No plants yet</p>
            <p className="text-sm text-muted">Add one with a photo: Claude will work out what it is and how to look after it.</p>
          </div>
        )}
        {view.rooms.map((room) => (
          <div key={room} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{room}</h3>
            <ul className="grid grid-cols-2 gap-3">
              {view.plants
                .filter((p) => (p.room.trim() || "Other") === room)
                .sort((a, b) => a.nickname.localeCompare(b.nickname))
                .map((plant) => {
                  const job = nextJob(plant);
                  return (
                    <li key={plant.id}>
                      <SafeLink href={`/ficus/${plant.id}`} className={`${ui.card} flex h-full flex-col gap-2 p-2 active:opacity-80`}>
                        <PlantThumb url={urls[plant.cover_photo ?? ""]} size="aspect-square w-full" />
                        <div className="px-1 pb-1">
                          <p className="font-semibold leading-tight">{plant.nickname}</p>
                          <p className="truncate text-xs text-muted">{plant.common_name ?? plant.species ?? "Unknown species"}</p>
                          {job && (
                            <p className={`mt-1 text-xs ${job.round < today ? "font-semibold text-danger" : "text-accent"}`}>
                              {JOB_LABELS[job.kind]} {job.round < today ? "missed" : dayText(job.round, today)}
                            </p>
                          )}
                        </div>
                      </SafeLink>
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
        {data.plants.some((p) => p.archived_at) && (
          <SafeLink href="/ficus/archive" className="text-center text-sm text-muted underline underline-offset-4">
            Archived plants
          </SafeLink>
        )}
      </section>
    </div>
  );
}
