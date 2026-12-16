"use client";

import { downscale } from "@/lib/photos";
import { subscribeWithCatchUp } from "@/lib/live/realtime";
import { supabaseBrowser } from "@/lib/supabase/client";
import { uid } from "@/lib/uid";
import { lastDates, type NewEvent } from "./actions";
import { PLANT_PHOTO_BUCKET } from "./photos";
import { loadFicusWith } from "./store";
import { DEFAULT_LOCATION, type DoctorMessage, type DoctorVisit, type FicusSettings, type Location, type Plant, type PlantEvent, type PlantPhoto } from "./types";

/** Long edge of uploaded photos: enough to see leaf spots and pests. */
const PHOTO_MAX_EDGE = 1600;

function check(error: { message: string } | null): void {
  if (error) throw error;
}

export async function loadLocation(): Promise<Location> {
  const { data, error } = await supabaseBrowser()
    .from("household_settings")
    .select("location_name, hemisphere, climate, time_zone")
    .eq("id", 1)
    .single();
  check(error);
  return (data as Location | null) ?? DEFAULT_LOCATION;
}

export async function saveLocation(location: Location): Promise<void> {
  check((await supabaseBrowser().from("household_settings").update(location).eq("id", 1)).error);
}

export const loadFicus = () => loadFicusWith(supabaseBrowser());

const TABLES = ["plants", "plant_events", "plant_photos", "plant_doctor_visits", "ficus_rounds", "ficus_settings", "agenda_items"];

/** Calls `onChange` whenever anything in Ficus changes, or a round task changes in Agenda. */
export function watchFicus(onChange: () => void): () => void {
  const supabase = supabaseBrowser();
  let channel = supabase.channel(`ficus:${uid()}`);
  for (const table of TABLES) {
    channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, () => onChange());
  }
  const subscribed = subscribeWithCatchUp(channel, onChange);
  return () => {
    void supabase.removeChannel(subscribed);
  };
}

// --- Photos -------------------------------------------------------------------------

/** Downscales and uploads a photo; returns its storage path. */
export async function uploadPlantPhoto(file: File): Promise<string> {
  const blob = await downscale(file, PHOTO_MAX_EDGE);
  const path = `${uid()}.jpg`;
  check((await supabaseBrowser().storage.from(PLANT_PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg" })).error);
  return path;
}

export async function discardPlantPhotos(paths: string[]): Promise<void> {
  if (paths.length > 0) await supabaseBrowser().storage.from(PLANT_PHOTO_BUCKET).remove(paths);
}

const urlCache = new Map<string, { url: string; until: number }>();

/** Temporary URLs for showing private photos (kept for a while, so lists don't flicker). */
export async function plantPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const missing = paths.filter((p) => !((urlCache.get(p)?.until ?? 0) > now));
  if (missing.length > 0) {
    const { data, error } = await supabaseBrowser().storage.from(PLANT_PHOTO_BUCKET).createSignedUrls(missing, 60 * 60);
    check(error);
    for (const d of data ?? []) {
      if (d.path && d.signedUrl) urlCache.set(d.path, { url: d.signedUrl, until: now + 50 * 60 * 1000 });
    }
  }
  return Object.fromEntries(paths.flatMap((p) => (urlCache.has(p) ? [[p, urlCache.get(p)!.url]] : [])));
}

/** Adds a photo to a plant's timeline; it becomes the plant's cover. */
export async function addPhoto(plantId: string, path: string, takenOn: string, visitId: string | null = null): Promise<void> {
  const db = supabaseBrowser();
  check((await db.from("plant_photos").insert({ plant_id: plantId, path, taken_on: takenOn, doctor_visit_id: visitId })).error);
  check((await db.from("plants").update({ cover_photo: path }).eq("id", plantId)).error);
}

export async function deletePhoto(photo: PlantPhoto, plant: Plant, others: PlantPhoto[]): Promise<void> {
  const db = supabaseBrowser();
  check((await db.from("plant_photos").delete().eq("id", photo.id)).error);
  if (plant.cover_photo === photo.path) {
    const next = others
      .filter((p) => p.plant_id === plant.id && p.id !== photo.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    check((await db.from("plants").update({ cover_photo: next?.path ?? null }).eq("id", plant.id)).error);
  }
  await discardPlantPhotos([photo.path]);
}

// --- Plants ----------------------------------------------------------------------------

export async function createPlant(plant: Partial<Plant> & { id: string }, events: NewEvent[]): Promise<void> {
  const db = supabaseBrowser();
  check((await db.from("plants").insert(plant)).error);
  if (events.length > 0) check((await db.from("plant_events").insert(events)).error);
}

export async function updatePlant(id: string, patch: Partial<Plant>): Promise<void> {
  check((await supabaseBrowser().from("plants").update(patch).eq("id", id)).error);
}

export async function deletePlant(plant: Plant, photos: PlantPhoto[]): Promise<void> {
  check((await supabaseBrowser().from("plants").delete().eq("id", plant.id)).error);
  await discardPlantPhotos(photos.filter((p) => p.plant_id === plant.id).map((p) => p.path));
}

/** Records a job: the plant's new dates and its history entries. */
export async function recordJob(plantId: string, patch: Partial<Plant>, events: NewEvent[]): Promise<void> {
  const db = supabaseBrowser();
  if (Object.keys(patch).length > 0) check((await db.from("plants").update(patch).eq("id", plantId)).error);
  if (events.length > 0) check((await db.from("plant_events").insert(events)).error);
}

/** Removes a history entry, putting the plant's dates back as the rest of its history has them. */
export async function undoEvent(event: PlantEvent, plant: Plant, events: PlantEvent[]): Promise<void> {
  const db = supabaseBrowser();
  check((await db.from("plant_events").delete().eq("id", event.id)).error);
  const rest = events.filter((e) => e.id !== event.id);
  check((await db.from("plants").update(lastDates(plant, rest)).eq("id", plant.id)).error);
}

export async function addEvents(events: NewEvent[]): Promise<void> {
  if (events.length > 0) check((await supabaseBrowser().from("plant_events").insert(events)).error);
}

// --- Doctor visits ------------------------------------------------------------------------

export async function updateVisit(id: string, patch: Partial<DoctorVisit>): Promise<void> {
  check((await supabaseBrowser().from("plant_doctor_visits").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id)).error);
}

// --- Settings -------------------------------------------------------------------------------

export async function saveFicusSettings(settings: FicusSettings): Promise<void> {
  check((await supabaseBrowser().from("ficus_settings").update({ ...settings, updated_at: new Date().toISOString() }).eq("id", 1)).error);
}


/** Starts a plant doctor visit with its first message. */
export async function createVisit(id: string, plantId: string, message: DoctorMessage): Promise<void> {
  check((await supabaseBrowser().from("plant_doctor_visits").insert({ id, plant_id: plantId, messages: [message] })).error);
}

/** Adds a message to a visit, on top of what the database has now. */
export async function appendVisitMessage(id: string, message: DoctorMessage): Promise<void> {
  const db = supabaseBrowser();
  const { data, error } = await db.from("plant_doctor_visits").select("messages").eq("id", id).single();
  check(error);
  const messages = [...((data?.messages ?? []) as DoctorMessage[]), message];
  check((await db.from("plant_doctor_visits").update({ messages, updated_at: new Date().toISOString() }).eq("id", id)).error);
}
