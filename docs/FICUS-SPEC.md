# Ficus — Spec v0.2

_v0.1 is the first version, written from Simone's answers to the questions about what the section should do. v0.2 records what v0 was built as: **Edit / move** replaces a separate "Moved it" button, dates are worked out from the history rather than stored, and the data model and server routes are as built._

## Purpose

Our indoor plants keep dying. Ficus keeps a record of every plant in the flat, with photos. It works out with Claude how to look after each one, for its species, its spot in the flat and the time of year in Sydney. It puts the care into Agenda as a weekly round, and helps work out what's wrong when a plant looks unwell.

## Users and platform

Same as the rest of Casa: two users, shared data, live updates, mobile-first, interface in English.

## Concepts

- **Plant**: one plant in the flat. It has a nickname ("the big monstera"), a species, a room, a spot, a pot, a care profile and a history.
- **Spot**: where the plant sits. Its room (e.g. Living room) plus how much light it gets: the window's direction (north, east, south, west or none), how far from the window (on the sill, within 1 m, further in) and whether it gets direct sun. In Sydney, north-facing windows get the most sun.
- **Care profile**: written by Claude for each plant, from its species, spot and pot and from where we live. It holds:
  - **Watering**: how often to check the soil, per season (e.g. summer every 7 days, winter every 21), and how to tell it needs water (e.g. "top 2–3 cm dry", "let it dry out completely").
  - **Light**, **humidity** and **temperature**: what it likes, and whether its spot suits it.
  - **Feeding**: how often, and in which months (in Sydney, roughly September to March).
  - **Repotting**: every how many years, and the signs it's due.
  - **Rotating**: whether it needs turning, and how often (mostly plants by a window).
  - **Notes**: anything particular to the species, e.g. "fiddle-leaf figs drop leaves when moved: pick a spot and leave it there".

  Either of us can change any interval by hand. A changed interval is kept and marked as ours.
- **Seasons**: from where we live (see Casa settings). In Sydney (southern hemisphere): summer is December to February, autumn March to May, winter June to August and spring September to November.
- **Job**: one piece of care due for a plant: **check water**, **feed**, **repot**, **rotate**, or a **plant doctor follow-up**.
- **Round**: the jobs due on a given day. The **Saturday round** is the main weekly one. The **Wednesday check** is a short extra round, only for plants that need watering more than once a week and only in weeks when they do.
- **History**: everything that happened to a plant, newest first: photos, waterings, "still moist" checks, feeding, repotting, rotating, plant doctor visits and notes. Each entry has a date and who did it.

## Where we live (Casa settings)

- Casa Settings gets a **Where we live** setting: a city (Sydney, Australia for now). Casa stores the city's hemisphere and climate (e.g. "humid subtropical") and its time zone alongside it.
- It's shared and Casa-wide, so other sections can use it later. If we move, we change it there.
- Changing it asks Ficus to rewrite every plant's care profile for the new climate (intervals we changed by hand are kept, and listed so we can review them).

## Adding a plant

1. **Take or pick a photo.** Claude identifies the species and shows its best guess, with how sure it is and up to two alternatives (e.g. "Fiddle-leaf fig (*Ficus lyrata*), fairly sure. Could also be: rubber plant"). We pick one, or type the species ourselves.
2. **Fill in the details**: nickname, room, spot (window direction, distance, direct sun), pot size (small / medium / large) and whether the pot has a drainage hole. A missing drainage hole gets a warning, as it's a common reason plants die.
3. **Last watered**: today, a few days ago, over a week ago, or don't know. "Don't know" puts a soil check on the next round.
4. Claude writes the **care profile**, which is shown before saving. If the spot doesn't suit the plant (e.g. a sun-loving plant far from a window), it says so and suggests a better one.

The photo is the first one in the plant's timeline.

## Plants view

