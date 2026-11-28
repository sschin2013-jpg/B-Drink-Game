"use client";

import { FLOW_NODES, ROLE_LABELS, chainSnapshot, type GameSettings, type InTransit, type Node, type Role, type WeekRecord } from "@/lib/engine";
import { ROLE_COLORS } from "@/lib/types";

const SPACING = 220;
const BOX_W = 100;
const GAP = SPACING - BOX_W;
const X0 = 60;
const W = X0 * 2 + SPACING * (FLOW_NODES.length - 1);
const H = 280;
const BOX_TOP = 70;
const BOX_H = 130;
const ORDER_Y = 105;
const GOODS_Y = 168;

const nodeX = (n: Node) => X0 + FLOW_NODES.indexOf(n) * SPACING;
const NODE_LABEL: Record<Node, string> = { supplier: "Raw materials", customer: "Customers", ...ROLE_LABELS };

/**
 * The whole chain at the end of a week: goods in transit move right (down the chain),
 * orders in transit move left (up the chain). Items keep their id between weeks, so
 * stepping the week forward slides each one a slot closer to where it's going.
 */
export function ChainFlow({ settings, records, week }: { settings: GameSettings; records: WeekRecord[]; week: number }) {
  const snap = chainSnapshot(settings, records, week);
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="min-w-[720px] w-full" role="img" aria-label={`Supply chain at the end of week ${week}`}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#94a3b8" />
          </marker>
        </defs>

        <text x={W / 2} y={22} textAnchor="middle" fontSize="13" fill="#64748b">
          ← Orders travel up the chain ({settings.orderDelay} wk) · Goods travel down the chain ({settings.shippingDelay} wk) →
        </text>

        {/* Lanes between nodes */}
        {snap.links.map((l) => {
          const x1 = nodeX(l.from) + BOX_W / 2;
          const x2 = nodeX(l.to) - BOX_W / 2;
          return (
            <g key={`lane-${l.to}`}>
              <line x1={x2} y1={ORDER_Y} x2={x1} y2={ORDER_Y} stroke="#cbd5e1" strokeDasharray="4 4" markerEnd="url(#arrow)" />
              <line x1={x1} y1={GOODS_Y} x2={x2} y2={GOODS_Y} stroke="#cbd5e1" strokeDasharray="4 4" markerEnd="url(#arrow)" />
            </g>
          );
        })}
        {/* Retailer -> customers (no delay) */}
        <line x1={nodeX("retailer") + BOX_W / 2} y1={GOODS_Y} x2={nodeX("customer") - BOX_W / 2} y2={GOODS_Y} stroke="#cbd5e1" markerEnd="url(#arrow)" />
        <line x1={nodeX("customer") - BOX_W / 2} y1={ORDER_Y} x2={nodeX("retailer") + BOX_W / 2} y2={ORDER_Y} stroke="#cbd5e1" markerEnd="url(#arrow)" />

        {/* Items in transit */}
        {snap.links.flatMap((l) => [
          ...l.orders.map((o) => <Item key={o.id} item={o} kind="order" x={orderX(l.from, o, settings.orderDelay)} y={ORDER_Y} slots={settings.orderDelay} />),
          ...l.goods.map((g) => <Item key={g.id} item={g} kind="goods" x={goodsX(l.to, g, settings.shippingDelay)} y={GOODS_Y} slots={settings.shippingDelay} />),
        ])}

        {/* Nodes */}
        {FLOW_NODES.map((n) => {
          const x = nodeX(n) - BOX_W / 2;
          const isRole = n !== "supplier" && n !== "customer";
          const st = isRole ? snap.stages[n as Role] : null;
          const color = isRole ? ROLE_COLORS[n as Role] : "#64748b";
          return (
            <g key={n}>
              <rect x={x} y={BOX_TOP} width={BOX_W} height={BOX_H} rx={12} fill="white" stroke={color} strokeWidth={2} />
              <text x={nodeX(n)} y={BOX_TOP + 22} textAnchor="middle" fontSize="14" fontWeight="600" fill={color}>
                {NODE_LABEL[n]}
              </text>
              {st && (
                <>
                  <text x={nodeX(n)} y={BOX_TOP + 66} textAnchor="middle" fontSize="28" fontWeight="700" fill={st.backlog > 0 ? "#dc2626" : "#0f172a"}>
                    {st.backlog > 0 ? -st.backlog : st.inventory}
                  </text>
                  <text x={nodeX(n)} y={BOX_TOP + 86} textAnchor="middle" fontSize="12" fill="#64748b">
                    {st.backlog > 0 ? "backlog" : "in stock"}
                  </text>
                  {week > 0 && (
                    <>
                      <text x={nodeX(n)} y={BOX_TOP + 106} textAnchor="middle" fontSize="11" fill="#64748b">
                        ordered {st.ordered}
                      </text>
                      <text x={nodeX(n)} y={BOX_TOP + 120} textAnchor="middle" fontSize="11" fill="#64748b">
                        shipped {st.shipped}
                      </text>
                    </>
                  )}
                </>
              )}
              {n === "supplier" && (
                <text x={nodeX(n)} y={BOX_TOP + 70} textAnchor="middle" fontSize="13" fill="#64748b">unlimited</text>
              )}
              {n === "customer" && (
                <>
                  <text x={nodeX(n)} y={BOX_TOP + 66} textAnchor="middle" fontSize="28" fontWeight="700" fill="#0f172a">
                    {week > 0 ? snap.demand : "–"}
                  </text>
                  <text x={nodeX(n)} y={BOX_TOP + 86} textAnchor="middle" fontSize="12" fill="#64748b">demand</text>
                  {week > 0 && (
                    <text x={nodeX(n)} y={BOX_TOP + 116} textAnchor="middle" fontSize="11" fill="#64748b">
                      received {snap.stages.retailer.shipped}
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })}

        {/* Legend */}
        <g transform={`translate(${W / 2 - 130}, ${H - 30})`} fontSize="12" fill="#475569">
          <rect x={0} y={-11} width={22} height={16} rx={3} fill="white" stroke="#475569" />
          <text x={30} y={2}>order in transit</text>
          <rect x={140} y={-11} width={22} height={16} rx={3} fill="#f59e0b" />
          <text x={170} y={2}>goods in transit</text>
        </g>
      </svg>
    </div>
  );
}

function goodsX(to: Role, g: InTransit, slots: number) {
  return nodeX(to) - BOX_W / 2 - (g.weeksLeft - 0.5) * (GAP / slots);
}
function orderX(from: Node, o: InTransit, slots: number) {
  return nodeX(from) + BOX_W / 2 + (o.weeksLeft - 0.5) * (GAP / slots);
}

function Item({ item, kind, x, y, slots }: { item: InTransit; kind: "order" | "goods"; x: number; y: number; slots: number }) {
  const w = Math.min(48, GAP / slots - 6);
  const h = 26;
  return (
    <g style={{ transform: `translate(${x}px, ${y}px)`, transition: "transform 700ms ease-in-out" }} className="flow-item">
      <rect
        x={-w / 2}
        y={-h / 2}
        width={w}
        height={h}
        rx={kind === "goods" ? 4 : 2}
        fill={kind === "goods" ? "#f59e0b" : "white"}
        stroke={kind === "goods" ? "#b45309" : "#475569"}
      />
      <text y={5} textAnchor="middle" fontSize={w < 30 ? 11 : 14} fontWeight="600" fill={kind === "goods" ? "#451a03" : "#0f172a"}>
        {item.quantity}
      </text>
    </g>
  );
}
