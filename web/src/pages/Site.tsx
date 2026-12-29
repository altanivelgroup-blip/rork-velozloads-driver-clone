import type { ReactNode } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";

const links = [
  { to: "/support", label: "Support" },
  { to: "/privacy", label: "Privacy" },
  { to: "/terms", label: "Terms" },
  { to: "/privacy-choices", label: "Privacy choices" },
] as const;

export const supportEmail = "altanivelgroup@gmail.com";

export function SiteShell() {
  return (
    <div className="min-h-screen bg-[#04080f] text-[#e8eef8]">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top_left,rgba(34,211,238,0.16),transparent_32%),radial-gradient(circle_at_80%_0%,rgba(18,104,243,0.18),transparent_28%)]" />
      <header className="relative border-b border-white/10">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-5">
          <Link to="/" className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-[#1268f3] text-sm font-black tracking-tight text-white">VL</span>
            <span>
              <span className="block text-xs font-bold uppercase tracking-[0.22em] text-[#22d3ee]">VelozOS</span>
              <span className="block text-lg font-black">Velozloads Driver</span>
            </span>
          </Link>
          <nav className="flex flex-wrap gap-2 text-sm font-semibold">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  `rounded-full px-3 py-2 ${isActive ? "bg-[#22d3ee] text-[#041018]" : "text-[#8fa3c3] hover:text-white"}`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="relative mx-auto max-w-5xl px-5 py-10">
        <Outlet />
      </main>
      <footer className="relative border-t border-white/10 px-5 py-8 text-sm text-[#8fa3c3]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <p>Support and privacy pages for the Velozloads Driver iOS app.</p>
          <a className="font-semibold text-[#22d3ee]" href={`mailto:${supportEmail}`}>{supportEmail}</a>
        </div>
      </footer>
    </div>
  );
}

export function Page({ kicker, title, lede, children }: { kicker: string; title: string; lede: string; children: ReactNode }) {
  return (
    <article className="space-y-8">
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-black uppercase tracking-[0.24em] text-[#22d3ee]">{kicker}</p>
        <h1 className="text-4xl font-black tracking-tight sm:text-5xl">{title}</h1>
        <p className="text-lg leading-relaxed text-[#b7c6dc]">{lede}</p>
      </header>
      <div className="space-y-6 text-[15px] leading-7 text-[#d5e0ef]">{children}</div>
    </article>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-[#0b1730]/80 p-6">
      <h2 className="mb-3 text-xl font-black text-white">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}
