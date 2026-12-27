from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime
from contextlib import asynccontextmanager
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
import os
import uuid

load_dotenv()

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
client = AsyncIOMotorClient(MONGO_URI)
db = client["qr_menu_db"]
menu_col = db["menu_items"]
orders_col = db["orders"]
bill_requests_col = db["bill_requests"]
waiter_calls_col = db["waiter_calls"]
reviews_col = db["reviews"]
settings_col = db["settings"]

GST_RATE = 0.05  # 5% GST (2.5% CGST + 2.5% SGST)

DEFAULT_MENU = [
    {"id": 1, "name": "Margherita Pizza", "emoji": "🍕", "category": "Mains", "price": 249, "is_veg": True, "available": True, "desc": "Classic tomato sauce, mozzarella & fresh basil"},
    {"id": 2, "name": "Paneer Tikka Roll", "emoji": "🌯", "category": "Starters", "price": 179, "is_veg": True, "available": True, "desc": "Smoky paneer wrapped in roomali roti with mint chutney"},
    {"id": 3, "name": "Crispy Veg Burger", "emoji": "🍔", "category": "Mains", "price": 149, "is_veg": True, "available": True, "desc": "Crunchy patty, lettuce, cheddar & house mayo"},
    {"id": 4, "name": "Chicken Butter Masala", "emoji": "🍛", "category": "Mains", "price": 329, "is_veg": False, "available": True, "desc": "Creamy tomato gravy with tender chicken"},
    {"id": 5, "name": "Peri Peri Fries", "emoji": "🍟", "category": "Starters", "price": 119, "is_veg": True, "available": True, "desc": "Golden fries tossed in spicy peri peri seasoning"},
    {"id": 6, "name": "Cold Coffee", "emoji": "🧋", "category": "Drinks", "price": 99, "is_veg": True, "available": True, "desc": "Chilled blended coffee with a scoop of vanilla"},
    {"id": 7, "name": "Fresh Lime Soda", "emoji": "🍋", "category": "Drinks", "price": 69, "is_veg": True, "available": True, "desc": "Sweet & salted fizz"},
    {"id": 8, "name": "Chocolate Brownie", "emoji": "🍫", "category": "Desserts", "price": 159, "is_veg": True, "available": True, "desc": "Warm walnut brownie with chocolate drizzle"},
]

@asynccontextmanager
async def lifespan(app: FastAPI):
    count = await menu_col.count_documents({})
    if count == 0:
        await menu_col.insert_many([item.copy() for item in DEFAULT_MENU])
    if await settings_col.count_documents({"key": "staff_on_shift"}) == 0:
        await settings_col.insert_one({"key": "staff_on_shift", "value": 5})
    yield
    client.close()

app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Models ---
class OrderItem(BaseModel):
    id: int
    name: str
    emoji: Optional[str] = "🍽️"
    price: float
    qty: int

class CreateOrderRequest(BaseModel):
    table_no: int
    items: List[OrderItem]
    note: Optional[str] = ""

class StatusUpdateRequest(BaseModel):
    status: str  # "waiting" | "cooking" | "coming" | "served"

class AddMenuItemRequest(BaseModel):
    name: str
    emoji: Optional[str] = "🍽️"
    category: str
    price: float
    is_veg: bool = True
    desc: str = ""

class MarkPaidRequest(BaseModel):
    payment_method: str = "Cash"

class BillRequestBody(BaseModel):
    payment_method: str = "Online QR"

class ReviewRequest(BaseModel):
    table_no: int
    meal_rating: int
    staff_rating: int
    comment: Optional[str] = ""

class StaffShiftRequest(BaseModel):
    count: int

