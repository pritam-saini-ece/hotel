import { useState } from "react";

const input = "mt-1 w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white";

export default function SettingsTab({ restaurant, onSave }) {
  const [form, setForm] = useState({
    name: restaurant.name,
    upi_id: restaurant.upi_id,
    google_review_url: restaurant.google_review_url,
    gst_rate: restaurant.gst_rate,
  });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); onSave({ ...form, gst_rate: Number(form.gst_rate) }); }}
      className="max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 print:hidden"
    >
      <h2 className="font-bold text-sm">Restaurant settings</h2>
      <label className="block text-xs text-slate-300">Restaurant name
        <input className={input} value={form.name} onChange={set("name")} required minLength={2} />
      </label>
      <label className="block text-xs text-slate-300">UPI ID for payments (leave empty to hide online payment)
        <input className={input} value={form.upi_id} onChange={set("upi_id")} placeholder="yourname@okbank" />
      </label>
      <label className="block text-xs text-slate-300">Google review link (optional)
        <input className={input} value={form.google_review_url} onChange={set("google_review_url")} placeholder="https://..." />
      </label>
      <label className="block text-xs text-slate-300">GST added to the bill
        <select className={input} value={form.gst_rate} onChange={set("gst_rate")}>
          <option value={0}>No GST (not registered or composition scheme)</option>
          <option value={5}>5%</option>
          <option value={18}>18%</option>
        </select>
      </label>
      <button className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold">Save settings</button>
    </form>
  );
}
