"use client";

import { useEffect, useRef, useState } from "react";
import { ui } from "@/components/ui";
import { addDays } from "@/lib/agenda/time";
import type { CareResponse } from "@/app/api/ficus/care/route";
import type { IdentifyResponse } from "@/app/api/ficus/identify/route";
import type { Identification } from "@/lib/ai/ficus";
import { addPhoto, createPlant, discardPlantPhotos, uploadPlantPhoto } from "@/lib/ficus/db";
import { checkFicusRounds } from "@/lib/ficus/rounds-check";
import type { CareProfile } from "@/lib/ficus/types";
import { useFicus, useToday } from "@/lib/ficus/use-ficus";
import { useSafeRouter } from "@/lib/navigation";
import { uid } from "@/lib/uid";
import { Loading, PlantThumb } from "../parts";
import { CareProfileView, Choice, DEFAULT_SPOT, SpotFields, type Spot } from "../plant-form";

const LAST_WATERED = ["today", "days", "week", "unknown"] as const;
type LastWatered = (typeof LAST_WATERED)[number];
const LAST_WATERED_LABELS: Record<LastWatered, string> = {
  today: "Today",
  days: "A few days ago",
  week: "Over a week ago",
  unknown: "Don't know",
};
const LAST_WATERED_DAYS: Record<LastWatered, number | null> = { today: 0, days: 3, week: 8, unknown: null };

async function post<T>(url: string, body: unknown): Promise<T | { error: string }> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return (await response.json()) as T | { error: string };
  } catch {
    return { error: "Couldn't reach Casa. Check your connection." };
  }
}