# --- WebSocket Connection Manager ---
class ConnectionManager:
    def __init__(self):
        self.kitchen_clients: List[WebSocket] = []
        self.table_clients: dict[int, List[WebSocket]] = {}

    async def connect_kitchen(self, ws: WebSocket):
        await ws.accept()
        self.kitchen_clients.append(ws)

    def disconnect_kitchen(self, ws: WebSocket):
        if ws in self.kitchen_clients:
            self.kitchen_clients.remove(ws)

    async def connect_table(self, table_no: int, ws: WebSocket):
        await ws.accept()
        self.table_clients.setdefault(table_no, []).append(ws)

    def disconnect_table(self, table_no: int, ws: WebSocket):
        if table_no in self.table_clients and ws in self.table_clients[table_no]:
            self.table_clients[table_no].remove(ws)

    async def broadcast_kitchen(self, message: dict):
        for ws in list(self.kitchen_clients):
            try:
                await ws.send_json(message)
            except Exception:
                self.disconnect_kitchen(ws)

    async def broadcast_table(self, table_no: int, message: dict):
        for ws in list(self.table_clients.get(table_no, [])):
            try:
                await ws.send_json(message)
            except Exception:
                self.disconnect_table(table_no, ws)

manager = ConnectionManager()

# --- Helpers ---
async def fetch_all_menu():
    return await menu_col.find({}, {"_id": 0}).sort("id", 1).to_list(length=500)

async def compute_open_bills():
    unpaid_orders = await orders_col.find(
        {"paid": {"$ne": True}}, {"_id": 0}
    ).sort("created_ts", 1).to_list(length=1000)

    requests_docs = await bill_requests_col.find({}, {"_id": 0}).to_list(length=500)
    requested_map = {doc["table_no"]: doc for doc in requests_docs}

    grouped: dict[int, dict] = {}
    for order in unpaid_orders:
        tno = order["table_no"]
        if tno not in grouped:
            req_doc = requested_map.get(tno)
            grouped[tno] = {
                "table_no": tno,
                "orders": [],
                "subtotal": 0.0,
                "gst": 0.0,
                "total": 0.0,
                "bill_requested": bool(req_doc),
                "requested_at": req_doc.get("requested_at", "") if req_doc else "",
                "payment_method": req_doc.get("payment_method", "") if req_doc else "",
            }
        grouped[tno]["orders"].append(order)
        grouped[tno]["subtotal"] += float(order.get("total", 0))

    bills = []
    for tno, data in grouped.items():
        subtotal = round(data["subtotal"], 2)
        gst = round(subtotal * GST_RATE, 2)
        data["subtotal"] = subtotal
        data["gst"] = gst
        data["total"] = round(subtotal + gst, 2)
        bills.append(data)

    bills.sort(key=lambda b: (not b["bill_requested"], b["table_no"]))
    return bills

# --- Menu Endpoints ---
@app.get("/api/menu")
async def get_menu():
    return await fetch_all_menu()

@app.post("/api/menu")
async def add_menu_item(req: AddMenuItemRequest):
    last_item = await menu_col.find_one(sort=[("id", -1)])
    new_id = (last_item["id"] if last_item else 0) + 1
    item = {
        "id": new_id,
        "name": req.name,
        "emoji": req.emoji or "🍽️",
        "category": req.category,
        "price": req.price,
        "is_veg": req.is_veg,
        "available": True,
        "desc": req.desc,
    }
    await menu_col.insert_one(item.copy())
    full_menu = await fetch_all_menu()
    await manager.broadcast_kitchen({"type": "menu_update", "menu": full_menu})
    for table_no in list(manager.table_clients.keys()):
        await manager.broadcast_table(table_no, {"type": "menu_update", "menu": full_menu})
    return item

