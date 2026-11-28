import Link from "next/link";

export default function Home() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 py-8">
      <div className="space-y-3 text-center">
        <h1 className="text-3xl font-bold tracking-tight">The Beer Game</h1>
        <p className="text-slate-600">
          Run a four-stage supply chain with your team: Retailer, Wholesaler, Distributor and Factory. Each week you decide
          one thing, how much to order. See what happens to the chain when nobody can see the whole picture.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/join" className="card block hover:border-amber-400">
          <div className="text-lg font-semibold">I&apos;m a student</div>
          <p className="mt-1 text-sm text-slate-600">Enter the join code your facilitator gave you.</p>
        </Link>
        <Link href="/facilitator" className="card block hover:border-amber-400">
          <div className="text-lg font-semibold">I&apos;m the facilitator</div>
          <p className="mt-1 text-sm text-slate-600">Sign in to set up a game, hand out codes and run the session.</p>
        </Link>
      </div>
    </div>
  );
}
