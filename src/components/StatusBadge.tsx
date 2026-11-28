export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    setup: "bg-slate-100 text-slate-700",
    running: "bg-emerald-100 text-emerald-800",
    finished: "bg-amber-100 text-amber-800",
  };
  const labels: Record<string, string> = { setup: "Not started", running: "Running", finished: "Finished" };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${styles[status] ?? ""}`}>{labels[status] ?? status}</span>;
}
