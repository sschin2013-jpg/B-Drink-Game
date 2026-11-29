import { startTeamNow } from "@/lib/server/game-service";
import { handle, requireUser, store } from "@/lib/server/http";

/** Facilitator's START button for one team. The computer plays any seats nobody has joined. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser(req, { facilitator: true });
    const { id } = await ctx.params;
    await startTeamNow(store(), user.id, id);
  });
}
