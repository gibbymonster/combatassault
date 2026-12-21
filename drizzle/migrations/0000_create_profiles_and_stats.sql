CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name ~ '^[A-Za-z0-9_]{3,16}$'),
  kills integer NOT NULL DEFAULT 0,
  deaths integer NOT NULL DEFAULT 0,
  xp integer NOT NULL DEFAULT 0,
  headshots integer NOT NULL DEFAULT 0,
  best_streak integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX profiles_name_lower_idx ON public.profiles (lower(name));
CREATE INDEX profiles_xp_idx ON public.profiles (xp DESC, id);

GRANT SELECT ON public.profiles TO anon, authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Profiles are readable by everyone" ON public.profiles
  FOR SELECT TO anon, authenticated USING (true);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  base text;
  candidate text;
  tries int := 0;
BEGIN
  base := regexp_replace(coalesce(NEW.raw_user_meta_data->>'name', split_part(coalesce(NEW.email, ''), '@', 1)), '[^A-Za-z0-9_]', '', 'g');
  IF NEW.raw_user_meta_data->>'name' IS NULL OR base !~ '^[A-Za-z0-9_]{3,16}$' THEN
    base := left(base, 11);
    IF length(base) < 3 THEN base := 'Soldier'; END IF;
  END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM public.profiles WHERE lower(name) = lower(candidate)) AND tries < 50 LOOP
    candidate := left(base, 11) || '_' || (floor(random() * 9000) + 1000)::int::text;
    tries := tries + 1;
  END LOOP;
  IF tries >= 50 THEN
    candidate := 'S_' || substr(replace(NEW.id::text, '-', ''), 1, 12);
  END IF;
  INSERT INTO public.profiles (id, name) VALUES (NEW.id, candidate)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.add_stats(k int, d int, x int, h int, s int)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.profiles
     SET kills = kills + least(greatest(k, 0), 5),
         deaths = deaths + least(greatest(d, 0), 5),
         xp = xp + least(greatest(x, 0), 800),
         headshots = headshots + least(greatest(h, 0), 5),
         best_streak = greatest(best_streak, least(greatest(s, 0), 100))
   WHERE id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.add_stats(int, int, int, int, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.add_stats(int, int, int, int, int) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_callsign(new_name text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN 'not_signed_in'; END IF;
  IF new_name !~ '^[A-Za-z0-9_]{3,16}$' THEN RETURN 'invalid'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(name) = lower(new_name) AND id <> auth.uid()) THEN
    RETURN 'taken';
  END IF;
  UPDATE public.profiles SET name = new_name WHERE id = auth.uid();
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.set_callsign(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_callsign(text) TO authenticated, service_role;