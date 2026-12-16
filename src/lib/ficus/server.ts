import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { FicusAiError, type ImageInput } from "@/lib/ai/ficus";
import { PLANT_PHOTO_BUCKET } from "./photos";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Plant photos from storage, ready to send to Claude. */
export async function loadImages(db: SupabaseClient, paths: string[]): Promise<ImageInput[]> {
  return Promise.all(
    paths.map(async (path) => {
      const { data, error } = await db.storage.from(PLANT_PHOTO_BUCKET).download(path);
      if (error || !data) throw new FicusAiError("A photo couldn't be loaded. Please try again.");
      const mediaType = (IMAGE_TYPES as readonly string[]).includes(data.type) ? (data.type as ImageInput["mediaType"]) : "image/jpeg";
      return { mediaType, data: Buffer.from(await data.arrayBuffer()).toString("base64") };
    }),
  );
}
