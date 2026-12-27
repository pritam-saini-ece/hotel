import { Link } from "react-router-dom";
import { QrCode, ChefHat, Receipt, BarChart3, BellRing, UtensilsCrossed } from "lucide-react";
import SiteLayout from "./SiteLayout";

const FEATURES = [
  [QrCode, "QR code for every table", "Print once. Customers scan and order from their own phone, with no app to install."],
  [ChefHat, "Live kitchen screen", "New orders appear instantly and move from New to Cooking to Ready."],
  [UtensilsCrossed, "Menu in your control", "Change prices or mark a dish out of stock and customers see it at once."],
  [Receipt, "Bills and UPI", "Itemised bill with GST if you charge it, and a UPI QR that pays you directly."],
  [BellRing, "Call waiter", "Customers call staff with one tap."],
  [BarChart3, "Sales report", "Today's sales, top dishes, payment methods and customer reviews."],
];

const STEPS = [
  ["Register", "Create your restaurant account and add your menu."],
  ["Print QR codes", "Choose the number of tables, print, and place one on each."],
  ["Take orders", "Open the dashboard in the kitchen and start serving."],
];

export default function HomePage() {
  return (
    <SiteLayout>
      <section className="max-w-3xl mx-auto px-4 py-16 text-center">
        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight">
          Your customers scan. <span className="text-emerald-600">Your kitchen gets the order.</span>
        </h1>
        <p className="mt-4 text-lg text-slate-600">
          QR menu, table ordering, billing and sales report for restaurants, cafés and dhabas.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/register" className="px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold">Start 14-day free trial</Link>
          <Link to="/faq" className="px-6 py-3 rounded-xl border border-slate-300 font-bold">Read FAQ</Link>
        </div>
      </section>

      <section className="bg-slate-50 border-y border-slate-200">
        <div className="max-w-5xl mx-auto px-4 py-12">
          <h2 className="text-2xl font-extrabold text-center mb-8">What you get</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map(([Icon, title, text]) => (
              <div key={title} className="bg-white border border-slate-200 rounded-2xl p-5">
                <Icon className="text-emerald-600" size={26} />
                <h3 className="font-bold mt-3">{title}</h3>
                <p className="text-sm text-slate-600 mt-1">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-4 py-12">
        <h2 className="text-2xl font-extrabold text-center mb-8">How it works</h2>
        <ol className="grid sm:grid-cols-3 gap-6">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="text-center">
              <span className="inline-flex w-10 h-10 items-center justify-center rounded-full bg-slate-950 text-white font-bold">{i + 1}</span>
              <h3 className="font-bold mt-3">{title}</h3>
              <p className="text-sm text-slate-600 mt-1">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </SiteLayout>
  );
}
