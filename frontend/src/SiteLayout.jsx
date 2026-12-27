import { useEffect } from "react";
import { Link, NavLink } from "react-router-dom";
import { BRAND } from "./brand";
import { getToken } from "./api";
import Logo from "./Logo";

const link = ({ isActive }) => (isActive ? "text-emerald-600" : "text-slate-600 hover:text-slate-950");

export default function SiteLayout({ title, children }) {
  useEffect(() => {
    document.title = title ? `${title} | ${BRAND.name}` : `${BRAND.name}: ${BRAND.tagline}`;
    window.scrollTo(0, 0);
  }, [title]);
  const loggedIn = Boolean(getToken());

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      <header className="border-b border-slate-200">
        <nav className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <Link to="/"><Logo /></Link>
          <div className="flex items-center gap-4 text-sm font-semibold">
            <NavLink to="/faq" className={link}>FAQ</NavLink>
            <NavLink to="/contact" className={link}>Contact</NavLink>
            {!loggedIn && <NavLink to="/login" className={link}>Log in</NavLink>}
            <Link to={loggedIn ? "/staff" : "/register"} className="px-3.5 py-2 rounded-lg bg-slate-950 text-white">
              {loggedIn ? "Dashboard" : "Start free"}
            </Link>
          </div>
        </nav>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="bg-slate-950 text-slate-400 text-sm">
        <div className="max-w-5xl mx-auto px-4 py-8 flex flex-wrap justify-between gap-5">
          <div>
            <Logo size={28} className="text-white" />
            <p className="mt-2">{BRAND.tagline}</p>
          </div>
          <div className="flex flex-wrap gap-5">
            <Link to="/faq">FAQ</Link>
            <Link to="/contact">Contact</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
          </div>
          <p className="w-full text-xs">© {new Date().getFullYear()} {BRAND.name}</p>
        </div>
      </footer>
    </div>
  );
}
