"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { SafeLink } from "@/components/safe-link";
import { ui } from "@/components/ui";
import type { DoctorResponse } from "@/app/api/ficus/doctor/route";
import { addEvents, addPhoto, appendVisitMessage, createVisit, discardPlantPhotos, updatePlant, updateVisit, uploadPlantPhoto } from "@/lib/ficus/db";
import { dayText, seasonName, shortDate } from "@/lib/ficus/format";
import { checkFicusRounds } from "@/lib/ficus/rounds-check";
import { waterDays } from "@/lib/ficus/schedule";
import { SEASONS, type Diagnosis, type DoctorMessage, type DoctorVisit, type Plant, type WaterOverrides } from "@/lib/ficus/types";
import { useFicus, useToday } from "@/lib/ficus/use-ficus";
import { useSafeRouter } from "@/lib/navigation";
import { uid } from "@/lib/uid";
import { FicusHeader } from "../../header";
import { ErrorBanner, Loading, PlantThumb, usePhotoUrls, type Change } from "../../parts";

const MAX_PHOTOS = 4;

async function askDoctor(visitId: string, followUpRound: string | null): Promise<DoctorResponse> {
  try {
    const response = await fetch("/api/ficus/doctor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visit_id: visitId, follow_up_round: followUpRound }),
    });
    return (await response.json()) as DoctorResponse;
  } catch {
    return { error: "Couldn't reach Casa. Check your connection." };
  }
}

const LIKELIHOOD_STYLE: Record<Diagnosis["causes"][number]["likelihood"], string> = {
  likely: "bg-danger/10 text-danger",
  possible: "bg-accent/15 text-ink",
  "less likely": "bg-line text-muted",
};

const PROGRESS: Record<Diagnosis["progress"], string | null> = {
  better: "📈 It's getting better",
  same: "➖ No change yet",
  worse: "📉 It's getting worse",
  "not applicable": null,
};

