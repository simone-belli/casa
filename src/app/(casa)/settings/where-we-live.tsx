"use client";

import { useEffect, useState } from "react";
import { ui } from "@/components/ui";
import type { LocationResponse } from "@/app/api/casa/location/route";
import type { CareResponse } from "@/app/api/ficus/care/route";
import { loadLocation, saveLocation, updatePlant } from "@/lib/ficus/db";
import { loadFicusWith } from "@/lib/ficus/store";
import type { Location } from "@/lib/ficus/types";
import { supabaseBrowser } from "@/lib/supabase/client";

async function post<T>(url: string, body: unknown): Promise<T | { error: string }> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return (await response.json()) as T | { error: string };
  } catch {
    return { error: "Couldn't reach Casa. Check your connection." };
  }
}

/**
 * Casa's "Where we live": a city, from which Claude works out the
 * hemisphere, climate and time zone. Ficus's seasons and care advice follow it.
 */
export function WhereWeLive() {
  const [location, setLocation] = useState<Location | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [found, setFound] = useState<Location | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshed, setRefreshed] = useState<string | null>(null);

  useEffect(() => {
    loadLocation().then(setLocation, () => setFailed(true));
  }, []);

  async function lookUp() {
    setBusy("Looking it up…");
    setProblem(null);
    const result = await post<LocationResponse>("/api/casa/location", { text });
    setBusy(null);
    if ("error" in result) setProblem(result.error);
    else setFound(result.location);
  }

  async function save() {
    if (!found) return;
    setBusy("Saving…");
    try {
      await saveLocation(found);
      setLocation(found);
      setEditing(false);
      setFound(null);
      setText("");
      setBusy(null);
      await refreshPlants(found);
    } catch {
      setBusy(null);
      setProblem("Couldn't save. Check your connection.");
    }
  }

  /** Every plant's care advice, written again for the new climate. Our own intervals are kept. */
  async function refreshPlants(where: Location) {
    let data;
    try {
      data = await loadFicusWith(supabaseBrowser());
    } catch {
      return; // Ficus isn't set up yet.
    }
    const plants = data.plants.filter((p) => !p.archived_at && p.care_profile);
    if (plants.length === 0) return;
    let done = 0;
    for (const plant of plants) {
      setBusy(`Updating the plants' care advice for ${where.location_name} (${done + 1} of ${plants.length})…`);
      const result = await post<CareResponse>("/api/ficus/care", {
        species: plant.species ?? plant.common_name ?? plant.nickname,
        common_name: plant.common_name,
        room: plant.room,
        window_direction: plant.window_direction,
        window_distance: plant.window_distance,
        direct_sun: plant.direct_sun,
        pot_size: plant.pot_size,
        has_drainage: plant.has_drainage,
      });
      if (!("error" in result)) {
        await updatePlant(plant.id, { care_profile: result.profile }).catch(() => {});
        done++;
      }
    }
    setBusy(null);
    const kept = plants.filter((p) => Object.values(p.water_overrides ?? {}).some((o) => o?.source === "ours"));
    setRefreshed(
      `Updated the care advice for ${done} of ${plants.length} plants.` +
        (kept.length > 0 ? ` Watering you set by hand was kept for ${kept.map((p) => p.nickname).join(", ")}: check it still suits.` : ""),
    );
  }

  return (
    <section className={`${ui.card} flex flex-col gap-3`}>
      <div>
        <h2 className="font-display text-xl">Where we live</h2>
        <p className="text-sm text-muted">Ficus follows its seasons and climate. Shared by both of you.</p>
      </div>
      {location ? (
        <div>
          <p className="font-semibold">{location.location_name}</p>
          <p className="text-sm text-muted">
            {location.climate} · {location.hemisphere}ern hemisphere · {location.time_zone}
          </p>
        </div>
      ) : (
        <p className="text-muted">{failed ? "Couldn't load it. The Ficus database migration may not have been run yet." : "Loading…"}</p>
      )}
      {editing ? (
        <div className="flex flex-col gap-3">
          <input
            className={ui.input}
            value={text}
            placeholder="e.g. Melbourne, or Milan, Italy"
            onChange={(e) => {
              setText(e.target.value);
              setFound(null);
            }}
          />
          {found && (
            <p className="rounded-xl border border-line px-3 py-2 text-sm">
              <span className="font-semibold">{found.location_name}</span>
              <br />
              {found.climate} · {found.hemisphere}ern hemisphere · {found.time_zone}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => (setEditing(false), setFound(null))} className={`${ui.secondary} flex-1`}>
              Cancel
            </button>
            {found ? (
              <button type="button" onClick={save} disabled={Boolean(busy)} className={`${ui.primary} flex-1`}>
                Save
              </button>
            ) : (
              <button type="button" onClick={lookUp} disabled={Boolean(busy) || text.trim().length < 2} className={`${ui.primary} flex-1`}>
                Look it up
              </button>
            )}
          </div>
        </div>
      ) : (
        location && (
          <button type="button" onClick={() => (setEditing(true), setRefreshed(null))} disabled={Boolean(busy)} className={ui.secondary}>
            We&apos;ve moved
          </button>
        )
      )}
      {busy && <p className="text-sm text-muted">{busy}</p>}
      {refreshed && <p className="text-sm text-accent">{refreshed}</p>}
      {problem && <p className={ui.error}>{problem}</p>}
    </section>
  );
}
