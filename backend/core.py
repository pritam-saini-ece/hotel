"""Config, database, login/security helpers and live (WebSocket) updates."""
import asyncio
import hashlib
import hmac
import os
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import jwt
from dotenv import load_dotenv
from fastapi import Depends, Header, HTTPException, Request, WebSocket
from pymongo import AsyncMongoClient

load_dotenv()

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
DB_NAME = os.getenv("DB_NAME", "qr_saas_db")
SECRET_KEY = os.getenv("SECRET_KEY", "")
PLATFORM_ADMIN_KEY = os.getenv("PLATFORM_ADMIN_KEY", "")
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
TRIAL_DAYS = int(os.getenv("TRIAL_DAYS", "14"))
APP_TZ = ZoneInfo(os.getenv("APP_TIMEZONE", "Asia/Kolkata"))


class Store:
    """Holds the database so that tests can swap in an in-memory one."""
    client = None
    db = None


store = Store()


def connect_db():
    if store.db is None:
        store.client = AsyncMongoClient(MONGO_URI)
        store.db = store.client[DB_NAME]


def db():
    return store.db


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def today_str() -> str:
    return datetime.now(APP_TZ).strftime("%Y-%m-%d")


def local_time(ts: float, fmt: str = "%H:%M") -> str:
    return datetime.fromtimestamp(ts, APP_TZ).strftime(fmt)


# ---------- Passwords and tokens ----------
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}:{digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    salt, digest = stored.split(":")
    check = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return hmac.compare_digest(check.hex(), digest)


def make_token(restaurant_id: str) -> str:
    return jwt.encode({"rid": restaurant_id, "exp": now_utc() + timedelta(days=7)}, SECRET_KEY, algorithm="HS256")


def read_token(token: str):
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=["HS256"])["rid"]
    except (jwt.PyJWTError, KeyError):
        return None


async def current_restaurant(authorization: str = Header("")) -> dict:
    """Every staff API depends on this. The restaurant id comes ONLY from the signed token."""
    rid = read_token(authorization.removeprefix("Bearer ").strip())
    restaurant = await db().restaurants.find_one({"id": rid}, {"_id": 0}) if rid else None
    if not restaurant:
        raise HTTPException(401, "Please log in again")
    return restaurant


def require_admin(x_admin_key: str = Header("")):
    if len(PLATFORM_ADMIN_KEY) < 16 or not hmac.compare_digest(x_admin_key.encode(), PLATFORM_ADMIN_KEY.encode()):
        raise HTTPException(401, "Wrong admin key")


def subscription_ok(restaurant: dict) -> bool:
    return restaurant["active"] and restaurant["paid_until"] > time.time()


# ---------- Simple rate limiting (in memory) ----------
_hits: dict = defaultdict(deque)


def rate_limit(key: str, limit: int, seconds: int):
    now = time.monotonic()
    if len(_hits) > 10000:
        _hits.clear()
    q = _hits[key]
    while q and q[0] <= now - seconds:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Too many requests. Please wait a minute.")
    q.append(now)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


# ---------- Live updates ----------
class Rooms:
    """One room per restaurant (staff) and per restaurant table (customers).

    Kept in memory, so run a single server process.
    """

    def __init__(self):
        self.rooms: dict = defaultdict(set)

    def join(self, key, ws: WebSocket):
        self.rooms[key].add(ws)

    def leave(self, key, ws: WebSocket):
        self.rooms[key].discard(ws)
        if not self.rooms[key]:
            del self.rooms[key]

    async def send(self, key, message: dict):
        async def one(ws):
            try:
                await asyncio.wait_for(ws.send_json(message), 5)
            except Exception:
                self.leave(key, ws)

        await asyncio.gather(*(one(ws) for ws in list(self.rooms.get(key, ()))))


rooms = Rooms()


async def notify_staff(rid: str, message: dict | None = None):
    await rooms.send(("staff", rid), message or {"type": "changed"})


async def notify_table(rid: str, table_no: int, message: dict | None = None):
    await rooms.send(("table", rid, table_no), message or {"type": "changed"})


async def notify_all_tables(rid: str):
    for key in [k for k in rooms.rooms if k[0] == "table" and k[1] == rid]:
        await rooms.send(key, {"type": "changed"})
