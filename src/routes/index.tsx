import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { GameScreen } from "@/components/game/GameScreen";

const cleanRoom = (v: unknown): string | undefined => {
  const s = typeof v === "string" ? v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) : "";
  return s.length >= 3 ? s : undefined;
};

export const Route = createFileRoute("/")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { room?: string } => {
    const room = cleanRoom(search["room"]);
    return room ? { room } : {};
  },
  head: () => ({
    meta: [
      { title: "Combat Assault — browser arena shooter" },
      { name: "description", content: "Drop into a 3D arena, fight bots and friends, chain kill streaks and climb the rankings. Plays in your browser." },
      { property: "og:title", content: "Combat Assault — browser arena shooter" },
      { property: "og:description", content: "Drop into a 3D arena, fight bots and friends, chain kill streaks and climb the rankings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { room } = Route.useSearch();
  const navigate = Route.useNavigate();

  const invite = async () => {
    const code = room ?? Math.random().toString(36).slice(2, 7).toUpperCase().padEnd(5, "X");
    if (!room) await navigate({ to: ".", search: { room: code }, replace: true });
    const link = `${window.location.origin}/?room=${code}`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success(`Private match ${code}: invite link copied. Up to 8 players.`);
    } catch {
      toast.message(`Private match ${code} is ready. Copy this page's address to invite friends.`);
    }
  };

  return <GameScreen room={room ?? null} onInvite={() => void invite()} />;
}