export function DoctorView() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const visitId = params.get("visit");
  const followUpRound = params.get("round");
  const router = useSafeRouter();
  const { data, loadFailed, error, clearError, change } = useFicus();
  const today = useToday(data?.location.time_zone);
  const plant = data?.plants.find((p) => p.id === id) ?? null;
  const visit = data?.visits.find((v) => v.id === visitId) ?? null;
  const allPhotos = visit?.messages.flatMap((m) => m.photos ?? []) ?? [];
  const urls = usePhotoUrls([plant?.cover_photo, ...allPhotos]);

  const [text, setText] = useState("");
  const [files, setFiles] = useState<{ file: File; preview: string }[]>([]);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The visit as the doctor last answered it, until live updates bring it in.
  const [answered, setAnswered] = useState<DoctorVisit | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const back = { href: `/ficus/${id}`, label: "Back to the plant" };
  if (!data || !today) {
    return (
      <>
        <FicusHeader title="Plant doctor" back={back} />
        <main className={ui.page}>
          <Loading failed={loadFailed} />
        </main>
      </>
    );
  }
  if (!plant) {
    return (
      <>
        <FicusHeader title="Plant doctor" back={{ href: "/ficus", label: "Back to plants" }} />
        <main className={`${ui.page} py-10 text-center text-muted`}>This plant has been deleted.</main>
      </>
    );
  }

  const latest = answered?.id === visitId ? answered : null;
  const shown = visit && latest ? (latest.updated_at > visit.updated_at ? latest : visit) : (visit ?? latest);
  const isFollowUp = Boolean(shown && followUpRound && shown.follow_up_on);

  async function send() {
    if (!plant || !today) return;
    if (!text.trim() && files.length === 0) {
      setProblem("Say what looks wrong, or add a photo.");
      return;
    }
    setSending(true);
    setProblem(null);
    let paths: string[] = [];
    try {
      paths = await Promise.all(files.map((f) => uploadPlantPhoto(f.file)));
    } catch {
      setSending(false);
      setProblem("Couldn't upload the photos. Check your connection and try again.");
      return;
    }
    const message: DoctorMessage = { role: "user", text: text.trim(), photos: paths, at: new Date().toISOString() };
    const id = shown?.id ?? uid();
    try {
      if (shown) await appendVisitMessage(id, message);
      else await createVisit(id, plant.id, message);
      // Photos go on the plant's timeline too; the newest becomes its cover.
      for (const path of paths) await addPhoto(plant.id, path, today, id);
    } catch {
      await discardPlantPhotos(paths);
      setSending(false);
      setProblem("Couldn't send that. Check your connection and try again.");
      return;
    }
    setText("");
    setFiles([]);
    if (!shown) router.replace(`/ficus/${plant.id}/doctor?visit=${id}`);
    const result = await askDoctor(id, isFollowUp ? followUpRound : null);
    setSending(false);
    if ("error" in result) {
      setProblem(`${result.error} Your message is saved: tap "Ask again" to retry.`);
      return;
    }
    setAnswered(result.visit);
    checkFicusRounds(0);
  }

  async function retry() {
    if (!shown) return;
    setSending(true);
    setProblem(null);
    const result = await askDoctor(shown.id, isFollowUp ? followUpRound : null);
    setSending(false);
    if ("error" in result) setProblem(result.error);
    else {
      setAnswered(result.visit);
      checkFicusRounds(0);
    }
  }

  async function resolve(status: "open" | "resolved") {
    if (!shown) return;
    await change(
      (d) => ({ ...d, visits: d.visits.map((v) => (v.id === shown.id ? { ...v, status, ...(status === "resolved" && { follow_up_on: null }) } : v)) }),
      () => updateVisit(shown.id, { status, ...(status === "resolved" && { follow_up_on: null }) }),
    );
  }

  const awaitingDoctor = shown && shown.messages.at(-1)?.role === "user";

  return (
    <>
      <FicusHeader title="Plant doctor" back={back} />
      <main className={`${ui.page} flex flex-col gap-4 pt-5`}>
        <ErrorBanner error={error} onClose={clearError} />
        <div className="flex items-center gap-3">
          <PlantThumb url={urls[plant.cover_photo ?? ""]} size="h-12 w-12" rounded="rounded-lg" />
          <div>
            <p className="font-semibold">{plant.nickname}</p>
            <p className="text-sm text-muted">{plant.common_name ?? plant.species ?? "Unknown species"}</p>
          </div>
          {shown && (
            <span className={`ml-auto rounded-full px-3 py-1 text-xs font-semibold ${shown.status === "open" ? "bg-accent/15 text-accent" : "bg-line text-muted"}`}>
              {shown.status === "open" ? "Open" : "Resolved"}
            </span>
          )}
        </div>

        {!shown && (
          <p className="text-muted">
            Take a photo of the whole plant and a close-up of what looks wrong, and say what you&apos;ve noticed. Claude sees its care,
            spot and history too.
          </p>
        )}

        {shown?.messages.map((m, i) => (
          <MessageBubble key={i} message={m} urls={urls} />
        ))}
        {shown?.diagnosis && <DiagnosisCard diagnosis={shown.diagnosis} plant={plant} change={change as Change} today={today} />}
        {shown?.follow_up_on && shown.status === "open" && (
          <p className="rounded-xl bg-accent/10 px-3 py-2 text-sm">
            🗓️ Follow-up {dayText(shown.follow_up_on, today)}
            {shown.follow_up_note && `: ${shown.follow_up_note.replace(/[.?!]$/, "")}`}. It goes on that day&apos;s
            plant round, or the next one.
          </p>
        )}

        {sending && <p className="animate-pulse text-center text-muted">🩺 The plant doctor is looking…</p>}
        {problem && <p className={ui.error}>{problem}</p>}
        {!sending && awaitingDoctor && (
          <button type="button" onClick={retry} className={ui.secondary}>
            Ask again
          </button>
        )}

        {(!shown || shown.status === "open") && (
          <section className={`${ui.card} flex flex-col gap-3`}>
            {isFollowUp && <p className="font-semibold">Follow-up: take a new photo and say how it looks now.</p>}
            {shown && !isFollowUp && <p className={ui.label}>Answer, or tell it how things are going</p>}
            <textarea
              className={`${ui.input} min-h-24`}
              value={text}
              placeholder={shown ? "e.g. The leaves are soft, and the soil still feels wet" : "e.g. The lower leaves are going yellow and dropping"}
              onChange={(e) => setText(e.target.value)}
            />
            {files.length > 0 && (
              <div className="flex gap-2 overflow-x-auto">
                {files.map((f, i) => (
                  <button key={f.preview} type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label="Remove photo">
                    <PlantThumb url={f.preview} size="h-20 w-20" />
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={files.length >= MAX_PHOTOS || sending}
                className={`${ui.secondary} flex-1`}
              >
                📷 Add photo
              </button>
              <button type="button" onClick={send} disabled={sending} className={`${ui.primary} flex-1`}>
                {shown ? "Send" : "Ask the doctor"}
              </button>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) setFiles((f) => [...f, { file, preview: URL.createObjectURL(file) }].slice(0, MAX_PHOTOS));
                e.target.value = "";
              }}
            />
          </section>
        )}

        {shown && (
          <div className="flex justify-center pb-4">
            {shown.status === "open" ? (
              <button type="button" onClick={() => resolve("resolved")} className={ui.secondary}>
                ✓ It&apos;s sorted: mark resolved
              </button>
            ) : (
              <button type="button" onClick={() => resolve("open")} className={ui.secondary}>
                Open again
              </button>
            )}
          </div>
        )}
        <SafeLink href={back.href} className="sr-only">
          Back to {plant.nickname}
        </SafeLink>
      </main>
    </>
  );
}

function MessageBubble({ message, urls }: { message: DoctorMessage; urls: Record<string, string> }) {
  const mine = message.role === "user";
  return (
    <div className={`flex flex-col gap-2 ${mine ? "items-end" : "items-start"}`}>
      {(message.photos ?? []).length > 0 && (
        <div className="flex gap-2">
          {message.photos!.map((p) => (
            <a key={p} href={urls[p]} target="_blank" rel="noreferrer">
              <PlantThumb url={urls[p]} size="h-24 w-24" />
            </a>
          ))}
        </div>
      )}
      {(message.text || message.questions?.length) && (
        <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${mine ? "rounded-br-sm bg-brand text-brand-ink" : "rounded-bl-sm border border-line bg-surface"}`}>
          {!mine && <p className="mb-1 text-xs font-semibold text-muted">🩺 Plant doctor</p>}
          {message.text && <p className="whitespace-pre-line">{message.text}</p>}
          {message.questions && message.questions.length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {message.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <span className="text-xs text-muted">{shortDate(message.at.slice(0, 10))}</span>
    </div>
  );
}

function DiagnosisCard({ diagnosis, plant, change, today }: { diagnosis: Diagnosis; plant: Plant; change: Change; today: string }) {
  const [applying, setApplying] = useState(false);
  const changes = SEASONS.flatMap((season) => {
    const days = diagnosis.water_changes[`${season}_days`];
    return days && days > 0 ? [{ season, days: Math.round(days) }] : [];
  });
  const applied = changes.every((c) => waterDays(plant, c.season) === c.days);
  const progress = PROGRESS[diagnosis.progress];

  async function apply() {
    setApplying(true);
    const overrides: WaterOverrides = { ...plant.water_overrides };
    for (const c of changes) overrides[c.season] = { days: c.days, source: "ours" };
    const events = changes
      .filter((c) => waterDays(plant, c.season) !== c.days)
      .map((c) => ({
        plant_id: plant.id,
        kind: "interval_changed" as const,
        round_date: null,
        done_on: today,
        detail: { season: c.season, from: waterDays(plant, c.season), to: c.days, source: "ours", reason: "the plant doctor's advice" },
      }));
    await change(
      (d) => ({ ...d, plants: d.plants.map((p) => (p.id === plant.id ? { ...p, water_overrides: overrides } : p)) }),
      async () => {
        await updatePlant(plant.id, { water_overrides: overrides });
        await addEvents(events);
      },
    );
    setApplying(false);
    checkFicusRounds(0);
  }

  return (
    <section className={`${ui.card} flex flex-col gap-4`}>
      <h2 className="font-display text-xl">Diagnosis</h2>
      {progress && <p className="font-semibold">{progress}</p>}
      <ul className="flex flex-col gap-3">
        {diagnosis.causes.map((c) => (
          <li key={c.cause}>
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              {c.cause}
              <span className={`rounded-full px-2 py-0.5 text-xs ${LIKELIHOOD_STYLE[c.likelihood]}`}>{c.likelihood}</span>
            </p>
            <p className="text-sm text-muted">{c.why}</p>
          </li>
        ))}
      </ul>
      {diagnosis.steps.length > 0 && (
        <div>
          <p className="font-semibold">What to do</p>
          <ol className="mt-1 list-decimal pl-5">
            {diagnosis.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      )}
      {diagnosis.other_changes.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Also change</p>
          <ul className="list-disc pl-5">
            {diagnosis.other_changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {changes.length > 0 && (
        <div className="rounded-xl border border-line p-3">
          <p className="font-semibold">Watering changes</p>
          <ul className="text-sm">
            {changes.map((c) => (
              <li key={c.season}>
                {seasonName(c.season)}: check every {c.days} days (now {waterDays(plant, c.season)})
              </li>
            ))}
          </ul>
          {applied ? (
            <p className="mt-2 text-sm text-accent">✓ Applied</p>
          ) : (
            <button type="button" onClick={apply} disabled={applying} className={`${ui.primary} mt-2`}>
              Apply
            </button>
          )}
        </div>
      )}
    </section>
  );
}
