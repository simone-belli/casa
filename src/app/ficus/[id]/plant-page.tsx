"use client";

import { useParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { SafeLink } from "@/components/safe-link";
import { ui } from "@/components/ui";
import type { CareResponse } from "@/app/api/ficus/care/route";
import { UNDOABLE } from "@/lib/ficus/actions";
import { addEvents, addPhoto, deletePhoto, deletePlant, undoEvent, updatePlant, uploadPlantPhoto } from "@/lib/ficus/db";
import { describeEvent, dayText, shortDate, spotText } from "@/lib/ficus/format";
import { checkFicusRounds } from "@/lib/ficus/rounds-check";
import { waterDays } from "@/lib/ficus/schedule";
import { SEASONS, type Ficus, type Plant, type PlantEvent, type Season, type WaterOverrides } from "@/lib/ficus/types";
import { useFicus, useJobs, useToday } from "@/lib/ficus/use-ficus";
import { useHousehold } from "@/lib/household";
import { useSafeRouter } from "@/lib/navigation";
import { FicusHeader } from "../header";
import { ErrorBanner, Loading, PlantJobs, PlantThumb, Sheet, usePhotoUrls, type Change } from "../parts";
import { CareProfileView, SpotFields, type Spot } from "../plant-form";
import { seasonName } from "@/lib/ficus/format";

async function askForProfile(plant: Plant, spot: Spot): Promise<CareResponse> {
  try {
    const response = await fetch("/api/ficus/care", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ species: plant.species ?? plant.common_name ?? plant.nickname, common_name: plant.common_name, ...spot }),
    });
    return (await response.json()) as CareResponse;
  } catch {
    return { error: "Couldn't reach Casa. Check your connection." };
  }
}

const spotOf = (p: Plant): Spot => ({
  room: p.room,
  window_direction: p.window_direction,
  window_distance: p.window_distance,
  direct_sun: p.direct_sun,
  pot_size: p.pot_size,
  has_drainage: p.has_drainage,
});

