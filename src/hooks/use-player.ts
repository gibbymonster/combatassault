import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface Profile {
  id: string;
  name: string;
  kills: number;
  deaths: number;
  xp: number;
  headshots: number;
  best_streak: number;
}

const COLS = "id,name,kills,deaths,xp,headshots,best_streak";

/** The signed-in user and their saved profile. The root auth listener keeps the user current. */
export function usePlayer() {
  const queryClient = useQueryClient();
  const userQuery = useQuery({
    queryKey: ["session-user"],
    queryFn: async (): Promise<User | null> => (await supabase.auth.getSession()).data.session?.user ?? null,
    staleTime: Infinity,
  });
  const user = userQuery.data ?? null;
  const profileQuery = useQuery({
    queryKey: ["profile", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<Profile> => {
      const { data, error } = await supabase.from("profiles").select(COLS).eq("id", user?.id ?? "").maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error("Your profile is still being created. Try again in a moment.");
      return data;
    },
    retry: 3,
    retryDelay: 800,
  });

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.removeQueries({ queryKey: ["profile"] });
    await supabase.auth.signOut();
    queryClient.setQueryData(["session-user"], null);
  };

  return {
    loading: userQuery.isPending || (!!user && profileQuery.isPending),
    user,
    profile: user ? (profileQuery.data ?? null) : null,
    profileError: user && profileQuery.isError ? profileQuery.error.message : null,
    retryProfile: () => void profileQuery.refetch(),
    signOut,
  };
}

export function useLeaderboard(enabled: boolean) {
  return useQuery({
    queryKey: ["leaderboard"],
    enabled,
    staleTime: 20_000,
    queryFn: async (): Promise<Profile[]> => {
      const { data, error } = await supabase.from("profiles").select(COLS).order("xp", { ascending: false }).order("id").limit(25);
      if (error) throw new Error(error.message);
      return data;
    },
  });
}
