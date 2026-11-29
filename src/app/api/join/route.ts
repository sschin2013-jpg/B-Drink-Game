import { joinGame } from "@/lib/server/game-service";
import { handle, requireUser, store } from "@/lib/server/http";

/** A student takes a seat with a join code. Body: { code, name }. Starts the team if everyone is in. */
export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser(req);
    const { code, name } = await req.json();
    return joinGame(store(), user.id, String(code ?? ""), String(name ?? ""));
  });
}
