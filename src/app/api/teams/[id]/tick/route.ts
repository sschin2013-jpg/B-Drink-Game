import { autoOrderIfExpired } from "@/lib/server/game-service";
import { handle, requireUser, store } from "@/lib/server/http";

/**
 * Any page in the game calls this when a team's order timer runs out. The server checks the time
 * itself, then the computer orders for anyone in the team who hasn't ordered.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser(req);
    const { id } = await ctx.params;
    return autoOrderIfExpired(store(), user.id, id);
  });
}
