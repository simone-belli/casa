"use client";

import { loadMembers } from "@/lib/household";
import { supabaseBrowser } from "@/lib/supabase/client";
import { reconcileRounds } from "./store";

/** How long to wait for more changes before checking the round tasks. */
const CHECK_DELAY_MS = 1500;
let timer: number | undefined;
let running: Promise<void> | null = null;
let again = false;

async function run(): Promise<void> {
  const members = await loadMembers();
  const { changed } = await reconcileRounds(
    supabaseBrowser(),
    members.map((m) => m.user_id),
    `${window.location.origin}/ficus`,
  );
  // New or changed tasks go to Google Calendar.
  if (changed) void fetch("/api/agenda/sync", { method: "POST" }).catch(() => {});
}

/**
 * Brings Agenda's plant round tasks in step with Ficus, shortly after a
 * change (or straight away). One check at a time; a request during a check
 * runs another once it's done.
 */
export function checkFicusRounds(delay = CHECK_DELAY_MS): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (running) {
      again = true;
      return;
    }
    running = run()
      .catch((error) => console.warn("Ficus: couldn't update the round tasks", error))
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          checkFicusRounds(0);
        }
      });
  }, delay);
}
