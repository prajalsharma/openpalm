-- Fix 0007's all_https(): Postgres caps regex repetition counts at 255
-- (RE_DUPMAX), so '{4,2040}' raised 2201B on any non-empty array. Same rule,
-- expressed with an explicit length check.
create or replace function public.all_https(urls text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(u ~ '^https://[^[:space:]]+$' and char_length(u) between 12 and 2048), true)
  from unnest(urls) as u
$$;
