"use client";

import { ui } from "@/components/ui";
import { daysText, seasonName } from "@/lib/ficus/format";
import { seasonOf, waterDays } from "@/lib/ficus/schedule";
import {
  POT_SIZES,
  SEASONS,
  WINDOW_DIRECTIONS,
  WINDOW_DISTANCES,
  type CareProfile,
  type Plant,
  type PotSize,
  type WindowDirection,
  type WindowDistance,
} from "@/lib/ficus/types";

export type Spot = {
  room: string;
  window_direction: WindowDirection;
  window_distance: WindowDistance;
  direct_sun: boolean;
  pot_size: PotSize;
  has_drainage: boolean;
};

export const DEFAULT_SPOT: Spot = {
  room: "",
  window_direction: "north",
  window_distance: "near",
  direct_sun: false,
  pot_size: "medium",
  has_drainage: true,
};

const DIRECTION_LABELS: Record<WindowDirection, string> = { north: "North", east: "East", south: "South", west: "West", none: "No window" };
const DISTANCE_LABELS: Record<WindowDistance, string> = { sill: "On the sill", near: "Within 1 m", far: "Further in" };
const POT_LABELS: Record<PotSize, string> = { small: "Small", medium: "Medium", large: "Large" };

/** A row of buttons to pick one of a few choices. */
export function Choice<T extends string>({
  options,
  labels,
  value,
  onChange,
}: {
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          aria-pressed={value === option}
          className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${
            value === option ? "border-brand bg-brand text-brand-ink" : "border-line bg-surface text-ink active:bg-line"
          }`}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} className="h-6 w-6 accent-[var(--brand)]" />
    </label>
  );
}

/** Where the plant sits and its pot. */
export function SpotFields({
  spot,
  onChange,
  rooms,
  hemisphere,
}: {
  spot: Spot;
  onChange: (spot: Spot) => void;
  rooms: string[];
  hemisphere: "north" | "south";
}) {
  const set = <K extends keyof Spot>(key: K, value: Spot[K]) => onChange({ ...spot, [key]: value });
  return (
    <div className="flex flex-col gap-4">
      <div>
        <label className={ui.label} htmlFor="room">
          Room
        </label>
        <input
          id="room"
          className={ui.input}
          value={spot.room}
          list="ficus-rooms"
          placeholder="e.g. Living room"
          onChange={(e) => set("room", e.target.value)}
        />
        <datalist id="ficus-rooms">
          {rooms.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </div>
      <div>
        <p className={ui.label}>Nearest window faces</p>
        <Choice options={WINDOW_DIRECTIONS} labels={DIRECTION_LABELS} value={spot.window_direction} onChange={(v) => set("window_direction", v)} />
        <p className="mt-1 text-xs text-muted">Where you live, {hemisphere === "south" ? "north" : "south"}-facing windows get the most sun.</p>
      </div>
      {spot.window_direction !== "none" && (
        <>
          <div>
            <p className={ui.label}>How far from the window</p>
            <Choice options={WINDOW_DISTANCES} labels={DISTANCE_LABELS} value={spot.window_distance} onChange={(v) => set("window_distance", v)} />
          </div>
          <Toggle label="Gets some direct sun" value={spot.direct_sun} onChange={(v) => set("direct_sun", v)} />
        </>
      )}
      <div>
        <p className={ui.label}>Pot size</p>
        <Choice options={POT_SIZES} labels={POT_LABELS} value={spot.pot_size} onChange={(v) => set("pot_size", v)} />
      </div>
      <Toggle label="The pot has a drainage hole" value={spot.has_drainage} onChange={(v) => set("has_drainage", v)} />
      {!spot.has_drainage && (
        <p className="rounded-xl bg-accent/10 px-3 py-2 text-sm text-ink">
          Without a hole, water collects at the bottom and the roots rot: a very common reason houseplants die. Consider moving it into a pot
          with a hole, or using this one as a cover pot.
        </p>
      )}
    </div>
  );
}

/** The care profile: watering by season first, then the rest. */
export function CareProfileView({
  profile,
  plant,
  today,
  hemisphere,
}: {
  profile: CareProfile;
  plant?: Pick<Plant, "care_profile" | "water_overrides">;
  today: string;
  hemisphere: "north" | "south";
}) {
  const current = seasonOf(today, hemisphere);
  const subject = plant ?? { care_profile: profile, water_overrides: {} };
  const rows: [string, string][] = [
    ["☀️ Light", `${profile.light.needs}${profile.light.advice ? ` ${profile.light.advice}` : ""}`],
    ["💦 Humidity", profile.humidity],
    ["🌡️ Temperature", profile.temperature],
    [
      "🧪 Feeding",
      profile.feed.months.length > 0 && profile.feed.every_weeks > 0
        ? `Every ${profile.feed.every_weeks} weeks in ${monthRange(profile.feed.months)}. ${profile.feed.what}`
        : profile.feed.what || "No feeding needed.",
    ],
    ["🪴 Repotting", `Every ${profile.repot.every_years} year${profile.repot.every_years === 1 ? "" : "s"}. ${profile.repot.signs}`],
    ["🔄 Turning", profile.rotate.every_weeks ? `A quarter turn every ${profile.rotate.every_weeks} weeks. ${profile.rotate.why}` : profile.rotate.why || "Doesn't need turning."],
  ];
  return (
    <div className="flex flex-col gap-4">
      <p>{profile.summary}</p>
      {!profile.light.spot_ok && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
          This spot doesn&apos;t suit it. {profile.light.advice}
        </p>
      )}
      <div>
        <p className="font-semibold">💧 Watering: {profile.water.how_to_tell}</p>
        <ul className="mt-2 grid grid-cols-2 gap-2 text-sm">
          {SEASONS.map((season) => {
            const override = subject.water_overrides?.[season];
            return (
              <li
                key={season}
                className={`rounded-xl border px-3 py-2 ${season === current ? "border-brand bg-brand/5 font-semibold" : "border-line"}`}
              >
                <span className="block text-xs uppercase tracking-wide text-muted">
                  {seasonName(season)}
                  {season === current && " · now"}
                </span>
                Check {daysText(waterDays(subject, season))}
                {override && <span className="block text-xs font-normal text-muted">{override.source === "ours" ? "set by you" : "adjusted from your checks"}</span>}
              </li>
            );
          })}
        </ul>
      </div>
      <dl className="flex flex-col gap-3 text-sm">
        {rows.map(([label, text]) => (
          <div key={label}>
            <dt className="font-semibold">{label}</dt>
            <dd className="text-ink/90">{text}</dd>
          </div>
        ))}
      </dl>
      {profile.notes.length > 0 && (
        <ul className="list-disc pl-5 text-sm">
          {profile.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** [9, 10, 11, 12, 1, 2, 3] → "September to March". */
export function monthRange(months: number[]): string {
  const set = new Set(months);
  if (set.size === 12) return "every month";
  // Start at a month whose previous month isn't included.
  const start = months.find((m) => !set.has(m === 1 ? 12 : m - 1)) ?? months[0];
  let end = start;
  while (set.has(end === 12 ? 1 : end + 1) && (end === 12 ? 1 : end + 1) !== start) end = end === 12 ? 1 : end + 1;
  const consecutive = (((end - start + 12) % 12) + 1) === set.size;
  if (!consecutive) return [...months].sort((a, b) => a - b).map((m) => MONTH_NAMES[m - 1]).join(", ");
  return start === end ? MONTH_NAMES[start - 1] : `${MONTH_NAMES[start - 1]} to ${MONTH_NAMES[end - 1]}`;
}
