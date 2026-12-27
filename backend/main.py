"""QR menu and table ordering, multi-restaurant (SaaS)."""
import asyncio
import re
import secrets
import time
import uuid
from contextlib import asynccontextmanager
from typing import List, Literal

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

import core
from core import (current_restaurant, db, local_time, notify_all_tables, notify_staff,
                  notify_table, rate_limit, require_admin, rooms, subscription_ok, today_str)
from sample_menu import SAMPLE_MENU

PaymentMethod = Literal["Online QR", "Cash", "At Counter"]
NO_ID = {"_id": 0}


@asynccontextmanager
async def lifespan(app: FastAPI):
    if len(core.SECRET_KEY) < 32:
        raise RuntimeError("Set SECRET_KEY (32+ random characters) in backend/.env")
    core.connect_db()
    await db().restaurants.create_index("id", unique=True)
    await db().restaurants.create_index("email", unique=True)
    await db().restaurants.create_index("slug", unique=True)
    await db().tables.create_index([("restaurant_id", 1), ("number", 1)], unique=True)
    await db().menu.create_index([("restaurant_id", 1), ("id", 1)], unique=True)
    await db().orders.create_index([("restaurant_id", 1), ("paid", 1), ("table_no", 1)])
    yield
    if core.store.client:
        await core.store.client.close()


app = FastAPI(lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=core.ALLOWED_ORIGINS, allow_methods=["*"], allow_headers=["*"])


# ---------- Request models ----------
class RegisterBody(BaseModel):
    restaurant_name: str = Field(min_length=2, max_length=60)
    email: str = Field(max_length=120)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def check_email(cls, v):
        v = v.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", v):
            raise ValueError("Enter a valid email")
        return v


class LoginBody(BaseModel):
    email: str = Field(max_length=120)
    password: str = Field(max_length=128)


