import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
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
import { api, useLiveSocket } from "./api";
import Logo from "./Logo";


const STATUS_STEPS = [
  { key: "waiting", label: "New", icon: Clock },
  { key: "cooking", label: "Cooking", icon: Flame },
  { key: "coming", label: "Ready", icon: Utensils },
  { key: "served", label: "Served", icon: CheckCircle2 },
];

export default function CustomerView() {
  const { slug, token } = useParams();
  const base = `/api/public/${slug}/${token}`;

  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("All");
  const [cart, setCart] = useState({});
  const [note, setNote] = useState("");
  const [chosenPayment, setPaymentChoice] = useState("Online QR");
  const [showReview, setShowReview] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [mealRating, setMealRating] = useState(5);
  const [staffRating, setStaffRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [waiterAlertSent, setWaiterAlertSent] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [requestingBill, setRequestingBill] = useState(false);

  const load = () =>
    api(base)
      .then((d) => {
        setData(d);
        setError((prev) => (prev.startsWith("No connection") ? "" : prev));
        if (d.bill?.payment_method) setPaymentChoice(d.bill.payment_method);
      })
      .catch((e) => setError(e.message));

  useEffect(() => {
    load();
  }, [base]);

  const online = useLiveSocket(`/ws/table/${slug}/${token}`, (msg) => {
    if (msg.type === "bill_paid") {
      setShowReview(true);
      setReviewSubmitted(false);
    }
    load();
  });

  const menu = data?.menu || [];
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
      return { ...prev, [item.id]: Math.min(nextQty, 50) };
    });
  };

  if (!data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-center text-sm text-slate-600">
        {error || "Loading menu..."}
      </div>
    );
  }

  const { restaurant, bill, table_no: tableNo } = data;
  const activeOrders = bill?.orders || [];
  // Always use the latest price and availability from the server.
  const cartItems = Object.entries(cart)
    .map(([id, qty]) => ({ ...menu.find((m) => m.id === Number(id)), qty }))
    .filter((i) => i.available);
  const cartTotal = cartItems.reduce((sum, i) => sum + i.price * i.qty, 0);

  const allUnpaidItems = activeOrders.flatMap((o) => o.items);
  const subtotal = bill?.subtotal || 0;
  const gst = bill?.gst || 0;
  const grandTotal = bill?.total || 0;
  const billRequested = Boolean(bill?.bill_requested);
  const methods = restaurant.upi_id ? ["Online QR", "Cash", "At Counter"] : ["Cash", "At Counter"];
  const paymentChoice = methods.includes(chosenPayment) ? chosenPayment : "Cash";
  const upiLink = `upi://pay?pa=${restaurant.upi_id}&pn=${encodeURIComponent(restaurant.name)}&am=${grandTotal.toFixed(2)}&cu=INR`;

  const send = async (path, body) => {
    setError("");
    try {
      await api(base + path, { method: "POST", body });
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      load();
    }
  };

  const placeOrder = async () => {
    setPlacing(true);
    const items = cartItems.map(({ id, qty }) => ({ id, qty }));
    if (await send("/orders", { items, note })) {
      setCart({});
      setNote("");
      setShowReview(false);
    }
    setPlacing(false);
  };

  const handleCallWaiter = async () => {
    if (await send("/call-waiter")) {
      setWaiterAlertSent(true);
      setTimeout(() => setWaiterAlertSent(false), 6000);
    }
  };

  const requestBill = async () => {
    setRequestingBill(true);
    await send("/request-bill", { payment_method: paymentChoice });
    setRequestingBill(false);
  };

  const submitReview = async (e) => {
    e.preventDefault();
    const body = { meal_rating: mealRating, staff_rating: staffRating, comment: reviewComment };
    if (await send("/reviews", body)) setReviewSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-36">
      <header className="sticky top-0 z-10 bg-slate-950 text-white px-4 py-3.5 shadow">
        <div className="max-w-lg mx-auto flex justify-between items-center">
          <div>
            <h1 className="text-lg font-bold">{restaurant.name}</h1>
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
        {!online && (
          <p className="text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3">Reconnecting...</p>
        )}
        {error && (
          <p role="alert" className="text-xs bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3">{error}</p>
        )}
        {!restaurant.accepting_orders && (
          <p className="text-xs bg-slate-100 text-slate-700 rounded-xl p-3">Online ordering is unavailable right now. Please order with the staff.</p>
        )}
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

            {restaurant.google_review_url && <a
              href={restaurant.google_review_url}
              target="_blank"
              rel="noreferrer"
              className="w-full py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2"
            >
              <ExternalLink size={14} />
              Review Us on Google
            </a>}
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
                    <span className="font-bold text-slate-900">Order #{order.number}</span>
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
                {gst > 0 && ["CGST", "SGST"].map((label, i) => {
                  const half = Math.round(gst * 50) / 100;
                  return (
                    <div key={label} className="flex justify-between">
                      <span>{label} ({restaurant.gst_rate / 2}%)</span>
                      <span>Rs. {(i === 0 ? half : gst - half).toFixed(2)}</span>
                    </div>
                  );
                })}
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
                  {methods.map((method) => (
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
                    <QRCodeSVG value={upiLink} size={110} />
                    <a href={upiLink} className="mt-2 px-4 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold">Open UPI app</a>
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

                {!item.available || !restaurant.accepting_orders ? (
                  <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-400 text-[10px] font-semibold shrink-0">
                    {item.available ? "Unavailable" : "Out"}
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
        <footer className="flex justify-center items-center gap-1.5 pt-4 text-[11px] text-slate-400">
          Powered by <Logo size={16} />
        </footer>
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