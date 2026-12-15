#!/usr/bin/env python3
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

from server import NearaStore, make_handler


class NearaAccountServerTest(unittest.TestCase):
    def setUp(self) -> None:
        os.environ["NEARA_QUIET_LOG"] = "1"
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp.name, "test.db")
        self.store = NearaStore(self.db_path)
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.store, allow_register=True))
        self.port = self.srv.server_address[1]
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.srv.shutdown()
        self.srv.server_close()
        self.store.close()
        self.tmp.cleanup()

    def _req(self, method: str, path: str, body=None, token: str | None = None):
        url = f"http://127.0.0.1:{self.port}{path}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))

    def test_register_login_heartbeat_and_same_account_pubkey_sync(self) -> None:
        # 1. Register & login
        st, reg = self._req("POST", "/api/v1/auth/register", {"username": "angus", "password": "secret123"})
        self.assertEqual(st, 201)
        token_a = reg["token"]

        st, login = self._req("POST", "/api/v1/auth/login", {"username": "angus", "password": "secret123"})
        self.assertEqual(st, 200)
        token_b = login["token"]

        # 2. Unauthorized heartbeat rejected
        st, _ = self._req("POST", "/api/v1/devices/heartbeat", {"deviceId": "dev-a"})
        self.assertEqual(st, 401)

        # 3. Mac & Windows report heartbeats with physical LAN IPs and controller pubkeys
        mac_ctrl_key = "a" * 64
        win_ctrl_key = "b" * 64
        st, hb_mac = self._req(
            "POST",
            "/api/v1/devices/heartbeat",
            {
                "deviceId": "mac-01",
                "name": "Angus Mac Mini",
                "os": "macOS",
                "controlCode": "356943",
                "hostPubkey": "1" * 64,
                "controllerPubkey": mac_ctrl_key,
                "lanIps": ["192.168.31.145"],
            },
            token=token_a,
        )
        self.assertEqual(st, 200)
        self.assertEqual(len(hb_mac["devices"]), 1)

        st, hb_win = self._req(
            "POST",
            "/api/v1/devices/heartbeat",
            {
                "deviceId": "win-01",
                "name": "WORKSTATION-01",
                "os": "Windows 11",
                "controlCode": "197997",
                "hostPubkey": "2" * 64,
                "controllerPubkey": win_ctrl_key,
                "lanIps": ["192.168.31.63"],
            },
            token=token_b,
        )
        self.assertEqual(st, 200)
        self.assertEqual(len(hb_win["devices"]), 2)
        by_id = {d["deviceId"]: d for d in hb_win["devices"]}
        self.assertTrue(by_id["mac-01"]["online"])
        self.assertEqual(by_id["mac-01"]["controllerPubkey"], mac_ctrl_key)
        self.assertEqual(by_id["mac-01"]["lanIps"], ["192.168.31.145"])
        self.assertEqual(by_id["win-01"]["controlCode"], "197997")

        # 4. Remove device & logout
        st, rem = self._req("DELETE", "/api/v1/devices/win-01", token=token_a)
        self.assertEqual(st, 200)
        self.assertEqual(len(rem["devices"]), 1)

        st, _ = self._req("POST", "/api/v1/auth/logout", token=token_a)
        self.assertEqual(st, 200)
        st, _ = self._req("GET", "/api/v1/devices", token=token_a)
        self.assertEqual(st, 401)


if __name__ == "__main__":
    unittest.main()
