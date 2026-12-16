"use client";

import { useEffect, useMemo, useState } from "react";
import { todayIn } from "@/lib/agenda/time";
import { useLiveData } from "@/lib/live/use-live-data";
import { loadFicus, watchFicus } from "./db";
import { checkFicusRounds } from "./rounds-check";
import { allJobs, type Job } from "./schedule";
import type { Ficus } from "./types";

/**
 * All of Ficus, kept live on both phones. Each saved change also updates
 * the round tasks in Agenda.
 */
export function useFicus() {
  return useLiveData<Ficus>({ name: "ficus", load: loadFicus, watch: watchFicus, onSaved: () => checkFicusRounds() });
}

/** Today in the household's time zone; moves on at midnight. */
export function useToday(timeZone: string | undefined): string | null {
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    if (!timeZone) return;
    const tick = () => setToday(todayIn(timeZone));
    tick();
    const interval = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [timeZone]);
  return today;
}

/** Every plant's jobs, worked out for today. */
export function useJobs(data: Ficus | null, today: string | null): Job[] {
  return useMemo(
    () => (data && today ? allJobs(data.plants, data.visits, today, data.settings, data.location.hemisphere) : []),
    [data, today],
  );
}
