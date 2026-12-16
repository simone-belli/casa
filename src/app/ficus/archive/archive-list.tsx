"use client";

import { SafeLink } from "@/components/safe-link";
import { ui } from "@/components/ui";
import { useFicus } from "@/lib/ficus/use-ficus";
import { Loading, PlantThumb, usePhotoUrls } from "../parts";

/** Plants that died or were given away: their history is kept. */
export function ArchiveList() {
  const { data, loadFailed } = useFicus();
  const archived = (data?.plants ?? []).filter((p) => p.archived_at).sort((a, b) => b.archived_at!.localeCompare(a.archived_at!));
  const urls = usePhotoUrls(archived.map((p) => p.cover_photo));
  if (!data) return <Loading failed={loadFailed} />;
  if (archived.length === 0) return <p className="py-10 text-center text-muted">No archived plants.</p>;
  return (
    <ul className={`${ui.card} divide-y divide-line py-0`}>
      {archived.map((plant) => (
        <li key={plant.id}>
          <SafeLink href={`/ficus/${plant.id}`} className="flex items-center gap-3 py-3 active:opacity-70">
            <PlantThumb url={urls[plant.cover_photo ?? ""]} size="h-12 w-12" rounded="rounded-lg" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{plant.nickname}</span>
              <span className="block text-sm text-muted">{plant.common_name ?? plant.species ?? "Unknown species"}</span>
            </span>
          </SafeLink>
        </li>
      ))}
    </ul>
  );
}