class SettingsBody(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    upi_id: str = Field("", max_length=80)
    google_review_url: str = Field("", max_length=300)
    gst_rate: Literal[0, 5, 18] = 0

    @field_validator("upi_id")
    @classmethod
    def check_upi(cls, v):
        v = v.strip()
        if v and not re.fullmatch(r"[\w.\-]{2,}@[A-Za-z][\w.\-]+", v):
            raise ValueError("UPI ID looks like name@bank")
        return v

    @field_validator("google_review_url")
    @classmethod
    def check_url(cls, v):
        v = v.strip()
        if v and not v.startswith("https://"):
            raise ValueError("Link must start with https://")
        return v


class MenuBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    emoji: str = Field("🍽️", max_length=8)
    category: str = Field(min_length=1, max_length=30)
    price: float = Field(gt=0, le=100000)
    is_veg: bool = True
    desc: str = Field("", max_length=200)


class OrderLine(BaseModel):
    # Only id and quantity are accepted. Name and price are read from the database.
    id: int
    qty: int = Field(ge=1, le=50)


class OrderBody(BaseModel):
    items: List[OrderLine] = Field(min_length=1, max_length=50)
    note: str = Field("", max_length=200)


class StatusBody(BaseModel):
    status: Literal["waiting", "cooking", "coming", "served"]


class BillRequestBody(BaseModel):
    payment_method: PaymentMethod = "Cash"


class PayBody(BaseModel):
    payment_method: PaymentMethod = "Cash"
    order_ids: List[str] = Field(min_length=1, max_length=200)


class ReviewBody(BaseModel):
    meal_rating: int = Field(ge=1, le=5)
    staff_rating: int = Field(ge=1, le=5)
    comment: str = Field("", max_length=500)


class TablesBody(BaseModel):
    count: int = Field(ge=1, le=100)


class AdminUpdateBody(BaseModel):
    active: bool | None = None
    extend_days: int | None = Field(None, ge=1, le=3650)


# ---------- Helpers ----------
def profile(r: dict) -> dict:
    keys = ("name", "slug", "email", "upi_id", "google_review_url", "gst_rate", "paid_until", "active")
    return {k: r[k] for k in keys} | {"subscription_ok": subscription_ok(r)}


async def next_number(key: str) -> int:
    doc = await db().counters.find_one_and_update(
        {"_id": key}, {"$inc": {"n": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return doc["n"]


async def get_menu(rid: str):
    return await db().menu.find({"restaurant_id": rid}, {"_id": 0, "restaurant_id": 0}).sort("id", 1).to_list(1000)


async def get_tables(rid: str):
    return await db().tables.find({"restaurant_id": rid}, {"_id": 0, "restaurant_id": 0}).sort("number", 1).to_list(200)


async def open_orders(rid: str, table_no: int | None = None):
    query = {"restaurant_id": rid, "paid": False}
    if table_no is not None:
        query["table_no"] = table_no
    return await db().orders.find(query, {"_id": 0, "restaurant_id": 0}).sort("created_ts", 1).to_list(1000)


def money(x: float) -> float:
    return round(x + 1e-9, 2)


def build_bills(orders: list, requests: list) -> list:
    requested = {r["table_no"]: r for r in requests}
    bills: dict = {}
    for o in orders:
        req = requested.get(o["table_no"])
        b = bills.setdefault(o["table_no"], {
            "table_no": o["table_no"], "orders": [], "subtotal": 0.0, "gst": 0.0,
            "bill_requested": bool(req),
            "payment_method": req["payment_method"] if req else "",
        })
        b["orders"].append(o)
        b["subtotal"] = money(b["subtotal"] + o["subtotal"])
        b["gst"] = money(b["gst"] + o["gst"])
    for b in bills.values():
        b["total"] = money(b["subtotal"] + b["gst"])
    return sorted(bills.values(), key=lambda b: (not b["bill_requested"], b["table_no"]))


async def create_tables(rid: str, count: int):
    existing = {t["number"] for t in await get_tables(rid)}
    new = [{"restaurant_id": rid, "number": n, "token": secrets.token_urlsafe(9)}
           for n in range(1, count + 1) if n not in existing]
    if new:
        await db().tables.insert_many(new)
    await db().tables.delete_many({"restaurant_id": rid, "number": {"$gt": count}})


async def table_context(slug: str, token: str):
    """Customer access: needs the secret token printed inside that table's QR."""
    r = await db().restaurants.find_one({"slug": slug}, NO_ID)
    t = await db().tables.find_one({"restaurant_id": r["id"], "token": token}, NO_ID) if r else None
    if not t:
        raise HTTPException(404, "This QR code is no longer valid. Please ask the staff.")
    return r, t["number"]


def require_subscription(r: dict):
    if not subscription_ok(r):
        raise HTTPException(403, "Online ordering is currently unavailable. Please order with the staff.")


# ---------- Signup / login ----------
@app.post("/api/auth/register")
async def register(body: RegisterBody, request: Request):
    rate_limit(f"register:{core.client_ip(request)}", 5, 3600)
    if await db().restaurants.find_one({"email": body.email}):
        raise HTTPException(409, "This email is already registered")
    base = re.sub(r"[^a-z0-9]+", "-", body.restaurant_name.lower()).strip("-")[:30] or "restaurant"
    rid = uuid.uuid4().hex
    doc = {
        "id": rid, "slug": f"{base}-{secrets.token_hex(2)}", "name": body.restaurant_name.strip(),
        "email": body.email, "password_hash": await asyncio.to_thread(core.hash_password, body.password),
        "upi_id": "", "google_review_url": "", "gst_rate": 0, "active": True,
        "created_ts": time.time(), "paid_until": time.time() + core.TRIAL_DAYS * 86400,
    }
    try:
        await db().restaurants.insert_one(dict(doc))
    except DuplicateKeyError:
        raise HTTPException(409, "This email is already registered")
    await create_tables(rid, 8)
    return {"token": core.make_token(rid)}


@app.post("/api/auth/login")
async def login(body: LoginBody, request: Request):
    email = body.email.strip().lower()
    rate_limit(f"login:{core.client_ip(request)}:{email}", 8, 300)
    r = await db().restaurants.find_one({"email": email}, NO_ID)
    if not r or not await asyncio.to_thread(core.verify_password, body.password, r["password_hash"]):
        raise HTTPException(401, "Wrong email or password")
    return {"token": core.make_token(r["id"])}


# ---------- Staff APIs (login required; always scoped to the logged-in restaurant) ----------
@app.get("/api/staff/state")
async def staff_state(r: dict = Depends(current_restaurant)):
    rid = r["id"]
    orders = await open_orders(rid)
    requests = await db().bill_requests.find({"restaurant_id": rid}, NO_ID).to_list(200)
    calls = await db().waiter_calls.find({"restaurant_id": rid}, {"_id": 0, "restaurant_id": 0}).sort("called_ts", 1).to_list(200)
    return {
        "restaurant": profile(r),
        "menu": await get_menu(rid),
        "tables": await get_tables(rid),
        "orders": orders,
        "bills": build_bills(orders, requests),
        "waiter_calls": calls,
        "today_orders_count": await db().orders.count_documents({"restaurant_id": rid, "date_str": today_str()}),
    }


@app.put("/api/staff/settings")
async def save_settings(body: SettingsBody, r: dict = Depends(current_restaurant)):
    await db().restaurants.update_one({"id": r["id"]}, {"$set": body.model_dump()})
    await notify_staff(r["id"])
    await notify_all_tables(r["id"])
    return {"ok": True}


@app.put("/api/staff/tables")
async def set_table_count(body: TablesBody, r: dict = Depends(current_restaurant)):
    if any(o["table_no"] > body.count for o in await open_orders(r["id"])):
        raise HTTPException(409, "A table you are removing still has an unpaid bill")
    await create_tables(r["id"], body.count)
    await notify_staff(r["id"])
    return await get_tables(r["id"])


@app.post("/api/staff/tables/{number}/reset-qr")
async def reset_qr(number: int, r: dict = Depends(current_restaurant)):
    result = await db().tables.update_one(
        {"restaurant_id": r["id"], "number": number}, {"$set": {"token": secrets.token_urlsafe(9)}})
    if not result.matched_count:
        raise HTTPException(404, "Table not found")
    await notify_staff(r["id"])
    return {"ok": True}


async def menu_changed(rid: str):
    await notify_staff(rid)
    await notify_all_tables(rid)


async def insert_dish(rid: str, data: dict):
    item_id = await next_number(f"menu:{rid}")
    await db().menu.insert_one({**data, "id": item_id, "restaurant_id": rid, "available": True})


@app.post("/api/staff/menu")
async def add_dish(body: MenuBody, r: dict = Depends(current_restaurant)):
    await insert_dish(r["id"], body.model_dump())
    await menu_changed(r["id"])
    return {"ok": True}


@app.post("/api/staff/menu/sample")
async def load_sample_menu(r: dict = Depends(current_restaurant)):
    if await db().menu.count_documents({"restaurant_id": r["id"]}):
        raise HTTPException(409, "Menu already has dishes")
    for dish in SAMPLE_MENU:
        await insert_dish(r["id"], dict(dish))
    await menu_changed(r["id"])
    return {"ok": True}


@app.put("/api/staff/menu/{item_id}")
async def edit_dish(item_id: int, body: MenuBody, r: dict = Depends(current_restaurant)):
    result = await db().menu.update_one({"restaurant_id": r["id"], "id": item_id}, {"$set": body.model_dump()})
    if not result.matched_count:
        raise HTTPException(404, "Dish not found")
    await menu_changed(r["id"])
    return {"ok": True}


@app.patch("/api/staff/menu/{item_id}/toggle")
async def toggle_dish(item_id: int, r: dict = Depends(current_restaurant)):
    query = {"restaurant_id": r["id"], "id": item_id}
    item = await db().menu.find_one(query)
    if not item:
        raise HTTPException(404, "Dish not found")
    await db().menu.update_one(query, {"$set": {"available": not item["available"]}})
    await menu_changed(r["id"])
    return {"ok": True}


@app.delete("/api/staff/menu/{item_id}")
async def delete_dish(item_id: int, r: dict = Depends(current_restaurant)):
    result = await db().menu.delete_one({"restaurant_id": r["id"], "id": item_id})
    if not result.deleted_count:
        raise HTTPException(404, "Dish not found")
    await menu_changed(r["id"])
    return {"ok": True}


@app.patch("/api/staff/orders/{order_id}/status")
async def set_status(order_id: str, body: StatusBody, r: dict = Depends(current_restaurant)):
    query = {"restaurant_id": r["id"], "id": order_id}
    order = await db().orders.find_one(query)
    if not order:
        raise HTTPException(404, "Order not found")
    await db().orders.update_one(query, {"$set": {"status": body.status}})
    await notify_staff(r["id"])
    await notify_table(r["id"], order["table_no"])
    return {"ok": True}


@app.delete("/api/staff/waiter-calls/{table_no}")
async def dismiss_call(table_no: int, r: dict = Depends(current_restaurant)):
    await db().waiter_calls.delete_one({"restaurant_id": r["id"], "table_no": table_no})
    await notify_staff(r["id"])
    return {"ok": True}


@app.post("/api/staff/bills/{table_no}/pay")
async def mark_paid(table_no: int, body: PayBody, r: dict = Depends(current_restaurant)):
    rid = r["id"]
    # Only the orders the staff member actually saw are marked paid.
    result = await db().orders.update_many(
        {"restaurant_id": rid, "table_no": table_no, "paid": False, "id": {"$in": body.order_ids}},
        {"$set": {"paid": True, "paid_ts": time.time(), "paid_date": today_str(),
                  "payment_method": body.payment_method}})
    if not result.modified_count:
        raise HTTPException(409, "This bill was already paid")
    if not await open_orders(rid, table_no):
        await db().bill_requests.delete_one({"restaurant_id": rid, "table_no": table_no})
        await db().waiter_calls.delete_one({"restaurant_id": rid, "table_no": table_no})
    await notify_staff(rid)
    await notify_table(rid, table_no, {"type": "bill_paid"})
    return {"ok": True}


@app.get("/api/staff/analytics")
async def analytics(r: dict = Depends(current_restaurant)):
    rid, today = r["id"], today_str()
    paid = await db().orders.find({"restaurant_id": rid, "paid": True}, NO_ID).to_list(None)
    total = money(sum(o["total"] for o in paid))
    split = {"Online QR": 0.0, "Cash": 0.0, "At Counter": 0.0}
    items: dict = {}
    for o in paid:
        split[o["payment_method"]] = money(split[o["payment_method"]] + o["total"])
        for it in o["items"]:
            row = items.setdefault(it["id"], {"name": it["name"], "emoji": it["emoji"], "qty": 0, "revenue": 0.0})
            row["qty"] += it["qty"]
            row["revenue"] += it["price"] * it["qty"]
    reviews = await db().reviews.find({"restaurant_id": rid}, {"_id": 0, "restaurant_id": 0}).sort("created_ts", -1).to_list(None)

    def avg(key):
        return round(sum(x[key] for x in reviews) / len(reviews), 1) if reviews else 0

    return {
        "today_revenue": money(sum(o["total"] for o in paid if o["paid_date"] == today)),
        "total_revenue": total,
        # One visit = one payment for a table.
        "avg_bill_value": money(total / len({(o["table_no"], o["paid_ts"]) for o in paid})) if paid else 0,
        "payment_split": split,
        "top_items": sorted(items.values(), key=lambda x: x["qty"], reverse=True)[:5],
        "reviews_count": len(reviews),
        "avg_meal_rating": avg("meal_rating"),
        "avg_staff_rating": avg("staff_rating"),
        "recent_reviews": reviews[:8],
    }


# ---------- Customer APIs (no login; the QR token identifies the table) ----------
@app.get("/api/public/{slug}/{token}")
async def table_state(slug: str, token: str):
    r, table_no = await table_context(slug, token)
    orders = await open_orders(r["id"], table_no)
    req = await db().bill_requests.find_one({"restaurant_id": r["id"], "table_no": table_no}, NO_ID)
    bills = build_bills(orders, [req] if req else [])
    return {
        "restaurant": {k: r[k] for k in ("name", "upi_id", "google_review_url", "gst_rate")}
        | {"accepting_orders": subscription_ok(r)},
        "table_no": table_no,
        "menu": await get_menu(r["id"]),
        "bill": bills[0] if bills else None,
    }


@app.post("/api/public/{slug}/{token}/orders")
async def place_order(slug: str, token: str, body: OrderBody):
    r, table_no = await table_context(slug, token)
    require_subscription(r)
    rid = r["id"]
    rate_limit(f"order:{rid}:{table_no}", 6, 60)
    menu = {m["id"]: m for m in await get_menu(rid)}
    quantities: dict = {}
    for line in body.items:
        quantities[line.id] = quantities.get(line.id, 0) + line.qty
    items = []
    for item_id, qty in quantities.items():
        dish = menu.get(item_id)
        if not dish or not dish["available"]:
            raise HTTPException(409, "A dish in your cart is no longer available. Please check the menu.")
        items.append({"id": item_id, "name": dish["name"], "emoji": dish["emoji"], "price": dish["price"], "qty": qty})
    subtotal = money(sum(i["price"] * i["qty"] for i in items))
    gst = money(subtotal * r["gst_rate"] / 100)
    now = time.time()
    order = {
        "id": uuid.uuid4().hex, "number": await next_number(f"order:{rid}:{today_str()}"),
        "restaurant_id": rid, "table_no": table_no, "items": items, "note": body.note.strip(),
        "status": "waiting", "paid": False,
        "subtotal": subtotal, "gst": gst, "total": money(subtotal + gst),
        "date_str": today_str(), "created_at": local_time(now), "created_ts": now,
    }
    await db().orders.insert_one(dict(order))
    await notify_staff(rid, {"type": "new_order", "number": order["number"], "table_no": table_no})
    await notify_table(rid, table_no)
    return {"number": order["number"]}


@app.post("/api/public/{slug}/{token}/call-waiter")
async def call_waiter(slug: str, token: str):
    r, table_no = await table_context(slug, token)
    require_subscription(r)
    rate_limit(f"waiter:{r['id']}:{table_no}", 3, 60)
    now = time.time()
    await db().waiter_calls.update_one(
        {"restaurant_id": r["id"], "table_no": table_no},
        {"$set": {"called_at": local_time(now), "called_ts": now}}, upsert=True)
    await notify_staff(r["id"], {"type": "waiter_call", "table_no": table_no})
    return {"ok": True}


@app.post("/api/public/{slug}/{token}/request-bill")
async def request_bill(slug: str, token: str, body: BillRequestBody):
    r, table_no = await table_context(slug, token)
    rate_limit(f"bill:{r['id']}:{table_no}", 5, 60)
    if not await open_orders(r["id"], table_no):
        raise HTTPException(409, "There is no open bill for this table")
    await db().bill_requests.update_one(
        {"restaurant_id": r["id"], "table_no": table_no},
        {"$set": {"payment_method": body.payment_method}}, upsert=True)
    await notify_staff(r["id"])
    await notify_table(r["id"], table_no)
    return {"ok": True}


@app.post("/api/public/{slug}/{token}/reviews")
async def add_review(slug: str, token: str, body: ReviewBody):
    r, table_no = await table_context(slug, token)
    rate_limit(f"review:{r['id']}:{table_no}", 3, 600)
    recent = await db().orders.find_one(
        {"restaurant_id": r["id"], "table_no": table_no, "paid": True, "paid_ts": {"$gt": time.time() - 7200}})
    if not recent:
        raise HTTPException(409, "Reviews open after your bill is paid")
    now = time.time()
    await db().reviews.insert_one({
        "id": uuid.uuid4().hex, "restaurant_id": r["id"], "table_no": table_no, **body.model_dump(),
        "created_at": local_time(now, "%Y-%m-%d %H:%M"), "created_ts": now})
    return {"ok": True}


# ---------- Platform admin (you, the SaaS owner) ----------
@app.get("/api/admin/restaurants", dependencies=[Depends(require_admin)])
async def admin_list():
    docs = await db().restaurants.find({}, NO_ID).sort("created_ts", -1).to_list(None)
    return [profile(d) | {"id": d["id"]} for d in docs]


@app.patch("/api/admin/restaurants/{rid}", dependencies=[Depends(require_admin)])
async def admin_update(rid: str, body: AdminUpdateBody):
    r = await db().restaurants.find_one({"id": rid}, NO_ID)
    if not r:
        raise HTTPException(404, "Restaurant not found")
    changes = {}
    if body.active is not None:
        changes["active"] = body.active
    if body.extend_days:
        changes["paid_until"] = max(r["paid_until"], time.time()) + body.extend_days * 86400
    if changes:
        await db().restaurants.update_one({"id": rid}, {"$set": changes})
        await notify_staff(rid)
        await notify_all_tables(rid)
    return {"ok": True}


# ---------- WebSockets ----------
async def serve_socket(ws: WebSocket, key):
    rooms.join(key, ws)
    try:
        await ws.send_json({"type": "ready"})
        while True:
            if await ws.receive_text() == "ping":
                await ws.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        rooms.leave(key, ws)


@app.websocket("/ws/staff")
async def ws_staff(ws: WebSocket):
    await ws.accept()
    # The token is sent as the first message so it never appears in server logs.
    try:
        rid = core.read_token(await asyncio.wait_for(ws.receive_text(), 10))
    except (asyncio.TimeoutError, WebSocketDisconnect, KeyError):
        rid = None
    if not rid:
        await ws.close(code=4401)
        return
    await serve_socket(ws, ("staff", rid))


@app.websocket("/ws/table/{slug}/{token}")
async def ws_table(ws: WebSocket, slug: str, token: str):
    await ws.accept()
    try:
        r, table_no = await table_context(slug, token)
    except HTTPException:
        await ws.close(code=4404)
        return
    await serve_socket(ws, ("table", r["id"], table_no))