- Every plant, grouped by room, each with its latest photo, nickname, species and its next job ("Water check Saturday").
- **Needs attention** at the top, only if there's anything:
  - jobs from a round that's been missed (not done and the day has passed),
  - plant doctor follow-ups that are due,
  - a plant found **still moist** three rounds in a row (it may be getting too little light or too much water: open it to see the suggestion),
  - plant doctor visits that are still open.
- A **This round** card shows the next round's jobs and lets us tick them off plant by plant (see below).
- A button to add a plant.

## A plant's page

- Its latest photo (tap for the photo timeline), nickname, species, room and spot.
- Its care profile, with the current season's watering interval first ("Summer: check every 7 days. Water when the top 2–3 cm is dry").
- Its next jobs.
- **Add a photo** (dated, goes on the timeline), **Plant doctor**, and **Edit / move** (a new spot is recorded as a move, and asks Claude to update the care profile).
- **History**, newest first.
- A plant that dies or is given away can be **archived**: it leaves the lists and rounds, and its history is kept.

## Rounds and Agenda

### What goes on a round

- Each plant's **next water check** is worked out from when it was last watered and the current season's interval, rounded to whole weeks so it lands on a Saturday (e.g. 7 days → next Saturday, 18 days → in 3 weeks). Nothing is stored for it, so when the season or an interval changes, every plant's next check follows straight away. After **Still moist**, the plant goes on the next round.
- A plant whose current interval is **4 days or less** is a **twice-a-week plant** for that season: it's on both the Saturday round and the Wednesday check. Twice-a-week plants are mostly small pots and thirsty plants in summer. In the other seasons they usually go back to the Saturday round only.
- Feeding, repotting, rotating and plant doctor follow-ups always go on a Saturday round: the first one on or after the day they're due.

### Checking water

For each plant on a round, after feeling the soil:

- **Watered**: the soil was dry, so we watered it. The next check is one interval later.
- **Still moist**: no water needed. The plant moves to the next round (for a twice-a-week plant, the next Wednesday or Saturday).
- **Very dry** (smaller option): watered, and the soil was bone dry or the plant was drooping.

Ficus learns from the answers. Two **Still moist** in a row lengthen that plant's interval for the current season: by a week, or by a couple of days for a twice-a-week plant (which can make it a weekly plant again). Two **Very dry** in a row shorten it: by a week, or, for a weekly plant, down to twice a week. Each change is noted in the plant's history ("Summer watering changed from every 7 to every 14 days: the soil was still moist twice"), and can be changed back.

### The Agenda tasks

- Ficus keeps one Agenda task for each upcoming round:
  - **Saturday round**: "🌿 Plants: water check + feed the monstera" (the title mentions the extra jobs, if any). It's a task at **09:00 on Saturday**, with a reminder at that time.
  - **Wednesday check**: "🌿 Plants: mid-week check", at 09:00 on Wednesday with a reminder, only in weeks when some plant needs it.
- The task's note lists the jobs, one per line ("Check water: fern, peace lily. Feed: monstera"), and links to the round in Ficus.
- Both tasks are **assigned to both of us** straight away, without a proposal, because Ficus creates them, not one of us.
- They're ordinary Agenda tasks, so they show on the Casa home screen and in the Casa Google Calendar like any other.
- The task for the next round is created as soon as there's a job on it, and its title and note follow any change (a plant added, a job done early). A round with no jobs left has no task.

### Ticking off

- **In Ficus**, jobs are ticked off one by one. Each tick shows on both phones straight away, so whoever looks next sees only what's left. The Agenda task's note is updated to the remaining jobs. When the last job is done, the Agenda task is ticked off too.
- **In Agenda (or Google Calendar)**, ticking off the round's task means "all done": every job still open on it is recorded as done, and each water check as **Watered**. To answer **Still moist**, use Ficus.
- Each job and the task record who did them, so both of us can see "Watered by Kat, Saturday".
- A round that's missed stays as an overdue task in Agenda, and its jobs show in Ficus's **Needs attention** until they're done. Its jobs aren't copied onto the next round, so nothing doubles up.

### Settings → Ficus

- Day and time of the main round (default: Saturday, 09:00).
- Day of the mid-week check (default: Wednesday).
- Reminders on or off (default: on).