/** Adding a plant: a photo Claude identifies, its spot, then its care profile. */
export function AddPlant() {
  const router = useSafeRouter();
  const { data, loadFailed } = useFicus();
  const today = useToday(data?.location.time_zone);
  const fileInput = useRef<HTMLInputElement>(null);

  const [photo, setPhoto] = useState<{ path: string; preview: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [identifying, setIdentifying] = useState(false);
  const [identification, setIdentification] = useState<Identification | null>(null);
  const [species, setSpecies] = useState("");
  const [commonName, setCommonName] = useState("");
  const [nickname, setNickname] = useState("");
  const [spot, setSpot] = useState<Spot>(DEFAULT_SPOT);
  const [lastWatered, setLastWatered] = useState<LastWatered>("days");
  const [profile, setProfile] = useState<CareProfile | null>(null);
  const [writing, setWriting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A photo uploaded for a plant that's then abandoned is removed.
  const pending = useRef<string | null>(null);
  useEffect(() => {
    pending.current = photo?.path ?? null;
  }, [photo]);
  useEffect(() => () => void (pending.current && discardPlantPhotos([pending.current])), []);

  // The details Claude's profile was written for; changing them asks again.
  const profileKey = JSON.stringify([species, commonName, spot]);
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const profileStale = profile !== null && profileFor !== profileKey;

  if (!data || !today) return <Loading failed={loadFailed} />;
  const rooms = [...new Set(data.plants.map((p) => p.room.trim()).filter(Boolean))].sort();

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploading(true);
    const old = photo;
    let path: string;
    try {
      path = await uploadPlantPhoto(file);
      pending.current = path;
      setPhoto({ path, preview: URL.createObjectURL(file) });
      if (old) void discardPlantPhotos([old.path]);
    } catch {
      setError("Couldn't upload the photo. Check your connection and try again.");
      setUploading(false);
      return;
    }
    setUploading(false);
    setIdentifying(true);
    const result = await post<IdentifyResponse>("/api/ficus/identify", { paths: [path] });
    setIdentifying(false);
    if ("error" in result) {
      setError(`${result.error} You can type the plant's name instead.`);
      return;
    }
    const found = result.identification;
    setIdentification(found);
    if (!found.is_plant) {
      setError("That doesn't look like a plant. Try another photo, or type the plant's name.");
      return;
    }
    const best = found.candidates[0];
    if (best) choose(best.species, best.common_name);
  }

  function choose(scientific: string, common: string) {
    setSpecies(scientific);
    setCommonName(common);
    setNickname((n) => (n && n !== commonName ? n : common));
  }

  async function writeProfile() {
    if (!species.trim()) {
      setError("Say which plant it is first: take a photo, or type its name.");
      return;
    }
    setError(null);
    setWriting(true);
    const key = profileKey;
    const result = await post<CareResponse>("/api/ficus/care", {
      species: species.trim(),
      common_name: commonName.trim() || null,
      ...spot,
      room: spot.room.trim(),
    });
    setWriting(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setProfile(result.profile);
    setProfileFor(key);
  }

  async function save(withProfile: boolean) {
    if (!nickname.trim() || !today) {
      setError("Give the plant a name.");
      return;
    }
    setSaving(true);
    setError(null);
    const id = uid();
    const wateredDaysAgo = LAST_WATERED_DAYS[lastWatered];
    const wateredOn = wateredDaysAgo === null ? null : addDays(today, -wateredDaysAgo);
    try {
      await createPlant(
        {
          id,
          nickname: nickname.trim(),
          species: species.trim() || null,
          common_name: commonName.trim() || null,
          ...spot,
          room: spot.room.trim(),
          care_profile: withProfile ? profile : null,
          last_watered_on: wateredOn,
          created_on: today,
        },
        wateredOn
          ? [{ plant_id: id, kind: "watered", round_date: null, done_on: wateredOn, detail: { estimated: lastWatered !== "today" } }]
          : [],
      );
      if (photo) await addPhoto(id, photo.path, today);
      pending.current = null;
      checkFicusRounds(0);
      router.replace(`/ficus/${id}`);
    } catch {
      setSaving(false);
      setError("Couldn't save the plant. Check your connection and try again.");
    }
  }

  return (
    <div className="flex flex-col gap-5 pt-5">
      <section className={`${ui.card} flex flex-col gap-4`}>
        <h2 className="font-display text-xl">1. A photo</h2>
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => fileInput.current?.click()} className="shrink-0" aria-label="Take or pick a photo">
            <PlantThumb url={photo?.preview} size="h-24 w-24" />
          </button>
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading} className={ui.primary}>
              📷 {photo ? "Another photo" : "Take or pick a photo"}
            </button>
            <p className="text-sm text-muted">
              {uploading ? "Uploading…" : identifying ? "Claude is looking at it…" : "The whole plant, in good light."}
            </p>
          </div>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void pickPhoto(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {identification?.is_plant && identification.candidates.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className={ui.label}>Claude thinks it&apos;s…</p>
            {identification.candidates.map((c) => (
              <button
                key={c.species}
                type="button"
                onClick={() => choose(c.species, c.common_name)}
                className={`rounded-xl border px-3 py-2 text-left ${species === c.species ? "border-brand bg-brand/5" : "border-line"}`}
              >
                <span className="block font-semibold">{c.common_name}</span>
                <span className="block text-sm text-muted">
                  <i>{c.species}</i> · {c.confidence}
                </span>
              </button>
            ))}
            {identification.remark && <p className="text-sm text-muted">💬 {identification.remark}</p>}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ui.label} htmlFor="common">
              Plant
            </label>
            <input id="common" className={ui.input} value={commonName} placeholder="e.g. Fiddle-leaf fig" onChange={(e) => setCommonName(e.target.value)} />
          </div>
          <div>
            <label className={ui.label} htmlFor="species">
              Species
            </label>
            <input id="species" className={ui.input} value={species} placeholder="e.g. Ficus lyrata" onChange={(e) => setSpecies(e.target.value)} />
          </div>
        </div>
      </section>

      <section className={`${ui.card} flex flex-col gap-4`}>
        <h2 className="font-display text-xl">2. Where it lives</h2>
        <div>
          <label className={ui.label} htmlFor="nickname">
            Its name
          </label>
          <input id="nickname" className={ui.input} value={nickname} placeholder="e.g. The big monstera" onChange={(e) => setNickname(e.target.value)} />
        </div>
        <SpotFields spot={spot} onChange={setSpot} rooms={rooms} hemisphere={data.location.hemisphere} />
        <div>
          <p className={ui.label}>Last watered</p>
          <Choice options={LAST_WATERED} labels={LAST_WATERED_LABELS} value={lastWatered} onChange={setLastWatered} />
        </div>
      </section>

      <section className={`${ui.card} flex flex-col gap-4`}>
        <h2 className="font-display text-xl">3. How to look after it</h2>
        {profile && !profileStale ? (
          <CareProfileView profile={profile} today={today} hemisphere={data.location.hemisphere} />
        ) : (
          <p className="text-sm text-muted">
            {profileStale
              ? "You changed the details: ask Claude again so the advice fits."
              : `Claude writes a care profile for this plant in its spot, for ${data.location.location_name}'s seasons.`}
          </p>
        )}
        {(!profile || profileStale) && (
          <button type="button" onClick={writeProfile} disabled={writing || !species.trim()} className={ui.primary}>
            {writing ? "Claude is writing it…" : "🌿 Get care advice"}
          </button>
        )}
      </section>

      {error && <p className={ui.error}>{error}</p>}

      <div className="flex flex-col gap-2">
        <button type="button" onClick={() => save(true)} disabled={saving || !profile || profileStale} className={ui.primary}>
          {saving ? "Saving…" : "Save plant"}
        </button>
        {(!profile || profileStale) && (
          <button type="button" onClick={() => save(false)} disabled={saving || !nickname.trim()} className="text-sm text-muted underline underline-offset-4">
            Save without care advice for now (checked weekly)
          </button>
        )}
      </div>
    </div>
  );
}
