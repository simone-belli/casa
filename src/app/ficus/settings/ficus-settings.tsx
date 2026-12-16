"use client";

import { SafeLink } from "@/components/safe-link";
import { ui } from "@/components/ui";
import { saveFicusSettings } from "@/lib/ficus/db";
import { WEEKDAYS } from "@/lib/ficus/format";
import type { FicusSettings } from "@/lib/ficus/types";
import { useFicus } from "@/lib/ficus/use-ficus";
import { ErrorBanner, Loading } from "../parts";

/** When the plant rounds happen (shared by both of you). */
export function FicusSettingsForm() {
  const { data, loadFailed, error, clearError, change } = useFicus();
  if (!data) return <Loading failed={loadFailed} />;
  const settings = data.settings;

  const save = (next: FicusSettings) =>
    change(
      (d) => ({ ...d, settings: next }),
      () => saveFicusSettings(next),
    );

  return (
    <div className="flex flex-col gap-6">
      <ErrorBanner error={error} onClose={clearError} />
      <section className={`${ui.card} flex flex-col gap-4`}>
        <div>
          <h2 className="font-display text-xl">Plant rounds</h2>
          <p className="text-sm text-muted">
            One Agenda task for both of you, listing what needs doing. When one of you ticks it, it&apos;s done for both.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ui.label} htmlFor="round-day">
              Main round
            </label>
            <select
              id="round-day"
              className={ui.input}
              value={settings.round_weekday}
              onChange={(e) => {
                const day = Number(e.target.value);
                // The mid-week check stays on another day, about halfway between.
                const midweek = settings.midweek_weekday === day ? (day + 4) % 7 : settings.midweek_weekday;
                void save({ ...settings, round_weekday: day, midweek_weekday: midweek });
              }}
            >
              {WEEKDAYS.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={ui.label} htmlFor="round-time">
              At
            </label>
            <input
              id="round-time"
              type="time"
              className={ui.input}
              value={settings.round_time}
              onChange={(e) => e.target.value && void save({ ...settings, round_time: e.target.value })}
            />
          </div>
        </div>
        <div>
          <label className={ui.label} htmlFor="midweek-day">
            Mid-week check (only for plants that need water more than once a week)
          </label>
          <select
            id="midweek-day"
            className={ui.input}
            value={settings.midweek_weekday}
            onChange={(e) => void save({ ...settings, midweek_weekday: Number(e.target.value) })}
          >
            {WEEKDAYS.map((name, i) =>
              i === settings.round_weekday ? null : (
                <option key={name} value={i}>
                  {name}
                </option>
              ),
            )}
          </select>
        </div>
        <label className="flex items-center justify-between gap-3">
          <span>Reminder when a round is due (from your calendar app)</span>
          <input
            type="checkbox"
            checked={settings.reminders}
            onChange={(e) => void save({ ...settings, reminders: e.target.checked })}
            className="h-6 w-6 accent-[var(--brand)]"
          />
        </label>
      </section>

      <section className={`${ui.card} flex flex-col gap-2`}>
        <h2 className="font-display text-xl">Where we live</h2>
        <p>
          {data.location.location_name} · {data.location.climate}
        </p>
        <p className="text-sm text-muted">
          The seasons and the care advice follow this. Change it in{" "}
          <SafeLink href="/settings" className="underline underline-offset-4">
            Casa settings
          </SafeLink>
          .
        </p>
      </section>
    </div>
  );
}
