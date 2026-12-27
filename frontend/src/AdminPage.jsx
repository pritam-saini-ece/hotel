import { useState } from "react";
import { api } from "./api";
import Logo from "./Logo";

export default function AdminPage() {
  const [key, setKey] = useState("");
  const [list, setList] = useState(null);
  const [error, setError] = useState("");

  const call = async (path, options = {}) => {
    setError("");
    try {
      return await api(path, { ...options, headers: { "X-Admin-Key": key } });
    } catch (err) {
      setError(err.message);
    }
  };

  const load = async () => {
    const data = await call("/api/admin/restaurants");
    if (data) setList(data);
  };

  const update = async (id, body) => {
    await call(`/api/admin/restaurants/${id}`, { method: "PATCH", body });
    load();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white p-5 max-w-3xl mx-auto space-y-4">
      <Logo />
      <h1 className="text-xl font-bold">Platform admin</h1>
      <form onSubmit={(e) => { e.preventDefault(); load(); }} className="flex gap-2">
        <input type="password" placeholder="Admin key" value={key} onChange={(e) => setKey(e.target.value)}
          className="flex-1 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm" />
        <button className="px-4 rounded-lg bg-white text-slate-950 text-xs font-bold">Open</button>
      </form>
      {error && <p className="text-xs text-rose-400">{error}</p>}
      {list?.length === 0 && <p className="text-sm text-slate-400">No restaurants yet.</p>}
      {list?.map((r) => (
        <div key={r.id} className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-sm">{r.name}</h2>
            <p className="text-xs text-slate-400">
              {r.email} · paid until {new Date(r.paid_until * 1000).toLocaleDateString("en-IN")} ·{" "}
              <span className={r.subscription_ok ? "text-emerald-400" : "text-rose-400"}>
                {r.subscription_ok ? "Active" : r.active ? "Expired" : "Suspended"}
              </span>
            </p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => update(r.id, { extend_days: 30 })} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-xs font-bold">+30 days</button>
            <button onClick={() => update(r.id, { active: !r.active })} className="px-3 py-1.5 rounded-lg bg-slate-700 text-xs font-bold">
              {r.active ? "Suspend" : "Resume"}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
