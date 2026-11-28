import { fillMissingOrders } from "@/lib/server/game-service";
import { handle, requireUser, store } from "@/lib/server/http";

/** Facilitator fills this week's missing orders for a team (absent or stuck players). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser(req, { facilitator: true });
    const { id } = await ctx.params;
    return fillMissingOrders(store(), user.id, id);
  });
}
