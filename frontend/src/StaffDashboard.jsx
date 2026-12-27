import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  QrCode,
  ClipboardList,
  Printer,
  UtensilsCrossed,
  Plus,
  Receipt,
  BarChart3,
  Bell,
  Users,
  ChevronRight,
  Star,
} from "lucide-react";

const API = `http://${window.location.hostname}:8000`;
const WS_BASE = `ws://${window.location.hostname}:8000`;

const KDS_COLUMNS = [
  { key: "waiting", title: "NEW", headerBg: "bg-amber-400 text-slate-950" },
  { key: "cooking", title: "COOKING", headerBg: "bg-orange-400 text-slate-950" },
  { key: "coming", title: "READY", headerBg: "bg-emerald-400 text-slate-950" },
];

const NEXT_STATUS = {
  waiting: { next: "cooking", label: "Slide to Cooking" },
  cooking: { next: "coming", label: "Slide to Ready" },
  coming: { next: "served", label: "Mark Served" },
};

function formatElapsed(createdTs, nowSec) {
  if (!createdTs) return "00:00";
  const diff = Math.max(0, Math.floor(nowSec - createdTs));
  const mins = String(Math.floor(diff / 60)).padStart(2, "0");
  const secs = String(diff % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export default function StaffDashboard() {
  const [orders, setOrders] = useState([]);
  const [menu, setMenu] = useState([]);
  const [bills, setBills] = useState([]);
  const [waiterCalls, setWaiterCalls] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [staffOnShift, setStaffOnShift] = useState(5);
  const [toast, setToast] = useState(null);
  const [tab, setTab] = useState("orders");
  const [tableCount, setTableCount] = useState(8);
  const [baseUrl, setBaseUrl] = useState(window.location.origin);
  const [nowSec, setNowSec] = useState(Date.now() / 1000);

  const [newItem, setNewItem] = useState({
    name: "",
    emoji: "🍽️",
    category: "Mains",
    price: "",
    is_veg: true,
    desc: "",
  });

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
  };

  const loadAnalytics = () => {
    fetch(`${API}/api/analytics`).then((r) => r.json()).then(setAnalytics);
  };

  useEffect(() => {
    const timer = setInterval(() => setNowSec(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetch(`${API}/api/orders`).then((r) => r.json()).then(setOrders);
    fetch(`${API}/api/menu`).then((r) => r.json()).then(setMenu);
    fetch(`${API}/api/bills`).then((r) => r.json()).then(setBills);
    fetch(`${API}/api/waiter-calls`).then((r) => r.json()).then(setWaiterCalls);
    fetch(`${API}/api/settings`)
      .then((r) => r.json())
      .then((s) => setStaffOnShift(s.staff_on_shift || 5));
    loadAnalytics();

    const ws = new WebSocket(`${WS_BASE}/ws/kitchen`);
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === "new_order") {
        setOrders((prev) => [data.order, ...prev]);
        showToast(`New Order #${data.order.id} from Table T${String(data.order.table_no).padStart(2, "0")}`);
        loadAnalytics();
      } else if (data.type === "order_update") {
        setOrders((prev) =>
          prev.map((o) => (o.id === data.order.id ? data.order : o))
        );
      } else if (data.type === "menu_update") {
        setMenu(data.menu);
      } else if (data.type === "bills_update") {
        setBills(data.bills);
        loadAnalytics();
      } else if (data.type === "waiter_call") {
        setWaiterCalls(data.calls);
        showToast(`Table T${String(data.table_no).padStart(2, "0")} is calling a waiter!`);
      } else if (data.type === "waiter_calls_update") {
        setWaiterCalls(data.calls);
      }
    };
    return () => ws.close();
  }, []);

  const changeStatus = async (orderId, status) => {
    await fetch(`${API}/api/orders/${orderId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
  };

  const toggleAvailability = async (itemId) => {
    await fetch(`${API}/api/menu/${itemId}/toggle`, { method: "PATCH" });
  };

  const dismissWaiterCall = async (tableNo) => {
    await fetch(`${API}/api/waiter-call/${tableNo}`, { method: "DELETE" });
  };

  const updateStaffCount = async (delta) => {
    const next = Math.max(1, staffOnShift + delta);
    setStaffOnShift(next);
    await fetch(`${API}/api/settings/staff`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ count: next }),
    });
  };

  const markPaid = async (tableNo, paymentMethod) => {
    await fetch(`${API}/api/bills/${tableNo}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payment_method: paymentMethod }),
    });
    fetch(`${API}/api/orders`).then((r) => r.json()).then(setOrders);
    loadAnalytics();
  };

  const handleAddMenuItem = async (e) => {
    e.preventDefault();
    if (!newItem.name || !newItem.price) return;
    await fetch(`${API}/api/menu`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...newItem, price: Number(newItem.price) }),
    });
    setNewItem({ name: "", emoji: "🍽️", category: "Mains", price: "", is_veg: true, desc: "" });
  };

  const activeOrders = orders.filter((o) => !o.paid);
  const busyTablesCount = new Set(activeOrders.map((o) => o.table_no)).size;
  const billAlertsCount = bills.filter((b) => b.bill_requested).length;
  const tables = Array.from({ length: Math.max(1, tableCount) }, (_, i) => i + 1);

  return (
    <div className="min-h-screen bg-slate-950 text-white p-5 print:bg-white print:text-black print:p-0">
      {/* LIVE NOTIFICATION TOAST */}
      {toast && (
        <div className="fixed top-5 right-5 z-50 bg-amber-400 text-slate-950 px-4 py-3 rounded-xl shadow-xl font-bold text-sm flex items-center gap-2 print:hidden">
          <Bell size={18} />
          {toast}
        </div>
      )}

      {/* HEADER & TABS */}
      <header className="flex flex-wrap justify-between items-center gap-4 mb-5 print:hidden">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            Kitchen display
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 ml-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              LIVE
            </span>
          </h1>
        </div>

        <div className="inline-flex bg-slate-900 p-1 rounded-xl border border-slate-800 flex-wrap gap-1">
          {[
            { id: "orders", label: "Kitchen", icon: ClipboardList },
            { id: "bills", label: "Bills", icon: Receipt, badge: billAlertsCount },
            { id: "menu", label: "Menu", icon: UtensilsCrossed },
            { id: "analytics", label: "Sales Report", icon: BarChart3 },
            { id: "qr", label: "QR Codes", icon: QrCode },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setTab(t.id);
                  if (t.id === "analytics") loadAnalytics();
                }}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                  tab === t.id
                    ? "bg-white text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <Icon size={14} />
                {t.label}
                {t.badge > 0 && (
                  <span className="bg-rose-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* OVERVIEW KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5 print:hidden">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-400 font-semibold uppercase">Today's Orders</p>
          <p className="text-2xl font-bold mt-1">{analytics?.today_orders_count ?? 0}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-400 font-semibold uppercase">Busy Tables</p>
          <p className="text-2xl font-bold text-amber-400 mt-1">{busyTablesCount}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-400 font-semibold uppercase">Items in Menu</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">{menu.length}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] text-slate-400 font-semibold uppercase flex items-center gap-1">
              <Users size={12} /> Staff on Shift
            </p>
            <p className="text-2xl font-bold mt-1">{staffOnShift}</p>
          </div>
          <div className="flex flex-col gap-1">
            <button
              onClick={() => updateStaffCount(1)}
              className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold"
            >
              +
            </button>
            <button
              onClick={() => updateStaffCount(-1)}
              className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold"
            >
              -
            </button>
          </div>
        </div>
      </div>

      {/* WAITER CALL BANNER */}
      {waiterCalls.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2 print:hidden">
          {waiterCalls.map((c) => (
            <div
              key={c.table_no}
              className="bg-amber-400 text-slate-950 px-4 py-2 rounded-xl flex items-center gap-3 text-xs font-bold shadow"
            >
              <Bell size={15} />
              <span>Table T{String(c.table_no).padStart(2, "0")} called waiter ({c.called_at})</span>
              <button
                onClick={() => dismissWaiterCall(c.table_no)}
                className="bg-slate-950 text-white px-2.5 py-1 rounded-lg text-[10px]"
              >
                Done
              </button>
            </div>
          ))}
        </div>
      )}

      {/* TAB 1: DARK RECEIPT-STYLE KITCHEN DISPLAY */}
      {tab === "orders" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 print:hidden">
          {KDS_COLUMNS.map((col) => {
            const colOrders = activeOrders.filter((o) => o.status === col.key);
            return (
              <div
                key={col.key}
                className="bg-slate-900/70 border border-slate-800 rounded-2xl overflow-hidden min-h-[420px]"
              >
                <div className={`${col.headerBg} px-4 py-2 font-black text-xs tracking-widest flex justify-between items-center`}>
                  <span>{col.title}</span>
                  <span>{colOrders.length}</span>
                </div>

                <div className="p-3 space-y-4">
                  {colOrders.length === 0 && (
                    <p className="text-xs text-slate-500 text-center py-12">No tickets</p>
                  )}
                  {colOrders.map((order) => {
                    const action = NEXT_STATUS[order.status];
                    return (
                      <div key={order.id} className="transition-all duration-300">
                        <div
                          className="bg-white text-slate-900 p-4 pb-6 shadow-md relative"
                          style={{
                            clipPath:
                              "polygon(0 0, 100% 0, 100% calc(100% - 10px), 95% 100%, 90% calc(100% - 10px), 85% 100%, 80% calc(100% - 10px), 75% 100%, 70% calc(100% - 10px), 65% 100%, 60% calc(100% - 10px), 55% 100%, 50% calc(100% - 10px), 45% 100%, 40% calc(100% - 10px), 35% 100%, 30% calc(100% - 10px), 25% 100%, 20% calc(100% - 10px), 15% 100%, 10% calc(100% - 10px), 5% 100%, 0 calc(100% - 10px))",
                          }}
                        >
                          <div className="flex justify-between items-center pb-2 mb-2 border-b border-dashed border-slate-300">
                            <span className="text-lg font-black">#{order.id}</span>
                            <span className="text-sm font-bold text-slate-600">
                              T{String(order.table_no).padStart(2, "0")}
                            </span>
                          </div>

                          <ul className="text-sm font-medium space-y-1 mb-3">
                            {order.items.map((item) => (
                              <li key={item.id}>
                                <span className="font-black">{item.qty}x</span> {item.emoji || ""} {item.name}
                              </li>
                            ))}
                          </ul>

                          {order.note && (
                            <p className="text-[11px] bg-amber-100 text-amber-900 px-2 py-1 rounded mb-2">
                              Note: {order.note}
                            </p>
                          )}

                          <div className="flex justify-between items-center pt-1">
                            <span className="text-xs font-mono text-slate-500">
                              {formatElapsed(order.created_ts, nowSec)}
                            </span>
                            {action && (
                              <button
                                onClick={() => changeStatus(order.id, action.next)}
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-[11px] font-bold transition"
                              >
                                {action.label}
                                <ChevronRight size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: BILLS */}
      {tab === "bills" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 print:hidden">
          {bills.length === 0 && (
            <div className="col-span-full bg-slate-900 rounded-2xl p-10 text-center text-slate-400 border border-slate-800">
              No open bills right now.
            </div>
          )}
          {bills.map((bill) => (
            <div
              key={bill.table_no}
              className={`bg-white text-slate-900 rounded-2xl p-5 shadow-md border-2 space-y-3 ${
                bill.bill_requested ? "border-amber-400" : "border-slate-200"
              }`}
            >
              <div className="flex justify-between items-center">
                <h2 className="text-lg font-black">Table T{String(bill.table_no).padStart(2, "0")}</h2>
                {bill.bill_requested ? (
                  <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2.5 py-1 rounded-full">
                    {bill.payment_method || "Requested"}
                  </span>
                ) : (
                  <span className="bg-slate-100 text-slate-600 text-[10px] font-semibold px-2.5 py-1 rounded-full">
                    Dining
                  </span>
                )}
              </div>

              <div className="text-xs text-slate-600 space-y-1 border-t border-b border-dashed border-slate-200 py-3">
                {bill.orders.flatMap((o) => o.items || []).map((it, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span>{it.qty}x {it.name}</span>
                    <span className="font-semibold">Rs. {(it.price * it.qty).toFixed(2)}</span>
                  </div>
                ))}
              </div>

              <div className="text-xs space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>Rs. {bill.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>GST (5%)</span>
                  <span>Rs. {bill.gst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-base font-black pt-1">
                  <span>Total Due</span>
                  <span>Rs. {bill.total.toFixed(2)}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  onClick={() => markPaid(bill.table_no, "Online QR")}
                  className="py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                >
                  Paid QR
                </button>
                <button
                  onClick={() => markPaid(bill.table_no, "Cash")}
                  className="py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold"
                >
                  Paid Cash
                </button>
                <button
                  onClick={() => markPaid(bill.table_no, "At Counter")}
                  className="py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[10px] font-bold"
                >
                  Counter
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: MENU MANAGER WITH TOGGLE SWITCH */}
      {tab === "menu" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 print:hidden">
          <form
            onSubmit={handleAddMenuItem}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="font-bold flex items-center gap-2 text-sm">
              <Plus size={16} /> Add New Dish
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Emoji"
                value={newItem.emoji}
                onChange={(e) => setNewItem({ ...newItem, emoji: e.target.value })}
                className="w-16 px-2 py-2 rounded-lg bg-slate-800 border border-slate-700 text-center text-lg"
              />
              <input
                type="text"
                placeholder="Dish name"
                value={newItem.name}
                onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
                className="flex-1 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newItem.category}
                onChange={(e) => setNewItem({ ...newItem, category: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
              >
                <option>Starters</option>
                <option>Mains</option>
                <option>Drinks</option>
                <option>Desserts</option>
              </select>
              <input
                type="number"
                placeholder="Price (INR)"
                value={newItem.price}
                onChange={(e) => setNewItem({ ...newItem, price: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                required
              />
            </div>
            <input
              type="text"
              placeholder="Short description"
              value={newItem.desc}
              onChange={(e) => setNewItem({ ...newItem, desc: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
            />
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={newItem.is_veg}
                onChange={(e) => setNewItem({ ...newItem, is_veg: e.target.checked })}
              />
              Vegetarian dish
            </label>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
            >
              Add to Menu
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-3 h-fit">
            {menu.map((item) => (
              <div
                key={item.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex justify-between items-center gap-3"
              >
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{item.emoji || "🍽️"}</span>
                  <div>
                    <h3 className="font-semibold text-sm">{item.name}</h3>
                    <p className="text-xs text-slate-400">
                      {item.category} - Rs. {item.price}
                    </p>
                  </div>
                </div>

                {/* TOGGLE SWITCH */}
                <button
                  onClick={() => toggleAvailability(item.id)}
                  className="flex items-center gap-2 shrink-0"
                >
                  <span className={`text-[10px] font-bold ${item.available ? "text-emerald-400" : "text-rose-400"}`}>
                    {item.available ? "IN STOCK" : "OUT"}
                  </span>
                  <div
                    className={`w-11 h-6 rounded-full p-0.5 transition ${
                      item.available ? "bg-emerald-500" : "bg-slate-700"
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow transform transition ${
                        item.available ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </div>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: DATA ANALYST SALES REPORT */}
      {tab === "analytics" && analytics && (
        <div className="space-y-5 print:hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Total Sales (Paid)</p>
              <p className="text-2xl font-bold text-emerald-400 mt-1">
                Rs. {analytics.total_revenue.toFixed(2)}
              </p>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Avg Order Value</p>
              <p className="text-2xl font-bold mt-1">Rs. {analytics.avg_order_value.toFixed(2)}</p>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Avg Meal Rating</p>
              <p className="text-2xl font-bold text-amber-400 mt-1 flex items-center gap-1">
                {analytics.avg_meal_rating || "-"} <Star size={18} className="fill-amber-400" />
              </p>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Avg Staff Rating</p>
              <p className="text-2xl font-bold text-amber-400 mt-1 flex items-center gap-1">
                {analytics.avg_staff_rating || "-"} <Star size={18} className="fill-amber-400" />
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* TOP SELLING DISHES */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold">Top Selling Dishes</h2>
              {analytics.top_items.length === 0 && (
                <p className="text-xs text-slate-500">No sales data yet.</p>
              )}
              {analytics.top_items.map((item) => {
                const maxQty = analytics.top_items[0]?.qty || 1;
                const pct = Math.round((item.qty / maxQty) * 100);
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span>{item.emoji} {item.name} ({item.qty} sold)</span>
                      <span className="font-bold text-emerald-400">Rs. {item.revenue.toFixed(0)}</span>
                    </div>
                    <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* PAYMENT SPLIT */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold">Payment Method Breakdown</h2>
              {Object.entries(analytics.payment_split).map(([method, amt]) => (
                <div key={method} className="flex justify-between items-center text-xs bg-slate-800/60 px-3 py-2.5 rounded-lg">
                  <span className="font-semibold">{method}</span>
                  <span className="font-bold text-emerald-400">Rs. {Number(amt).toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* RECENT REVIEWS */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold">Recent Customer Reviews ({analytics.reviews_count})</h2>
            {analytics.recent_reviews.length === 0 && (
              <p className="text-xs text-slate-500">No reviews submitted yet.</p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {analytics.recent_reviews.map((rev) => (
                <div key={rev.id} className="bg-slate-800/60 p-3 rounded-xl text-xs space-y-1">
                  <div className="flex justify-between font-bold">
                    <span>Table T{String(rev.table_no).padStart(2, "0")}</span>
                    <span className="text-amber-400">Meal {rev.meal_rating}/5 | Staff {rev.staff_rating}/5</span>
                  </div>
                  {rev.comment && <p className="text-slate-300">{rev.comment}</p>}
                  <p className="text-[10px] text-slate-500">{rev.created_at}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: PRINTABLE QR CODES */}
      {tab === "qr" && (
        <div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 mb-6 flex flex-wrap items-end gap-4 print:hidden">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Number of Tables
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={tableCount}
                onChange={(e) => setTableCount(Number(e.target.value))}
                className="w-24 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
              />
            </div>

            <div className="flex-1 min-w-[240px]">
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Base URL (use your MacBook Wi-Fi IP for phone scanning)
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value.replace(/\/$/, ""))}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
              />
            </div>

            <button
              onClick={() => window.print()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white text-slate-950 text-xs font-bold"
            >
              <Printer size={16} />
              Print / Save PDF
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 print:grid-cols-2 print:gap-6">
            {tables.map((num) => {
              const tableUrl = `${baseUrl}/menu?table=${num}`;
              return (
                <div
                  key={num}
                  className="bg-white text-slate-900 rounded-2xl p-6 shadow-sm border-2 border-slate-200 flex flex-col items-center text-center break-inside-avoid print:border-slate-800"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1">
                    Scan to Order
                  </p>
                  <h3 className="text-2xl font-black mb-4">Table T{String(num).padStart(2, "0")}</h3>
                  <div className="p-3 bg-white rounded-xl border border-slate-200 mb-4">
                    <QRCodeSVG value={tableUrl} size={140} level="M" />
                  </div>
                  <p className="text-[10px] text-slate-400 break-all print:hidden">{tableUrl}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}