import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, getToken, setToken } from "./api";
import Logo from "./Logo";

export default function AuthPage({ mode }) {
  const register = mode === "register";
  const navigate = useNavigate();
  const [form, setForm] = useState({ restaurant_name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (getToken()) return <Navigate to="/staff" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = register ? form : { email: form.email, password: form.password };
      const { token } = await api(`/api/auth/${mode}`, { method: "POST", body });
      setToken(token);
      navigate("/staff");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const field = (key, label, type, extra) => (
    <label className="block text-xs font-semibold text-slate-300">
      {label}
      <input
        type={type}
        required
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className="mt-1 w-full px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white"
        {...extra}
      />
    </label>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-5">
      <form onSubmit={submit} className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
        <div>
          <Link to="/"><Logo className="mb-4" /></Link>
          <h1 className="text-xl font-bold">{register ? "Register your restaurant" : "Restaurant login"}</h1>
          <p className="text-xs text-slate-400 mt-1">
            {register ? "QR menu, live kitchen screen and billing. Free trial." : "Open your kitchen dashboard."}
          </p>
        </div>
        {register && field("restaurant_name", "Restaurant name", "text", { minLength: 2, maxLength: 60 })}
        {field("email", "Email", "email")}
        {field("password", "Password", "password", register ? { minLength: 8 } : {})}
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <button disabled={busy} className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-sm font-bold disabled:opacity-60">
          {busy ? "Please wait..." : register ? "Create account" : "Log in"}
        </button>
        <p className="text-xs text-slate-400 text-center">
          {register ? "Already registered? " : "New restaurant? "}
          <Link to={register ? "/login" : "/register"} className="text-emerald-400 font-semibold">
            {register ? "Log in" : "Register"}
          </Link>
        </p>
        <p className="text-xs text-slate-500 text-center">
          <Link to="/faq">FAQ</Link> · <Link to="/contact">Contact</Link> · <Link to="/privacy">Privacy</Link> · <Link to="/terms">Terms</Link>
        </p>
      </form>
    </div>
  );
}
