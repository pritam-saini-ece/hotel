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
  Settings,
  LogOut,
} from "lucide-react";
import { Navigate, useNavigate } from "react-router-dom";
import { api, getToken, setToken, useLiveSocket } from "./api";
import SettingsTab from "./SettingsTab";
import Logo from "./Logo";
import { BRAND } from "./brand";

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

const EMPTY_DISH = { name: "", emoji: "🍽️", category: "Mains", price: "", is_veg: true, desc: "" };

export default function StaffDashboard() {
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [toast, setToast] = useState(null);
  const [tab, setTab] = useState("orders");
  const [tableCount, setTableCount] = useState("");
  const [nowSec, setNowSec] = useState(Date.now() / 1000);
  const [newItem, setNewItem] = useState(EMPTY_DISH);
  const [editingId, setEditingId] = useState(null);
  const token = getToken();

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
  };

  const logout = () => {
    setToken("");
    navigate("/login");
  };

  const fail = (e) => (e.status === 401 ? logout() : showToast(e.message));
  const load = () => api("/api/staff/state").then(setState).catch(fail);
  const loadAnalytics = () => api("/api/staff/analytics").then(setAnalytics).catch(fail);

  useEffect(() => {
    const timer = setInterval(() => setNowSec(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (token) load();
  }, [token]);

  const online = useLiveSocket(token ? "/ws/staff" : null, (msg) => {
    const table = `T${String(msg.table_no).padStart(2, "0")}`;
    if (msg.type === "new_order") showToast(`New Order #${msg.number} from Table ${table}`);
    if (msg.type === "waiter_call") showToast(`Table ${table} is calling a waiter!`);
    load();
    if (tab === "analytics") loadAnalytics();
  }, token);

  if (!token) return <Navigate to="/login" replace />;
  if (!state) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center text-sm">
        {toast || "Loading dashboard..."}
      </div>
    );
  }

  const { restaurant, menu, tables, orders: activeOrders, bills, waiter_calls: waiterCalls } = state;

  const act = async (path, method, body) => {
    try {
      await api(`/api/staff${path}`, { method, body });
      await load();
      return true;
    } catch (e) {
      fail(e);
      load();
      return false;
    }
  };

  const changeStatus = (orderId, status) => act(`/orders/${orderId}/status`, "PATCH", { status });
  const toggleAvailability = (itemId) => act(`/menu/${itemId}/toggle`, "PATCH");
  const dismissWaiterCall = (tableNo) => act(`/waiter-calls/${tableNo}`, "DELETE");
  const markPaid = (bill, method) =>
    window.confirm(`Money received? Mark Rs. ${bill.total.toFixed(2)} from table ${bill.table_no} as paid (${method}).`) &&
    act(`/bills/${bill.table_no}/pay`, "POST", { payment_method: method, order_ids: bill.orders.map((o) => o.id) });

  const resetDishForm = () => {
    setNewItem(EMPTY_DISH);
    setEditingId(null);
  };

  const handleSaveDish = async (e) => {
    e.preventDefault();
    const body = { ...newItem, price: Number(newItem.price) };
    const ok = editingId ? await act(`/menu/${editingId}`, "PUT", body) : await act("/menu", "POST", body);
    if (ok) resetDishForm();
  };

  const startEdit = ({ name, emoji, category, price, is_veg, desc, id }) => {
    setNewItem({ name, emoji, category, price, is_veg, desc });
    setEditingId(id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const deleteDish = (item) => {
    if (!window.confirm(`Delete ${item.name}?`)) return;
    if (editingId === item.id) resetDishForm();
    act(`/menu/${item.id}`, "DELETE");
  };

  const saveTableCount = async () => {
    if (await act("/tables", "PUT", { count: Number(tableCount) })) setTableCount("");
  };

  const resetQr = (num) =>
    window.confirm(`Make a new QR for table ${num}? The old printed QR will stop working.`) &&
    act(`/tables/${num}/reset-qr`, "POST");

  const busyTablesCount = new Set(activeOrders.map((o) => o.table_no)).size;
  const billAlertsCount = bills.filter((b) => b.bill_requested).length;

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
            <Logo showName={false} />
            {restaurant.name}
            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ml-2 ${online ? "text-emerald-400" : "text-rose-400"}`}>
              <span className={`w-2 h-2 rounded-full animate-pulse ${online ? "bg-emerald-400" : "bg-rose-400"}`} />
              {online ? "LIVE" : "OFFLINE - reconnecting"}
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
            { id: "settings", label: "Settings", icon: Settings },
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
          <button onClick={logout} className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-400 hover:text-white">
            <LogOut size={14} /> Log out
          </button>
          <a href="/faq" target="_blank" rel="noreferrer" className="px-3 py-2 text-xs font-semibold text-slate-400 hover:text-white">Help</a>
        </div>
      </header>

      {!restaurant.subscription_ok && (
        <div className="mb-5 bg-rose-500/20 border border-rose-500 rounded-xl p-3 text-sm print:hidden">
          Your trial or subscription has ended, so customers cannot place new orders. Please contact support to renew.
        </div>
      )}

      {/* OVERVIEW KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5 print:hidden">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-400 font-semibold uppercase">Today's Orders</p>
          <p className="text-2xl font-bold mt-1">{state.today_orders_count}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-400 font-semibold uppercase">Busy Tables</p>
          <p className="text-2xl font-bold text-amber-400 mt-1">{busyTablesCount}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-400 font-semibold uppercase">Items in Menu</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">{menu.length}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-[11px] text-slate-400 font-semibold uppercase flex items-center gap-1">
            <Users size={12} /> Bills Requested
          </p>
          <p className="text-2xl font-bold mt-1">{billAlertsCount}</p>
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
                            <span className="text-lg font-black">#{order.number}</span>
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
                  <span>GST ({restaurant.gst_rate}%)</span>
                  <span>Rs. {bill.gst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-base font-black pt-1">
                  <span>Total Due</span>
                  <span>Rs. {bill.total.toFixed(2)}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  onClick={() => markPaid(bill, "Online QR")}
                  className="py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                >
                  Paid QR
                </button>
                <button
                  onClick={() => markPaid(bill, "Cash")}
                  className="py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold"
                >
                  Paid Cash
                </button>
                <button
                  onClick={() => markPaid(bill, "At Counter")}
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
            onSubmit={handleSaveDish}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="font-bold flex items-center gap-2 text-sm">
              <Plus size={16} /> {editingId ? "Edit Dish" : "Add New Dish"}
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
              <input
                list="categories"
                placeholder="Category"
                value={newItem.category}
                onChange={(e) => setNewItem({ ...newItem, category: e.target.value })}
                className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs"
                required
              />
              <datalist id="categories">
                {[...new Set(["Starters", "Mains", "Drinks", "Desserts", ...menu.map((m) => m.category)])].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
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
              {editingId ? "Save Changes" : "Add to Menu"}
            </button>
            {editingId && (
              <button type="button" onClick={resetDishForm} className="w-full text-xs text-slate-400">Cancel</button>
            )}
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-3 h-fit">
            {menu.length === 0 && (
              <div className="md:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-400 space-y-3">
                <p>Your menu is empty. Add your dishes, or start with a sample menu and edit it.</p>
                <button onClick={() => act("/menu/sample", "POST")} className="px-4 py-2 rounded-lg bg-white text-slate-950 text-xs font-bold">
                  Load sample menu
                </button>
              </div>
            )}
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
                    <div className="flex gap-3 mt-1 text-[11px] font-semibold">
                      <button onClick={() => startEdit(item)} className="text-sky-400">Edit</button>
                      <button onClick={() => deleteDish(item)} className="text-rose-400">Delete</button>
                    </div>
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
              <p className="text-[11px] text-slate-400 font-semibold uppercase">Avg Bill Value</p>
              <p className="text-2xl font-bold mt-1">Rs. {analytics.avg_bill_value.toFixed(2)}</p>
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
            <div className="flex items-end gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  Number of Tables
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={tableCount === "" ? tables.length : tableCount}
                  onChange={(e) => setTableCount(e.target.value)}
                  className="w-24 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"
                />
              </div>
              <button onClick={saveTableCount} disabled={tableCount === ""} className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold disabled:opacity-40">
                Save
              </button>
            </div>
            <p className="flex-1 min-w-[200px] text-[11px] text-slate-400">
              QR links use this address: {window.location.origin}. Open the dashboard on your live website before printing.
            </p>

            <button
              onClick={() => window.print()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white text-slate-950 text-xs font-bold"
            >
              <Printer size={16} />
              Print / Save PDF
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 print:grid-cols-2 print:gap-6">
            {tables.map(({ number: num, token: qrToken }) => {
              const tableUrl = `${window.location.origin}/r/${restaurant.slug}/t/${qrToken}`;
              return (
                <div
                  key={num}
                  className="bg-white text-slate-900 rounded-2xl p-6 shadow-sm border-2 border-slate-200 flex flex-col items-center text-center break-inside-avoid print:border-slate-800"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1">
                    Scan to Order · {restaurant.name}
                  </p>
                  <h3 className="text-2xl font-black mb-4">Table T{String(num).padStart(2, "0")}</h3>
                  <div className="p-3 bg-white rounded-xl border border-slate-200 mb-4">
                    <QRCodeSVG value={tableUrl} size={140} level="M" />
                  </div>
                  <p className="text-[10px] text-slate-400 break-all print:hidden">{tableUrl}</p>
                  <button onClick={() => resetQr(num)} className="mt-2 text-[10px] font-semibold text-rose-600 print:hidden">New QR</button>
                  <p className="mt-2 text-[9px] text-slate-400">Powered by {BRAND.name}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "settings" && <SettingsTab restaurant={restaurant} onSave={async (body) => (await act("/settings", "PUT", body)) && showToast("Settings saved")} />}
    </div>
  );
}