## Plant doctor

- From a plant's page: **Plant doctor**. Take one or more photos (the whole plant and a close-up of the problem) and type or dictate what's wrong ("lower leaves going yellow and dropping").
- Claude sees the photos, the plant's care profile, its spot, its recent history (waterings, still-moist checks, moves, repotting), recent photos for comparison, and the season and climate. It may ask a few follow-up questions first (e.g. "Are the yellow leaves soft or crispy?", "Does the pot have a drainage hole?"). We answer by typing, dictating or adding another photo.
- Then it gives:
  - the **likely causes**, most likely first, each with why it thinks so,
  - **what to do now**, as short steps,
  - any **changes to the care profile** (e.g. "check every 10 days instead of 7"), applied only if we tap **Apply**,
  - a **follow-up**: when to look again and what to look for ("In 2 weeks: is the new growth still yellow?"). It goes on that Saturday's round as a job, with a request for a new photo.
- At the follow-up, the new photo and our answer go back to the plant doctor, which compares them with the first visit and says whether it's working.
- A visit stays **open** until we mark it **resolved** (or the plant is archived). The whole conversation and its photos are saved in the plant's history.

## Data model

Migration `0014_ficus.sql`.

- `household_settings` (Casa): adds location_name, hemisphere (`north` / `south`), climate and time_zone.
- `plants`: id, nickname, species (scientific name), common_name, room, window_direction, window_distance, direct_sun, pot_size, has_drainage, care_profile (Claude's profile, JSON), water_overrides (intervals per season changed by hand or learnt), last_watered_on, last_moist_on, last_fed_on, last_repotted_on, last_rotated_on, moist_streak, dry_streak, cover_photo, archived_at, created by / updated by, timestamps. The last-done dates are a cache of the history: undoing an event recomputes them.
- `plant_photos`: id, plant_id, storage path (private `plant-photos` bucket), taken_on, doctor_visit_id (optional), created_by.
- `plant_events`: id, plant_id, kind (`watered` / `very_dry` / `still_moist` / `fed` / `repotted` / `rotated` / `moved` / `interval_changed` / `note` / `follow_up`), round_date, done_on, detail (JSON), done_by, done_at.
- `plant_doctor_visits`: id, plant_id, status (`open` / `resolved`), messages (the conversation, JSON), diagnosis (JSON), follow_up_on, follow_up_note, created_by, timestamps.
- `ficus_rounds`: round_date (the key, so only one phone can create a round's task), agenda_item_id (the Agenda task), completed_at.
- `ficus_settings` (shared, one row): round_weekday, round_time, midweek_weekday, reminders.

Every table has the same Row Level Security as the rest of Casa. Realtime is on for all of them, so both phones update live. Claude is called only from the server: `/api/ficus/identify`, `/api/ficus/care`, `/api/ficus/doctor`, and `/api/casa/location` for **Where we live**.

The round tasks are kept up to date by whichever phone opens Casa, Agenda or Ficus, and by the daily server job (the one that renews Google Calendar's notifications), which also notices a round's task ticked in Agenda or Google Calendar.

## Out of scope for v1

- Pet toxicity warnings (we have no pets; easy to add later).
- Plants on the Casa home screen beyond Ficus's icon and the round tasks that come through Agenda.
- Outdoor and balcony plants, and the weather forecast.
- Buying supplies (fertiliser, potting mix) into Groceries.
- Ficus's own push notifications. Reminders come from Google Calendar, through Agenda, like the rest of Casa.

## Branding

Logo: `logos/ficus.svg`, a fiddle-leaf fig in a smiling terracotta pot, with the sun behind it, on deep plum. The theme colours come from the logo, like every other section: plum `#4B2346`, terracotta `#D9774B` / `#E89466`, leaf greens `#3E8C4D` / `#4FA45B` / `#6CC16E`, and sun `#F2B84B`.

On the Casa home screen its icon comes after Agenda, Groceries and Ricettario.
