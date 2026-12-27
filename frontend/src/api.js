import { useEffect, useRef, useState } from "react";

// Empty in development (Vite forwards /api and /ws to the backend).
// In production set VITE_API_URL to the backend address, e.g. https://my-api.onrender.com
const API = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const WS = (API || window.location.origin).replace(/^http/, "ws");

export const getToken = () => localStorage.getItem("token") || "";
export const setToken = (t) => (t ? localStorage.setItem("token", t) : localStorage.removeItem("token"));

export async function api(path, { method = "GET", body, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: {
        ...(body && { "Content-Type": "application/json" }),
        ...(getToken() && { Authorization: `Bearer ${getToken()}` }),
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("No connection. Please check your internet.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = Array.isArray(data.detail) ? data.detail[0]?.msg : data.detail;
    const error = new Error(detail || "Something went wrong");
    error.status = res.status;
    throw error;
  }
  return data;
}

/**
 * WebSocket that reconnects by itself. `onMessage` is also called with {type: "ready"}
 * after every (re)connect, so the screen reloads anything it missed while offline.
 * Returns true while connected.
 */
export function useLiveSocket(path, onMessage, firstMessage) {
  const [online, setOnline] = useState(false);
  const handler = useRef(onMessage);
  useEffect(() => {
    handler.current = onMessage;
  });

  useEffect(() => {
    if (!path) return;
    let ws, retry, ping, delay = 1000, lastSeen = 0, stopped = false;

    const connect = () => {
      clearTimeout(retry);
      const socket = new WebSocket(WS + path);
      ws = socket;
      lastSeen = Date.now();
      socket.onopen = () => firstMessage && socket.send(firstMessage);
      socket.onmessage = (event) => {
        if (socket !== ws) return;
        lastSeen = Date.now();
        const data = JSON.parse(event.data);
        if (data.type === "ready") {
          setOnline(true);
          delay = 1000;
        }
        if (data.type !== "pong") handler.current(data);
      };
      socket.onclose = (event) => {
        if (stopped || socket !== ws) return;
        if (event.code === 4401) handler.current({ type: "unauthorized" }); // reload, which logs out
        setOnline(false);
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 10000);
      };
    };

    const restart = () => {
      setOnline(false);
      const old = ws;
      connect();
      old.close();
    };

    // A dead Wi-Fi link often never fires "close", so check for replies ourselves.
    ping = setInterval(() => {
      if (Date.now() - lastSeen > 25000) restart();
      else if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, 10000);
    const onVisible = () => document.visibilityState === "visible" && restart();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", restart);
    connect();

    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(ping);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", restart);
      ws.close();
    };
  }, [path, firstMessage]);

  return online;
}
