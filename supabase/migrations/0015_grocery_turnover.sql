-- Casa: how often we run out of each grocery item, so the home view can list
-- the things we keep buying first. `times_needed` goes up each time an item
-- we have is switched back to need (bought, used up, needed again), whoever
-- does it and from wherever (the home view, quick add, a recipe). Switching
-- it back to have within two minutes counts as a slip and takes the count
-- back off. Safe to run again.

alter table public.grocery_items add column if not exists times_needed integer not null default 0;

create or replace function public.grocery_items_mark_needed()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'need' and (tg_op = 'INSERT' or old.status is distinct from 'need') then
    new.needed_by = coalesce(auth.uid(), new.needed_by);
    new.needed_at = now();
    if tg_op = 'UPDATE' then
      new.times_needed = old.times_needed + 1;
    end if;
  elsif new.status = 'have' then
    if tg_op = 'UPDATE' and old.status = 'need' and old.needed_at > now() - interval '2 minutes' then
      new.times_needed = greatest(old.times_needed - 1, 0);
    end if;
    new.needed_by = null;
    new.needed_at = null;
    new.amount = null;
  end if;
  return new;
end;
$$;
