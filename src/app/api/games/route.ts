import { createGame } from "@/lib/server/game-service";
import { handle, requireUser, store } from "@/lib/server/http";

/** Facilitator creates a game: settings, demand, teams and join codes. */
export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser(req, { facilitator: true });
    const body = await req.json();
    const id = await createGame(store(), user.id, {
      name: String(body.name ?? ""),
      teamCount: Number(body.teamCount),
      settings: body.settings,
      turnSeconds: body.turnSeconds === undefined ? undefined : Number(body.turnSeconds),
    });
    return { id };
  });
}