@app.patch("/api/menu/{item_id}/toggle")
async def toggle_menu_item(item_id: int):
    existing = await menu_col.find_one({"id": item_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Menu item not found")
    new_available = not existing["available"]
    await menu_col.update_one({"id": item_id}, {"$set": {"available": new_available}})
    existing["available"] = new_available
    full_menu = await fetch_all_menu()
    await manager.broadcast_kitchen({"type": "menu_update", "menu": full_menu})
    for table_no in list(manager.table_clients.keys()):
        await manager.broadcast_table(table_no, {"type": "menu_update", "menu": full_menu})
    return existing

# --- Order Endpoints ---
@app.get("/api/orders")
async def get_orders():
    return await orders_col.find({}, {"_id": 0}).sort("created_ts", -1).to_list(length=500)

@app.post("/api/orders")
async def create_order(req: CreateOrderRequest):
    total = sum(item.price * item.qty for item in req.items)
    now = datetime.now()
    order = {
        "id": str(uuid.uuid4())[:4].upper(),
        "table_no": req.table_no,
        "items": [item.model_dump() for item in req.items],
        "note": req.note,
        "status": "waiting",
        "paid": False,
        "total": total,
        "date_str": now.strftime("%Y-%m-%d"),
        "created_at": now.strftime("%H:%M:%S"),
        "created_ts": now.timestamp(),
    }
    await orders_col.insert_one(order.copy())

    await manager.broadcast_kitchen({"type": "new_order", "order": order})
    await manager.broadcast_table(req.table_no, {"type": "order_update", "order": order})
    bills = await compute_open_bills()
    await manager.broadcast_kitchen({"type": "bills_update", "bills": bills})
    return order

@app.patch("/api/orders/{order_id}/status")
async def update_status(order_id: str, req: StatusUpdateRequest):
    valid = {"waiting", "cooking", "coming", "served"}
    if req.status not in valid:
        raise HTTPException(status_code=400, detail="Invalid status")

    order = await orders_col.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    await orders_col.update_one({"id": order_id}, {"$set": {"status": req.status}})
    order["status"] = req.status
    await manager.broadcast_kitchen({"type": "order_update", "order": order})
    await manager.broadcast_table(order["table_no"], {"type": "order_update", "order": order})
    bills = await compute_open_bills()
    await manager.broadcast_kitchen({"type": "bills_update", "bills": bills})
    return order

# --- Call Waiter Endpoints ---
@app.get("/api/waiter-calls")
async def get_waiter_calls():
    return await waiter_calls_col.find({}, {"_id": 0}).sort("called_ts", -1).to_list(length=100)

@app.post("/api/waiter-call/{table_no}")
async def call_waiter(table_no: int):
    now = datetime.now()
    call_doc = {
        "table_no": table_no,
        "called_at": now.strftime("%H:%M:%S"),
        "called_ts": now.timestamp(),
    }
    await waiter_calls_col.update_one(
        {"table_no": table_no}, {"$set": call_doc}, upsert=True
    )
    calls = await waiter_calls_col.find({}, {"_id": 0}).sort("called_ts", -1).to_list(length=100)
    await manager.broadcast_kitchen({"type": "waiter_call", "table_no": table_no, "calls": calls})
    return call_doc

@app.delete("/api/waiter-call/{table_no}")
async def dismiss_waiter_call(table_no: int):
    await waiter_calls_col.delete_one({"table_no": table_no})
    calls = await waiter_calls_col.find({}, {"_id": 0}).sort("called_ts", -1).to_list(length=100)
    await manager.broadcast_kitchen({"type": "waiter_calls_update", "calls": calls})
    return {"table_no": table_no, "dismissed": True}

# --- Bill & Payment Endpoints ---
@app.get("/api/bills")
async def get_bills():
    return await compute_open_bills()

@app.post("/api/bills/{table_no}/request")
async def request_bill(table_no: int, req: BillRequestBody):
    now_str = datetime.now().strftime("%H:%M:%S")
    await bill_requests_col.update_one(
        {"table_no": table_no},
        {"$set": {"table_no": table_no, "requested_at": now_str, "payment_method": req.payment_method}},
        upsert=True,
    )
    bills = await compute_open_bills()
    await manager.broadcast_kitchen({"type": "bills_update", "bills": bills})
    await manager.broadcast_table(
        table_no,
        {"type": "bill_requested", "requested_at": now_str, "payment_method": req.payment_method},
    )
    return {"table_no": table_no, "bill_requested": True, "requested_at": now_str, "payment_method": req.payment_method}

@app.post("/api/bills/{table_no}/pay")
async def mark_bill_paid(table_no: int, req: MarkPaidRequest):
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    await orders_col.update_many(
        {"table_no": table_no, "paid": {"$ne": True}},
        {"$set": {"paid": True, "paid_at": now_str, "payment_method": req.payment_method}},
    )
    await bill_requests_col.delete_one({"table_no": table_no})
    await waiter_calls_col.delete_one({"table_no": table_no})
    bills = await compute_open_bills()
    await manager.broadcast_kitchen({"type": "bills_update", "bills": bills})
    await manager.broadcast_table(table_no, {"type": "bill_paid", "table_no": table_no})
    return {"table_no": table_no, "paid": True, "payment_method": req.payment_method}

# --- Reviews ---
@app.post("/api/reviews")
async def submit_review(req: ReviewRequest):
    doc = {
        "id": str(uuid.uuid4())[:6],
        "table_no": req.table_no,
        "meal_rating": max(1, min(5, req.meal_rating)),
        "staff_rating": max(1, min(5, req.staff_rating)),
        "comment": req.comment or "",
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "created_ts": datetime.now().timestamp(),
    }
    await reviews_col.insert_one(doc.copy())
    return doc

# --- Staff on Shift Setting ---
@app.get("/api/settings")
async def get_settings():
    doc = await settings_col.find_one({"key": "staff_on_shift"}, {"_id": 0})
    return {"staff_on_shift": doc["value"] if doc else 5}

@app.patch("/api/settings/staff")
async def update_staff_shift(req: StaffShiftRequest):
    val = max(1, req.count)
    await settings_col.update_one(
        {"key": "staff_on_shift"}, {"$set": {"value": val}}, upsert=True
    )
    return {"staff_on_shift": val}

# --- Analytics / Data Analyst Report ---
@app.get("/api/analytics")
async def get_analytics():
    today_str = datetime.now().strftime("%Y-%m-%d")
    all_orders = await orders_col.find({}, {"_id": 0}).to_list(length=5000)
    today_orders = [o for o in all_orders if o.get("date_str") == today_str]
    paid_orders = [o for o in all_orders if o.get("paid")]

    total_revenue = round(sum(float(o.get("total", 0)) * (1 + GST_RATE) for o in paid_orders), 2)
    today_revenue = round(sum(float(o.get("total", 0)) * (1 + GST_RATE) for o in today_orders), 2)
    aov = round(total_revenue / len(paid_orders), 2) if paid_orders else 0.0

    # Payment method breakdown
    payment_split = {"Online QR": 0.0, "Cash": 0.0, "At Counter": 0.0}
    for o in paid_orders:
        method = o.get("payment_method", "Cash")
        amt = round(float(o.get("total", 0)) * (1 + GST_RATE), 2)
        if "UPI" in method or "QR" in method:
            payment_split["Online QR"] += amt
        elif "Counter" in method:
            payment_split["At Counter"] += amt
        else:
            payment_split["Cash"] += amt

    # Top selling items
    item_counts: dict[str, dict] = {}
    for o in all_orders:
        for it in o.get("items", []):
            name = it.get("name", "Unknown")
            if name not in item_counts:
                item_counts[name] = {"name": name, "emoji": it.get("emoji", "🍽️"), "qty": 0, "revenue": 0.0}
            item_counts[name]["qty"] += int(it.get("qty", 1))
            item_counts[name]["revenue"] += float(it.get("price", 0)) * int(it.get("qty", 1))
    top_items = sorted(item_counts.values(), key=lambda x: x["qty"], reverse=True)[:5]

    # Reviews summary
    reviews = await reviews_col.find({}, {"_id": 0}).sort("created_ts", -1).to_list(length=50)
    avg_meal = round(sum(r["meal_rating"] for r in reviews) / len(reviews), 1) if reviews else 0
    avg_staff = round(sum(r["staff_rating"] for r in reviews) / len(reviews), 1) if reviews else 0

    return {
        "today_orders_count": len(today_orders),
        "total_orders_count": len(all_orders),
        "today_revenue": today_revenue,
        "total_revenue": total_revenue,
        "avg_order_value": aov,
        "payment_split": {k: round(v, 2) for k, v in payment_split.items()},
        "top_items": top_items,
        "reviews_count": len(reviews),
        "avg_meal_rating": avg_meal,
        "avg_staff_rating": avg_staff,
        "recent_reviews": reviews[:8],
    }

# --- WebSocket Endpoints ---
@app.websocket("/ws/kitchen")
async def ws_kitchen(ws: WebSocket):
    await manager.connect_kitchen(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        manager.disconnect_kitchen(ws)

@app.websocket("/ws/table/{table_no}")
async def ws_table(ws: WebSocket, table_no: int):
    await manager.connect_table(table_no, ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        manager.disconnect_table(table_no, ws)