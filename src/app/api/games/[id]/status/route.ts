import { ServiceError, setGameStatus } from "@/lib/server/game-service";
import { handle, requireUser, store } from "@/lib/server/http";

/** Facilitator starts or ends a game. Body: { status: "running" | "finished" } */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser(req, { facilitator: true });
    const { id } = await ctx.params;
    const { status } = await req.json();
    if (status !== "running" && status !== "finished") throw new ServiceError("Unknown status.");
    await setGameStatus(store(), user.id, id, status);
  });
}
