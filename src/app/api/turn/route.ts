import { getMyTurn, submitOrder } from "@/lib/server/game-service";
import { handle, requireUser, store } from "@/lib/server/http";

/** A student's current week: their seat, what arrived, what they shipped, whether they've ordered. */
export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireUser(req);
    return getMyTurn(store(), user.id);
  });
}

/** A student places this week's order. Body: { quantity: number } */
export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser(req);
    const { quantity } = await req.json();
    return submitOrder(store(), user.id, Number(quantity));
  });
}