export function PlantPage() {
  const { id } = useParams<{ id: string }>();
  const { data, loadFailed, error, clearError, change } = useFicus();
  const today = useToday(data?.location.time_zone);
  const jobs = useJobs(data, today);
  const { me, nameOf } = useHousehold();
  const plant = data?.plants.find((p) => p.id === id) ?? null;
  const photos = useMemo(
    () => (data?.photos ?? []).filter((p) => p.plant_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [data, id],
  );
  const urls = usePhotoUrls([plant?.cover_photo, ...photos.map((p) => p.path)]);
  const [sheet, setSheet] = useState<"edit" | "photos" | "water" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const router = useSafeRouter();

  if (!data || !today) {
    return (
      <>
        <FicusHeader title="Plant" back={{ href: "/ficus", label: "Back to plants" }} />
        <main className={ui.page}>
          <Loading failed={loadFailed} />
        </main>
      </>
    );
  }
  if (!plant) {
    return (
      <>
        <FicusHeader title="Plant" back={{ href: "/ficus", label: "Back to plants" }} />
        <main className={`${ui.page} py-10 text-center text-muted`}>This plant has been deleted.</main>
      </>
    );
  }

  const plantJobs = jobs.filter((j) => j.plant_id === plant.id).sort((a, b) => a.round.localeCompare(b.round));
  const history = data.events.filter((e) => e.plant_id === plant.id).sort((a, b) => b.done_at.localeCompare(a.done_at));
  const visits = data.visits.filter((v) => v.plant_id === plant.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const openVisit = visits.find((v) => v.status === "open");
  const latestUndoable = new Map<string, string>();
  for (const e of history) if (UNDOABLE.includes(e.kind) && !latestUndoable.has(e.kind)) latestUndoable.set(e.kind, e.id);

  async function addNewPhoto(file: File | undefined) {
    if (!file || !plant || !today) return;
    setBusy("photo");
    try {
      const path = await uploadPlantPhoto(file);
      await change(null, () => addPhoto(plant.id, path, today));
    } catch {
      setProblem("Couldn't upload the photo. Check your connection and try again.");
    }
    setBusy(null);
  }

  async function refreshProfile(spot: Spot) {
    if (!plant) return false;
    setBusy("profile");
    const result = await askForProfile(plant, spot);
    setBusy(null);
    if ("error" in result) {
      setProblem(`The plant was saved, but the care advice couldn't be updated: ${result.error}`);
      return false;
    }
    await change(
      (d) => ({ ...d, plants: d.plants.map((p) => (p.id === plant.id ? { ...p, care_profile: result.profile } : p)) }),
      () => updatePlant(plant.id, { care_profile: result.profile }),
    );
    return true;
  }

  async function undo(event: PlantEvent) {
    if (!plant || !window.confirm(`Remove "${describeEvent(event)}" from ${shortDate(event.done_on)}?`)) return;
    await change(
      (d) => ({ ...d, events: d.events.filter((e) => e.id !== event.id) }),
      () => undoEvent(event, plant, data!.events),
    );
  }

  async function setArchived(archived: boolean) {
    if (!plant) return;
    if (archived && !window.confirm(`Archive ${plant.nickname}? It leaves the lists and rounds; its history is kept.`)) return;
    const archived_at = archived ? new Date().toISOString() : null;
    await change(
      (d) => ({ ...d, plants: d.plants.map((p) => (p.id === plant.id ? { ...p, archived_at } : p)) }),
      () => updatePlant(plant.id, { archived_at }),
    );
  }

  async function remove() {
    if (!plant || !window.confirm(`Delete ${plant.nickname} and all its photos and history? This can't be undone.`)) return;
    const ok = await change(
      (d) => ({ ...d, plants: d.plants.filter((p) => p.id !== plant.id) }),
      () => deletePlant(plant, data!.photos),
    );
    if (ok) router.replace("/ficus");
  }

  return (
    <>
      <FicusHeader title={plant.nickname} back={{ href: "/ficus", label: "Back to plants" }} />
      <main className={`${ui.page} flex flex-col gap-5 pt-5`}>
        <ErrorBanner error={error ?? problem} onClose={() => (clearError(), setProblem(null))} />
        {plant.archived_at && (
          <div className={`${ui.card} flex items-center justify-between gap-3 bg-line/40`}>
            <span className="text-sm">Archived: not on the rounds any more.</span>
            <button type="button" onClick={() => setArchived(false)} className={ui.secondary}>
              Bring back
            </button>
          </div>
        )}

        <section className="flex flex-col gap-3">
          <button type="button" onClick={() => setSheet("photos")} className="relative" aria-label="Photo timeline">
            <PlantThumb url={urls[plant.cover_photo ?? ""]} size="aspect-[4/3] w-full" rounded="rounded-3xl" />
            {photos.length > 1 && (
              <span className="absolute right-3 bottom-3 rounded-full bg-black/55 px-3 py-1 text-sm text-white">{photos.length} photos</span>
            )}
          </button>
          <div>
            <h2 className="font-display text-3xl leading-tight">{plant.nickname}</h2>
            <p className="text-muted">
              {plant.common_name}
              {plant.species && plant.species !== plant.common_name && (
                <>
                  {plant.common_name && " · "}
                  <i>{plant.species}</i>
                </>
              )}
            </p>
            <p className="text-sm text-muted">
              {spotText(plant)} · {plant.pot_size} pot{plant.has_drainage ? "" : ", no drainage hole"}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy === "photo"} className={`${ui.secondary} px-2 text-sm`}>
              {busy === "photo" ? "Uploading…" : "📷 Photo"}
            </button>
            <SafeLink
              href={`/ficus/${plant.id}/doctor${openVisit ? `?visit=${openVisit.id}` : ""}`}
              className={`${ui.primary} px-2 text-sm`}
            >
              🩺 Doctor
            </SafeLink>
            <button type="button" onClick={() => setSheet("edit")} className={`${ui.secondary} px-2 text-sm`}>
              ✏️ Edit / move
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              void addNewPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </section>

        {visits.length > 0 && (
          <section className={ui.card}>
            <h2 className="font-display text-xl">Plant doctor</h2>
            <ul className="divide-y divide-line">
              {visits.map((v) => (
                <li key={v.id}>
                  <SafeLink href={`/ficus/${plant.id}/doctor?visit=${v.id}`} className="flex items-center gap-3 py-3 active:opacity-70">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{v.diagnosis?.causes[0]?.cause ?? v.messages[0]?.text ?? "Visit"}</span>
                      <span className="block text-sm text-muted">
                        {shortDate(v.created_at.slice(0, 10))} ·{" "}
                        {v.status === "resolved" ? "resolved" : v.follow_up_on ? `follow-up ${dayText(v.follow_up_on, today)}` : "open"}
                      </span>
                    </span>
                    <span className="text-muted">›</span>
                  </SafeLink>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!plant.archived_at && (
          <section className={ui.card}>
            <h2 className="font-display text-xl">Coming up</h2>
            <ul className="divide-y divide-line">
              <PlantJobs
                plant={plant}
                jobs={plantJobs}
                photoUrl={urls[plant.cover_photo ?? ""]}
                data={data}
                change={change as Change}
                today={today}
                me={me}
                showDay
                hidePlant
              />
            </ul>
          </section>
        )}

        <section className={`${ui.card} flex flex-col gap-3`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl">Care</h2>
            <button type="button" onClick={() => setSheet("water")} className="text-sm font-semibold text-accent underline underline-offset-4">
              Change watering
            </button>
          </div>
          {plant.care_profile ? (
            <CareProfileView profile={plant.care_profile} plant={plant} today={today} hemisphere={data.location.hemisphere} />
          ) : (
            <p className="text-sm text-muted">No care advice yet: it&apos;s checked every week until there is.</p>
          )}
          <button type="button" onClick={() => refreshProfile(spotOf(plant))} disabled={busy === "profile"} className={ui.secondary}>
            {busy === "profile" ? "Claude is writing it…" : plant.care_profile ? "Ask Claude again" : "🌿 Get care advice"}
          </button>
        </section>

        <section className={ui.card}>
          <h2 className="font-display text-xl">History</h2>
          {history.length === 0 ? (
            <p className="py-2 text-sm text-muted">Nothing yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {history.map((e) => (
                <li key={e.id} className="flex items-start gap-3 py-2.5 text-sm">
                  <span className="w-20 shrink-0 text-muted">{shortDate(e.done_on).replace(/^\w+ /, "")}</span>
                  <span className="min-w-0 flex-1">
                    {describeEvent(e)}
                    {nameOf(e.done_by) && <span className="text-muted"> · {nameOf(e.done_by)}</span>}
                  </span>
                  {latestUndoable.get(e.kind) === e.id && (
                    <button type="button" onClick={() => undo(e)} className="text-muted underline underline-offset-2">
                      Undo
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-wrap justify-center gap-3 pb-4">
          {!plant.archived_at && (
            <button type="button" onClick={() => setArchived(true)} className={ui.secondary}>
              Archive (died or given away)
            </button>
          )}
          <button type="button" onClick={remove} className={ui.danger}>
            Delete
          </button>
        </div>
      </main>

      {sheet === "photos" && (
        <PhotoTimeline plant={plant} data={data} urls={urls} change={change as Change} onClose={() => setSheet(null)} />
      )}
      {sheet === "edit" && (
        <EditSheet
          plant={plant}
          data={data}
          today={today}
          change={change as Change}
          onMoved={(spot) => refreshProfile(spot)}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "water" && <WaterSheet plant={plant} change={change as Change} today={today} onClose={() => setSheet(null)} />}
    </>
  );
}

function PhotoTimeline({
  plant,
  data,
  urls,
  change,
  onClose,
}: {
  plant: Plant;
  data: Ficus;
  urls: Record<string, string>;
  change: Change;
  onClose: () => void;
}) {
  const photos = data.photos.filter((p) => p.plant_id === plant.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <Sheet title="Photos" onClose={onClose}>
      {photos.length === 0 && <p className="text-muted">No photos yet.</p>}
      <ul className="flex flex-col gap-4">
        {photos.map((photo) => (
          <li key={photo.id} className="flex flex-col gap-1">
            <PlantThumb url={urls[photo.path]} size="aspect-[4/3] w-full" rounded="rounded-2xl" />
            <div className="flex items-center justify-between text-sm text-muted">
              <span>
                {shortDate(photo.taken_on)}
                {photo.doctor_visit_id && " · plant doctor"}
              </span>
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() =>
                  window.confirm("Delete this photo?") &&
                  change(
                    (d) => ({ ...d, photos: d.photos.filter((p) => p.id !== photo.id) }),
                    () => deletePhoto(photo, plant, data.photos),
                  )
                }
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function EditSheet({
  plant,
  data,
  today,
  change,
  onMoved,
  onClose,
}: {
  plant: Plant;
  data: Ficus;
  today: string;
  change: Change;
  onMoved: (spot: Spot) => void;
  onClose: () => void;
}) {
  const [nickname, setNickname] = useState(plant.nickname);
  const [commonName, setCommonName] = useState(plant.common_name ?? "");
  const [species, setSpecies] = useState(plant.species ?? "");
  const [spot, setSpot] = useState<Spot>(spotOf(plant));
  const [saving, setSaving] = useState(false);
  const rooms = [...new Set(data.plants.map((p) => p.room.trim()).filter(Boolean))].sort();

  async function save() {
    if (!nickname.trim()) return;
    setSaving(true);
    const before = spotOf(plant);
    const moved = JSON.stringify({ ...before, room: before.room.trim() }) !== JSON.stringify({ ...spot, room: spot.room.trim() });
    const speciesChanged = species.trim() !== (plant.species ?? "") || commonName.trim() !== (plant.common_name ?? "");
    const patch: Partial<Plant> = {
      nickname: nickname.trim(),
      common_name: commonName.trim() || null,
      species: species.trim() || null,
      ...spot,
      room: spot.room.trim(),
    };
    const ok = await change(
      (d) => ({ ...d, plants: d.plants.map((p) => (p.id === plant.id ? { ...p, ...patch } : p)) }),
      async () => {
        await updatePlant(plant.id, patch);
        if (moved) {
          await addEvents([{ plant_id: plant.id, kind: "moved", round_date: null, done_on: today, detail: { to: spotText({ ...spot, room: spot.room.trim() }) } }]);
        }
      },
    );
    setSaving(false);
    if (!ok) return;
    onClose();
    // A new spot or species needs new care advice.
    if (moved || speciesChanged) onMoved(spot);
  }

  return (
    <Sheet title="Edit or move" onClose={onClose}>
      <div>
        <label className={ui.label} htmlFor="edit-nickname">
          Its name
        </label>
        <input id="edit-nickname" className={ui.input} value={nickname} onChange={(e) => setNickname(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={ui.label} htmlFor="edit-common">
            Plant
          </label>
          <input id="edit-common" className={ui.input} value={commonName} onChange={(e) => setCommonName(e.target.value)} />
        </div>
        <div>
          <label className={ui.label} htmlFor="edit-species">
            Species
          </label>
          <input id="edit-species" className={ui.input} value={species} onChange={(e) => setSpecies(e.target.value)} />
        </div>
      </div>
      <SpotFields spot={spot} onChange={setSpot} rooms={rooms} hemisphere={data.location.hemisphere} />
      <p className="text-sm text-muted">Moving it to a new spot, or changing the species, asks Claude to update its care advice.</p>
      <button type="button" onClick={save} disabled={saving || !nickname.trim()} className={ui.primary}>
        {saving ? "Saving…" : "Save"}
      </button>
    </Sheet>
  );
}

/** Our own watering intervals, per season; empty means Claude's. */
function WaterSheet({ plant, change, today, onClose }: { plant: Plant; change: Change; today: string; onClose: () => void }) {
  const [values, setValues] = useState<Record<Season, string>>(
    Object.fromEntries(SEASONS.map((s) => [s, String(waterDays(plant, s))])) as Record<Season, string>,
  );
  const [saving, setSaving] = useState(false);
  const claude = (s: Season) => waterDays({ care_profile: plant.care_profile, water_overrides: {} }, s);

  async function save() {
    setSaving(true);
    const overrides: WaterOverrides = { ...plant.water_overrides };
    const events: Parameters<typeof addEvents>[0] = [];
    for (const season of SEASONS) {
      const days = Math.round(Number(values[season]));
      const current = waterDays(plant, season);
      if (!Number.isFinite(days) || days < 1 || days === current) continue;
      if (days === claude(season)) delete overrides[season];
      else overrides[season] = { days, source: "ours" };
      events.push({
        plant_id: plant.id,
        kind: "interval_changed",
        round_date: null,
        done_on: today,
        detail: { season, from: current, to: days, source: "ours", reason: "changed by hand" },
      });
    }
    const ok = await change(
      (d) => ({ ...d, plants: d.plants.map((p) => (p.id === plant.id ? { ...p, water_overrides: overrides } : p)) }),
      async () => {
        await updatePlant(plant.id, { water_overrides: overrides });
        await addEvents(events);
      },
    );
    setSaving(false);
    if (ok) {
      checkFicusRounds(0);
      onClose();
    }
  }

  return (
    <Sheet title="Watering" onClose={onClose}>
      <p className="text-sm text-muted">Days between soil checks. 4 or fewer puts it on the mid-week check too.</p>
      <div className="grid grid-cols-2 gap-3">
        {SEASONS.map((season) => (
          <div key={season}>
            <label className={ui.label} htmlFor={`days-${season}`}>
              {seasonName(season)}
            </label>
            <input
              id={`days-${season}`}
              type="number"
              inputMode="numeric"
              min={1}
              className={ui.input}
              value={values[season]}
              onChange={(e) => setValues({ ...values, [season]: e.target.value })}
            />
            <p className="mt-1 text-xs text-muted">Claude: {claude(season)}</p>
          </div>
        ))}
      </div>
      <button type="button" onClick={save} disabled={saving} className={ui.primary}>
        {saving ? "Saving…" : "Save"}
      </button>
    </Sheet>
  );
}
