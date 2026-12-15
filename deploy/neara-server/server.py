#!/usr/bin/env python3
"""
Neara v2 Account & Device Sync Server (neara-account)
- Zero external dependencies (Python 3.12 stdlib + SQLite)
- Provides account register/login/logout, device heartbeat, online status,
  physical LAN IP directory, and E2EE public-key trust sync for 1-click passwordless connect.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import urlparse

USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,32}$")
HEX64_RE = re.compile(r"^[0-9a-fA-F]{64}$")
ONLINE_TTL_SEC = int(os.environ.get("NEARA_ONLINE_TTL_SEC", "45"))
TOKEN_TTL_SEC = int(os.environ.get("NEARA_TOKEN_TTL_SEC", str(30 * 86400)))
ALLOW_REGISTER = os.environ.get("NEARA_ALLOW_REGISTER", "true").strip().lower() not in ("0", "false", "no")


def hash_password(password: str, salt: bytes | None = None) -> tuple[str, str]:
    salt_bytes = salt if salt is not None else secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt_bytes, n=16384, r=8, p=1, dklen=32)
    return salt_bytes.hex(), dk.hex()


def verify_password(password: str, salt_hex: str, hash_hex: str) -> bool:
    try:
        salt = bytes.fromhex(salt_hex)
    except ValueError:
        return False
    _, calc = hash_password(password, salt)
    return hmac.compare_digest(calc, hash_hex)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class NearaStore:
    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        parent = os.path.dirname(os.path.abspath(db_path))
        if parent:
            os.makedirs(parent, exist_ok=True)
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.executescript(
                """
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE,
                    salt_hex TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS tokens (
                    token_hash TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL,
                    created_at INTEGER NOT NULL,
                    expires_at INTEGER NOT NULL,
                    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS devices (
                    user_id INTEGER NOT NULL,
                    device_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    os TEXT NOT NULL,
                    control_code TEXT NOT NULL,
                    host_pubkey TEXT NOT NULL,
                    controller_pubkey TEXT NOT NULL,
                    lan_ips_json TEXT NOT NULL,
                    last_seen_at INTEGER NOT NULL,
                    PRIMARY KEY (user_id, device_id),
                    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
                );
                """
            )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def register(self, username: str, password: str) -> dict[str, Any]:
        username = username.strip()
        if not USERNAME_RE.match(username):
            raise ValueError("用户名需为 3~32 位字母、数字、点、下划线或连字符")
        if len(password) < 6 or len(password) > 128:
            raise ValueError("密码长度需为 6~128 位")
        salt_hex, pw_hash = hash_password(password)
        now = int(time.time())
        with self._lock:
            try:
                cur = self._conn.execute(
                    "INSERT INTO users (username, salt_hex, password_hash, created_at) VALUES (?, ?, ?, ?)",
                    (username, salt_hex, pw_hash, now),
                )
                user_id = cur.lastrowid
                self._conn.commit()
            except sqlite3.IntegrityError:
                raise LookupError("该用户名已存在")
        return self._issue_token(int(user_id), username)

    def login(self, username: str, password: str) -> dict[str, Any]:
        username = username.strip()
        with self._lock:
            row = self._conn.execute(
                "SELECT id, username, salt_hex, password_hash FROM users WHERE username = ?",
                (username,),
            ).fetchone()
        if row is None or not verify_password(password, row["salt_hex"], row["password_hash"]):
            raise PermissionError("用户名或密码错误")
        return self._issue_token(int(row["id"]), str(row["username"]))

    def _issue_token(self, user_id: int, username: str) -> dict[str, Any]:
        raw_token = secrets.token_hex(32)
        now = int(time.time())
        expires = now + TOKEN_TTL_SEC
        with self._lock:
            self._conn.execute(
                "INSERT INTO tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                (hash_token(raw_token), user_id, now, expires),
            )
            self._conn.commit()
        return {"token": raw_token, "username": username, "expiresAt": expires}

    def auth_user(self, raw_token: str) -> tuple[int, str] | None:
        if not raw_token:
            return None
        now = int(time.time())
        with self._lock:
            row = self._conn.execute(
                """
                SELECT u.id, u.username, t.expires_at
                FROM tokens t JOIN users u ON u.id = t.user_id
                WHERE t.token_hash = ?
                """,
                (hash_token(raw_token),),
            ).fetchone()
            if row is None:
                return None
            if int(row["expires_at"]) < now:
                self._conn.execute("DELETE FROM tokens WHERE token_hash = ?", (hash_token(raw_token),))
                self._conn.commit()
                return None
            return int(row["id"]), str(row["username"])

    def logout(self, raw_token: str) -> None:
        if not raw_token:
            return
        with self._lock:
            self._conn.execute("DELETE FROM tokens WHERE token_hash = ?", (hash_token(raw_token),))
            self._conn.commit()

    def heartbeat(self, user_id: int, payload: dict[str, Any]) -> list[dict[str, Any]]:
        device_id = str(payload.get("deviceId") or "").strip()[:64]
        name = str(payload.get("name") or "Unknown").strip()[:80]
        os_name = str(payload.get("os") or "").strip()[:80]
        control_code = re.sub(r"\D+", "", str(payload.get("controlCode") or ""))[:12]
        host_pubkey = str(payload.get("hostPubkey") or "").strip().lower()
        controller_pubkey = str(payload.get("controllerPubkey") or "").strip().lower()
        raw_ips = payload.get("lanIps") or []
        lan_ips = [str(ip).strip()[:64] for ip in raw_ips if isinstance(ip, str) and ip.strip()][:8]

        if not device_id:
            raise ValueError("deviceId 不能为空")
        if host_pubkey and not HEX64_RE.match(host_pubkey):
            raise ValueError("hostPubkey 格式无效")
        if controller_pubkey and not HEX64_RE.match(controller_pubkey):
            raise ValueError("controllerPubkey 格式无效")

        now = int(time.time())
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO devices (
                    user_id, device_id, name, os, control_code,
                    host_pubkey, controller_pubkey, lan_ips_json, last_seen_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, device_id) DO UPDATE SET
                    name = excluded.name,
                    os = excluded.os,
                    control_code = CASE WHEN excluded.control_code != '' THEN excluded.control_code ELSE devices.control_code END,
                    host_pubkey = CASE WHEN excluded.host_pubkey != '' THEN excluded.host_pubkey ELSE devices.host_pubkey END,
                    controller_pubkey = CASE WHEN excluded.controller_pubkey != '' THEN excluded.controller_pubkey ELSE devices.controller_pubkey END,
                    lan_ips_json = excluded.lan_ips_json,
                    last_seen_at = excluded.last_seen_at
                """,
                (
                    user_id,
                    device_id,
                    name,
                    os_name,
                    control_code,
                    host_pubkey,
                    controller_pubkey,
                    json.dumps(lan_ips),
                    now,
                ),
            )
            self._conn.commit()
        return self.list_devices(user_id, now=now)

    def list_devices(self, user_id: int, now: int | None = None) -> list[dict[str, Any]]:
        ts = now if now is not None else int(time.time())
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT device_id, name, os, control_code, host_pubkey, controller_pubkey, lan_ips_json, last_seen_at
                FROM devices
                WHERE user_id = ?
                ORDER BY last_seen_at DESC, name ASC
                """,
                (user_id,),
            ).fetchall()
        out = []
        for r in rows:
            last_seen = int(r["last_seen_at"])
            try:
                lan_ips = json.loads(r["lan_ips_json"])
            except Exception:
                lan_ips = []
            out.append(
                {
                    "deviceId": r["device_id"],
                    "name": r["name"],
                    "os": r["os"],
                    "controlCode": r["control_code"],
                    "hostPubkey": r["host_pubkey"],
                    "controllerPubkey": r["controller_pubkey"],
                    "lanIps": lan_ips,
                    "lastSeenAt": last_seen,
                    "online": (ts - last_seen) <= ONLINE_TTL_SEC,
                }
            )
        return out

    def remove_device(self, user_id: int, device_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute(
                "DELETE FROM devices WHERE user_id = ? AND device_id = ?",
                (user_id, device_id),
            )
            self._conn.commit()
            return cur.rowcount > 0


def make_handler(store: NearaStore, allow_register: bool = ALLOW_REGISTER):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            if os.environ.get("NEARA_QUIET_LOG") != "1":
                super().log_message(fmt, *args)

        def _send_json(self, status: int, body: dict[str, Any]) -> None:
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _read_json(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 256 * 1024:
                return {}
            raw = self.rfile.read(length)
            return json.loads(raw.decode("utf-8"))

        def _bearer(self) -> str:
            auth = self.headers.get("Authorization", "")
            if auth.lower().startswith("bearer "):
                return auth[7:].strip()
            return ""

        def do_GET(self) -> None:
            path = urlparse(self.path).path
            if path in ("/health", "/healthz"):
                self._send_json(HTTPStatus.OK, {"ok": True, "service": "neara-account", "version": "2.0.0"})
                return
            if path in ("/api/devices", "/api/v1/devices"):
                user = store.auth_user(self._bearer())
                if not user:
                    self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "未登录或登录已过期"})
                    return
                self._send_json(HTTPStatus.OK, {"username": user[1], "devices": store.list_devices(user[0])})
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "not found"})

        def do_POST(self) -> None:
            path = urlparse(self.path).path
            try:
                body = self._read_json()
            except Exception:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "无效 JSON 请求体"})
                return

            if path in ("/api/auth/register", "/api/v1/auth/register"):
                if not allow_register:
                    self._send_json(HTTPStatus.FORBIDDEN, {"error": "当前服务器已关闭新用户注册"})
                    return
                try:
                    res = store.register(str(body.get("username") or ""), str(body.get("password") or ""))
                    self._send_json(HTTPStatus.CREATED, res)
                except ValueError as e:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                except LookupError as e:
                    self._send_json(HTTPStatus.CONFLICT, {"error": str(e)})
                return

            if path in ("/api/auth/login", "/api/v1/auth/login"):
                try:
                    res = store.login(str(body.get("username") or ""), str(body.get("password") or ""))
                    self._send_json(HTTPStatus.OK, res)
                except PermissionError as e:
                    self._send_json(HTTPStatus.UNAUTHORIZED, {"error": str(e)})
                return

            if path in ("/api/auth/logout", "/api/v1/auth/logout"):
                store.logout(self._bearer())
                self._send_json(HTTPStatus.OK, {"ok": True})
                return

            if path in ("/api/devices/heartbeat", "/api/v1/devices/heartbeat"):
                user = store.auth_user(self._bearer())
                if not user:
                    self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "未登录或登录已过期"})
                    return
                try:
                    devices = store.heartbeat(user[0], body)
                    self._send_json(HTTPStatus.OK, {"username": user[1], "devices": devices})
                except ValueError as e:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": "not found"})

        def do_DELETE(self) -> None:
            path = urlparse(self.path).path
            for prefix in ("/api/devices/", "/api/v1/devices/"):
                if path.startswith(prefix):
                    user = store.auth_user(self._bearer())
                    if not user:
                        self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "未登录或登录已过期"})
                        return
                    device_id = path[len(prefix):].strip()
                    removed = store.remove_device(user[0], device_id)
                    self._send_json(HTTPStatus.OK, {"ok": removed, "devices": store.list_devices(user[0])})
                    return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "not found"})

    return Handler


def main() -> None:
    host = os.environ.get("NEARA_BIND_HOST", "0.0.0.0")
    port = int(os.environ.get("NEARA_PORT", "8443"))
    db_path = os.environ.get("NEARA_DB_PATH", "/data/neara_account.db")
    store = NearaStore(db_path)
    srv = ThreadingHTTPServer((host, port), make_handler(store))
    print(f"[neara-account] listening on http://{host}:{port} (db={db_path}, allow_register={ALLOW_REGISTER})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
        store.close()


if __name__ == "__main__":
    main()
