import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Beer Game",
  description: "A classroom supply chain game about the bullwhip effect",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
            <Link href="/" className="font-semibold tracking-tight">
              🍺 Beer Game
            </Link>
            <nav className="flex gap-4 text-sm text-slate-600">
              <Link href="/join" className="hover:text-slate-900">Join a game</Link>
              <Link href="/facilitator" className="hover:text-slate-900">Facilitator</Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
