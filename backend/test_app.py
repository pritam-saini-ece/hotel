"""Run: pip install -r requirements-dev.txt && pytest   (uses an in-memory database)."""
import os

os.environ["SECRET_KEY"] = "test-secret-key-that-is-long-enough-123456"
os.environ["PLATFORM_ADMIN_KEY"] = "test-admin-key-123456"

import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
from starlette.websockets import WebSocketDisconnect

import core
import main


@pytest.fixture
def client():
    core.store.client, core.store.db = None, AsyncMongoMockClient()["t"]
    core._hits.clear()
    with TestClient(main.app) as c:
        yield c


def signup(c, name, email):
    token = c.post("/api/auth/register", json={"restaurant_name": name, "email": email, "password": "password123"}).json()["token"]
    auth = {"Authorization": f"Bearer {token}"}
    assert c.post("/api/staff/menu/sample", headers=auth).status_code == 200
    s = c.get("/api/staff/state", headers=auth).json()
    return token, auth, f"/api/public/{s['restaurant']['slug']}/{s['tables'][0]['token']}", s


def state(c, auth):
    return c.get("/api/staff/state", headers=auth).json()


def test_restaurants_are_isolated(client):
    _, a, qa, _ = signup(client, "Cafe A", "a@x.com")
    _, b, qb, _ = signup(client, "Cafe B", "b@x.com")
    assert client.post(qa + "/orders", json={"items": [{"id": 1, "qty": 2}]}).status_code == 200
    order = state(client, a)["orders"][0]
    assert state(client, b)["orders"] == []
    assert client.get(qb).json()["bill"] is None
    assert client.patch(f"/api/staff/orders/{order['id']}/status", headers=b, json={"status": "served"}).status_code == 404
    assert client.post("/api/staff/bills/1/pay", headers=b, json={"order_ids": [order["id"]]}).status_code == 409
    client.patch("/api/staff/menu/1/toggle", headers=b)
    assert state(client, a)["menu"][0]["available"] is True
    # A's table token does not work with B's address
    assert client.get(f"{qb.rsplit('/', 1)[0]}/{qa.rsplit('/', 1)[1]}").status_code == 404


def test_login_required_and_password(client):
    signup(client, "Cafe A", "a@x.com")
    assert client.get("/api/staff/state").status_code == 401
    assert client.get("/api/staff/analytics", headers={"Authorization": "Bearer junk"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@x.com", "password": "wrong-pass"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "A@x.com", "password": "password123"}).status_code == 200
    assert client.post("/api/auth/register", json={"restaurant_name": "Dup", "email": "a@x.com", "password": "password123"}).status_code == 409


def test_price_comes_from_server_and_billing(client):
    _, a, qa, s = signup(client, "Cafe A", "a@x.com")
    client.put("/api/staff/settings", headers=a, json={"name": "Cafe A", "gst_rate": 5, "upi_id": "cafe@okbank"})
    client.post(qa + "/orders", json={"items": [{"id": 1, "qty": 2, "price": 1}]})
    bill = client.get(qa).json()["bill"]
    assert (bill["subtotal"], bill["gst"], bill["total"]) == (498, 24.9, 522.9)
    for bad in (0, -3, 51):
        assert client.post(qa + "/orders", json={"items": [{"id": 1, "qty": bad}]}).status_code == 422
    assert client.post(qa + "/reviews", json={"meal_rating": 5, "staff_rating": 5}).status_code == 409
    assert client.get("/api/staff/analytics", headers=a).json()["today_revenue"] == 0

    seen = [bill["orders"][0]["id"]]
    client.post(qa + "/orders", json={"items": [{"id": 7, "qty": 1}]})  # arrives after staff saw the bill
    assert client.post("/api/staff/bills/1/pay", headers=a, json={"payment_method": "Cash", "order_ids": seen}).status_code == 200
    assert client.get(qa).json()["bill"]["subtotal"] == 69
    report = client.get("/api/staff/analytics", headers=a).json()
    assert report["today_revenue"] == 522.9 and report["payment_split"]["Cash"] == 522.9
    assert client.post(qa + "/reviews", json={"meal_rating": 4, "staff_rating": 5}).status_code == 200


def test_tables_qr_reset_and_subscription(client):
    _, a, qa, s = signup(client, "Cafe A", "a@x.com")
    assert len(client.put("/api/staff/tables", headers=a, json={"count": 3}).json()) == 3
    client.post("/api/staff/tables/1/reset-qr", headers=a)
    assert client.get(qa).status_code == 404

    new = f"/api/public/{s['restaurant']['slug']}/{state(client, a)['tables'][0]['token']}"
    admin = {"X-Admin-Key": "test-admin-key-123456"}
    assert client.get("/api/admin/restaurants", headers=a).status_code == 401
    rid = client.get("/api/admin/restaurants", headers=admin).json()[0]["id"]
    client.patch(f"/api/admin/restaurants/{rid}", headers=admin, json={"active": False})
    assert client.post(new + "/orders", json={"items": [{"id": 1, "qty": 1}]}).status_code == 403
    client.patch(f"/api/admin/restaurants/{rid}", headers=admin, json={"active": True, "extend_days": 30})
    assert client.post(new + "/orders", json={"items": [{"id": 1, "qty": 1}]}).status_code == 200


def test_live_updates_only_reach_own_restaurant(client):
    ta, a, qa, _ = signup(client, "Cafe A", "a@x.com")
    tb, b, qb, _ = signup(client, "Cafe B", "b@x.com")
    with client.websocket_connect("/ws/staff") as wa, client.websocket_connect("/ws/staff") as wb:
        wa.send_text(ta)
        wb.send_text(tb)
        assert wa.receive_json()["type"] == wb.receive_json()["type"] == "ready"
        client.post(qa + "/orders", json={"items": [{"id": 1, "qty": 1}]})
        assert wa.receive_json()["type"] == "new_order"
        wb.send_text("ping")
        assert wb.receive_json()["type"] == "pong"  # B received nothing from A
    with client.websocket_connect("/ws/staff") as ws:
        ws.send_text("bad-token")
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()
