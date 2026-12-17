"""Integration test on a temporary PocketBase database (never the live database).

Usage: python scripts/test-attendance-periods.py <path-to-pocketbase-executable>
"""
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request


executable = str(Path(sys.argv[1]).resolve())
root = Path(__file__).resolve().parents[1]
flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0

with tempfile.TemporaryDirectory(prefix="attendance-periods-") as temp:
    folder = Path(temp)
    migrations = folder / "migrations"
    migrations.mkdir()
    (migrations / "1_fixture.js").write_text('''migrate(app => {
      const users = app.findCollectionByNameOrId("users");
      users.fields.add(new TextField({name:"role"})); app.save(users);
      app.save(new Collection({name:"factories",type:"base",fields:[{name:"name",type:"text"}]}));
      app.save(new Collection({name:"attendance",type:"base",fields:[
        {name:"user",type:"text"},{name:"date",type:"date"},{name:"company",type:"text"},
        {name:"hc_hours",type:"number"},{name:"ot_hours",type:"number"}
      ], listRule:'user = @request.auth.id', viewRule:'user = @request.auth.id',
      createRule:'@request.auth.id != "" && user = @request.auth.id',
      updateRule:'user = @request.auth.id', deleteRule:'user = @request.auth.id'}));
    },()=>{});''', encoding="utf-8")
    shutil.copyfile(root / "pb_migrations/1790457300_attendance_periods.js", migrations / "2_periods.js")
    args = [f"--dir={folder / 'data'}", f"--migrationsDir={migrations}"]
    def command(*parts):
        subprocess.run([executable, *parts, *args], check=True, capture_output=True, creationflags=flags)
    command("migrate", "up")
    command("superuser", "upsert", "test@example.com", "test-password-123456")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = subprocess.Popen([executable, "serve", f"--http=127.0.0.1:{port}", *args],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)
    base = f"http://127.0.0.1:{port}/api"
    def request(method, path, body=None, token="", allowed=(200,)):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(base + path, data=data, method=method,
            headers={"Content-Type": "application/json", "Authorization": token})
        try:
            response = urllib.request.urlopen(req, timeout=5)
        except urllib.error.HTTPError as error:
            response = error
        raw = response.read().decode()
        assert response.status in allowed, (method, path, response.status, raw)
        return json.loads(raw) if raw else None
    try:
        for _ in range(100):
            try:
                request("GET", "/health")
                break
            except (OSError, urllib.error.URLError):
                time.sleep(.1)
        admin = request("POST", "/collections/_superusers/auth-with-password",
                        {"identity":"test@example.com", "password":"test-password-123456"})["token"]
        user = request("POST", "/collections/users/records", {"email":"worker@example.com",
            "password":"worker-password-123", "passwordConfirm":"worker-password-123", "role":"user"}, admin)
        token = request("POST", "/collections/users/auth-with-password",
                        {"identity":"worker@example.com", "password":"worker-password-123"})["token"]
        factory = request("POST", "/collections/factories/records", {"name":"Factory A"}, admin)
        path = "/collections/attendance_periods/records"
        payload = {"user":user["id"], "factory":factory["id"], "company":"Factory A", "join_date":"2026-01-01"}
        first = request("POST", path, payload, token)
        request("POST", path, {**payload, "user":"anotherworker01"}, token, (400,))
        request("POST", path, payload, token, (400,))  # Only one open period.
        attendance = "/collections/attendance/records"
        row = {"user":user["id"], "period":first["id"], "company":"Factory A", "date":"2026-01-10", "hc_hours":8}
        request("POST", attendance, {**row, "date":"2025-12-31"}, token, (400,))
        request("POST", attendance, {**row, "company":"Factory B"}, token, (400,))
        record = request("POST", attendance, row, token)
        request("POST", attendance, row, token, (400,))  # Duplicate day.
        close = {"leave_date":"2026-01-10", "leave_reported_at":"2026-01-11"}
        request("PATCH", path + "/" + first["id"], close, token, (400,))  # Existing work on leave date.
        close["leave_date"] = "2026-01-11"
        request("PATCH", path + "/" + first["id"], close, token)
        request("PATCH", attendance + "/" + record["id"], {"hc_hours":9}, token, (400,))
        request("DELETE", attendance + "/" + record["id"], token=token, allowed=(400,))
        request("POST", attendance, {**row, "date":"2026-01-12"}, token, (400,))
        request("POST", path, {**payload, "join_date":"2026-01-10"}, token, (400,))  # Overlap.
        second = request("POST", path, {**payload, "join_date":"2026-01-11"}, token)  # Return to same factory.
        request("POST", attendance, {**row, "period":second["id"], "date":"2026-01-11"}, token)
        request("PATCH", path + "/" + second["id"], {"company":"Changed", **close, "leave_date":"2026-01-12"}, token, (400,))
        request("GET", path, allowed=(200,))  # Anonymous sees no records.
        assert request("GET", path)["totalItems"] == 0
        assert request("GET", path, token=token)["totalItems"] == 2
        # SQL guards also protect writes bypassing the HTTP API.
        with sqlite3.connect(folder / "data/data.db") as db:
            try:
                db.execute("UPDATE attendance SET period=? WHERE id=?", (second["id"], record["id"]))
            except sqlite3.IntegrityError:
                pass
            else:
                raise AssertionError("Attendance can be moved between periods")
            assert db.execute("PRAGMA quick_check").fetchone()[0] == "ok"
        db.close()
        print("PASS: single open period, overlap, leave boundary, read-only history, new period, ownership and SQL guards")
    finally:
        server.terminate()
        server.wait(timeout=10)
