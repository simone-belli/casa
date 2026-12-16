"use client";

import { useEffect } from "react";
import { checkFicusRounds } from "@/lib/ficus/rounds-check";

/**
 * Keeps Ficus's round tasks in Agenda up to date whenever Casa, Agenda or
 * Ficus is open: the next round's task appears, and a round ticked off in
 * Agenda is recorded in Ficus.
 */
export function FicusRounds() {
  useEffect(() => {
    checkFicusRounds(0);
    const onVisible = () => document.visibilityState === "visible" && checkFicusRounds(0);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  return null;
}
