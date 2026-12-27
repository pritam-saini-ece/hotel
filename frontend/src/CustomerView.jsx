import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  ShoppingBag,
  Plus,
  Minus,
  CheckCircle2,
  Clock,
  Flame,
  Utensils,
  Receipt,
  Bell,
  Star,
  ExternalLink,
} from "lucide-react";

const API = `http://${window.location.hostname}:8000`;
const WS_BASE = `ws://${window.location.hostname}:8000`;
const GOOGLE_REVIEW_URL = "https://search.google.com/local/writereview?placeid=YOUR_PLACE_ID";
const UPI_QR_VALUE = "upi://pay?pa=restaurant@upi&pn=SmartQRRestaurant&cu=INR";

const STATUS_STEPS = [
  { key: "waiting", label: "New", icon: Clock },
  { key: "cooking", label: "Cooking", icon: Flame },
  { key: "coming", label: "Ready", icon: Utensils },
  { key: "served", label: "Served", icon: CheckCircle2 },
];

export default function CustomerView() {
  const [params] = useSearchParams();
  const tableNo = Number(params.get("table") || 1);

  const [menu, setMenu] = useState([]);
  const [category, setCategory] = useState("All");
  const [cart, setCart] = useState({});
  const [note, setNote] = useState("");
  const [activeOrders, setActiveOrders] = useState([]);
  const [billRequested, setBillRequested] = useState(false);
  const [paymentChoice, setPaymentChoice] = useState("Online QR");
  const [showReview, setShowReview] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [mealRating, setMealRating] = useState(5);
  const [staffRating, setStaffRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [waiterAlertSent, setWaiterAlertSent] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [requestingBill, setRequestingBill] = useState(false);

  const loadTableData = () => {
    fetch(`${API}/api/orders`)
      .then((r) => r.json())
      .then((all) =>
        setActiveOrders(all.filter((o) => o.table_no === tableNo && !o.paid))
      );
    fetch(`${API}/api/bills`)
      .then((r) => r.json())
      .then((bills) => {
        const myBill = bills.find((b) => b.table_no === tableNo);
        if (myBill && myBill.bill_requested) {
          setBillRequested(true);
          if (myBill.payment_method) setPaymentChoice(myBill.payment_method);
        } else {
          setBillRequested(false);
        }
      });
  };

  useEffect(() => {
    fetch(`${API}/api/menu`).then((r) => r.json()).then(setMenu);
    loadTableData();
  }, [tableNo]);

  useEffect(() => {
    const ws = new WebSocket(`${WS_BASE}/ws/table/${tableNo}`);
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === "order_update") {
        setShowReview(false);
        setReviewSubmitted(false);
        setActiveOrders((prev) => {
          const exists = prev.find((o) => o.id === data.order.id);
          if (exists) {
            return prev.map((o) => (o.id === data.order.id ? data.order : o));
          }
          return [data.order, ...prev];
        });
      } else if (data.type === "menu_update") {
        setMenu(data.menu);
      } else if (data.type === "bill_requested") {
        setBillRequested(true);
        if (data.payment_method) setPaymentChoice(data.payment_method);
      } else if (data.type === "bill_paid") {
        setActiveOrders([]);
        setBillRequested(false);
        setShowReview(true);
      }
    };
    return () => ws.close();
  }, [tableNo]);

  const categories = ["All", ...new Set(menu.map((m) => m.category))];
  const filteredMenu =
    category === "All" ? menu : menu.filter((m) => m.category === category);

  const updateQty = (item, delta) => {
    setCart((prev) => {
      const nextQty = (prev[item.id]?.qty || 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      }
      return { ...prev, [item.id]: { ...item, qty: nextQty } };
    });
  };

  const cartItems = Object.values(cart);
  const cartTotal = cartItems.reduce((sum, i) => sum + i.price * i.qty, 0);

  const allUnpaidItems = activeOrders.flatMap((o) => o.items || []);
  const subtotal = activeOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
  const cgst = Math.round(subtotal * 0.025 * 100) / 100;
  const sgst = Math.round(subtotal * 0.025 * 100) / 100;
  const grandTotal = Math.round((subtotal + cgst + sgst) * 100) / 100;

  const placeOrder = async () => {
    if (cartItems.length === 0) return;
    setPlacing(true);
    try {
      await fetch(`${API}/api/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          table_no: tableNo,
          items: cartItems.map(({ id, name, emoji, price, qty }) => ({
            id,
            name,
            emoji: emoji || "🍽️",
            price,
            qty,
          })),
          note,
        }),
      });
      setCart({});
      setNote("");
      setShowReview(false);
    } finally {
      setPlacing(false);
    }
  };

  const handleCallWaiter = async () => {
    await fetch(`${API}/api/waiter-call/${tableNo}`, { method: "POST" });
    setWaiterAlertSent(true);
    setTimeout(() => setWaiterAlertSent(false), 6000);
  };

  const requestBill = async () => {
    setRequestingBill(true);
    try {
      await fetch(`${API}/api/bills/${tableNo}/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payment_method: paymentChoice }),
      });
      setBillRequested(true);
    } finally {
      setRequestingBill(false);
    }
  };

  const submitReview = async (e) => {
    e.preventDefault();
    await fetch(`${API}/api/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        table_no: tableNo,
        meal_rating: mealRating,
        staff_rating: staffRating,
        comment: reviewComment,
      }),
    });
    setReviewSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-36">
      <header className="sticky top-0 z-10 bg-slate-950 text-white px-4 py-3.5 shadow">
        <div className="max-w-lg mx-auto flex justify-between items-center">
          <div>
            <h1 className="text-lg font-bold">Digital Menu</h1>
            <p className="text-xs text-slate-400">Table #{String(tableNo).padStart(2, "0")}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCallWaiter}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                waiterAlertSent
                  ? "bg-amber-500 text-slate-950"
                  : "bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700"
              }`}
              title="Call Waiter"
            >
              <Bell size={14} />
              {waiterAlertSent ? "Coming!" : "Waiter"}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-4 space-y-5">
        {/* POST-MEAL REVIEW CARD */}
        {showReview && (
          <section className="bg-white rounded-2xl p-5 shadow-sm border border-emerald-200 space-y-4">
            <div className="text-center">
              <p className="text-2xl mb-1">🎉</p>
              <h2 className="text-base font-bold text-slate-900">
                Payment Received! Thank You!
              </h2>
              <p className="text-xs text-slate-500">How was your meal and service today?</p>
            </div>

            {reviewSubmitted ? (
              <div className="bg-emerald-50 text-emerald-800 text-xs font-semibold p-3 rounded-xl text-center">
                Thanks for your feedback!
              </div>
            ) : (
              <form onSubmit={submitReview} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Meal Quality
                  </label>
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        type="button"
                        key={n}
                        onClick={() => setMealRating(n)}
                        className="p-1"
                      >
                        <Star
                          size={22}
                          className={
                            n <= mealRating
                              ? "fill-amber-400 text-amber-400"
                              : "text-slate-300"
                          }
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Staff Behaviour
                  </label>
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        type="button"
                        key={n}
                        onClick={() => setStaffRating(n)}
                        className="p-1"
                      >
                        <Star
                          size={22}
                          className={
                            n <= staffRating
                              ? "fill-amber-400 text-amber-400"
                              : "text-slate-300"
                          }
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={2}
                  placeholder="Share a quick note about your experience..."
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200"
                />

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                >
                  Submit Review
                </button>
              </form>
            )}

            <a
              href={GOOGLE_REVIEW_URL}
              target="_blank"
              rel="noreferrer"
              className="w-full py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2"
            >
              <ExternalLink size={14} />
              Review Us on Google
            </a>
          </section>
        )}

        {/* LIVE ORDERS & ITEMIZED BILL */}
        {activeOrders.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Live Order Status
            </h2>
            {activeOrders.map((order) => {
              const currentIdx = STATUS_STEPS.findIndex((s) => s.key === order.status);
              return (
                <div key={order.id} className="bg-white rounded-xl p-4 shadow-sm border border-slate-200">
                  <div className="flex justify-between text-xs text-slate-500 mb-3">
                    <span className="font-bold text-slate-900">#{order.id}</span>
                    <span>{order.created_at}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 mb-2">
                    {STATUS_STEPS.map((step, idx) => {
                      const Icon = step.icon;
                      const active = idx <= currentIdx;
                      return (
                        <div key={step.key} className="flex flex-col items-center gap-1">
                          <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center ${
                              active ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-400"
                            }`}
                          >
                            <Icon size={15} />
                          </div>
                          <span
                            className={`text-[10px] font-semibold ${
                              active ? "text-emerald-700" : "text-slate-400"
                            }`}
                          >
                            {step.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* ITEMIZED BILL CARD */}
            <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Receipt size={16} />
                  Your Bill
                </div>
                <span className="text-[11px] text-slate-500">
                  Table #{String(tableNo).padStart(2, "0")}
                </span>
              </div>

              <div className="text-xs text-slate-700 space-y-1.5 py-2 border-t border-b border-dashed border-slate-200">
                {allUnpaidItems.map((it, i) => (
                  <div key={`${it.id}-${i}`} className="flex justify-between">
                    <span>
                      {it.qty}x {it.emoji || "🍽️"} {it.name}
                    </span>
                    <span className="font-medium">
                      Rs. {(it.price * it.qty).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="text-xs text-slate-600 space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>Rs. {subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>CGST (2.5%)</span>
                  <span>Rs. {cgst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>SGST (2.5%)</span>
                  <span>Rs. {sgst.toFixed(2)}</span>
                </div>
              </div>

              <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
                <span>Total to Pay</span>
                <span>Rs. {grandTotal.toFixed(2)}</span>
              </div>

              {/* PAYMENT METHOD SELECTOR */}
              <div className="pt-1 space-y-2">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Choose Payment Method
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {["Online QR", "Cash", "At Counter"].map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentChoice(method)}
                      className={`py-2 px-1 rounded-lg text-[11px] font-semibold border transition ${
                        paymentChoice === method
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-slate-50 text-slate-700 border-slate-200"
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>

                {paymentChoice === "Online QR" && (
                  <div className="flex flex-col items-center bg-slate-50 rounded-xl p-3 border border-slate-200">
                    <QRCodeSVG value={`${UPI_QR_VALUE}&am=${grandTotal}`} size={110} />
                    <p className="text-[10px] text-slate-500 mt-1.5">
                      Scan with GPay / PhonePe / Paytm (Rs. {grandTotal.toFixed(2)})
                    </p>
                  </div>
                )}
              </div>

              {billRequested ? (
                <div className="py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold text-center">
                  Bill Requested ({paymentChoice}) — Staff is on the way
                </div>
              ) : (
                <button
                  onClick={requestBill}
                  disabled={requestingBill}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  {requestingBill ? "Notifying Staff..." : `Request Bill (${paymentChoice})`}
                </button>
              )}
            </div>
          </section>
        )}

        {/* CATEGORY TABS */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                category === cat
                  ? "bg-slate-950 text-white"
                  : "bg-white text-slate-600 border border-slate-200"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* DISH LIST WITH EMOJIS & + BUTTON */}
        <section className="space-y-3">
          {filteredMenu.map((item) => {
            const qty = cart[item.id]?.qty || 0;
            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl p-3.5 shadow-sm border border-slate-200 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-xl bg-slate-100 flex items-center justify-center text-3xl shrink-0">
                    {item.emoji || "🍽️"}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          item.is_veg ? "bg-emerald-600" : "bg-rose-600"
                        }`}
                      />
                      <h3 className="font-semibold text-sm text-slate-900 truncate">
                        {item.name}
                      </h3>
                    </div>
                    <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                      {item.desc}
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-1">
                      Rs. {item.price}
                    </p>
                  </div>
                </div>

                {!item.available ? (
                  <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-400 text-[10px] font-semibold shrink-0">
                    Out
                  </span>
                ) : qty === 0 ? (
                  <button
                    onClick={() => updateQty(item, 1)}
                    aria-label="Add dish"
                    className="w-9 h-9 rounded-full bg-slate-950 hover:bg-slate-800 text-white flex items-center justify-center shrink-0 shadow-sm"
                  >
                    <Plus size={18} />
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 bg-slate-100 rounded-full px-1.5 py-1 shrink-0">
                    <button
                      onClick={() => updateQty(item, -1)}
                      className="w-6 h-6 rounded-full bg-white flex items-center justify-center shadow-sm"
                    >
                      <Minus size={13} />
                    </button>
                    <span className="text-xs font-bold w-4 text-center">{qty}</span>
                    <button
                      onClick={() => updateQty(item, 1)}
                      className="w-6 h-6 rounded-full bg-slate-950 text-white flex items-center justify-center"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </main>

      {cartItems.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 p-4 shadow-lg">
          <div className="max-w-lg mx-auto space-y-2">
            <input
              type="text"
              placeholder="Kitchen note (e.g., less spicy, no onions)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            <button
              onClick={placeOrder}
              disabled={placing}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 rounded-xl flex items-center justify-center gap-2 text-sm"
            >
              <ShoppingBag size={18} />
              {placing ? "Sending..." : `Place Order - Rs. ${cartTotal}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}