"""Serves the page with live flights on http://127.0.0.1:8080. Needs only Python 3."""
import json
import os
import threading
import time
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parent / "public"
SOURCES = {  # the tower, and a radius of 40 nautical miles
    "adsb.fi": "https://opendata.adsb.fi/api/v3/lat/47.37/lon/8.60/dist/40",
    "adsb.lol": "https://api.adsb.lol/v2/point/47.37/8.60/40",
}
SOURCE = os.environ.get("SOURCE", "adsb.fi")
EVERY = int(os.environ.get("EVERY", "10"))  # seconds between two requests to the source
HEADERS = {"User-Agent": "flight-viewer"}
if SOURCE == "adsb.lol" and os.environ.get("ADSB_LOL_KEY"):
    HEADERS["x-api-key"] = os.environ["ADSB_LOL_KEY"]

lock = threading.Lock()
cache = {"ac": [], "at": 0.0, "next": 0.0, "error": "no data yet"}


def flights():
    """The last answer, fetched again when it is too old. The lock keeps it to one request at a time."""
    with lock:
        if time.monotonic() >= cache["next"]:
            wait = EVERY
            try:
                request = urllib.request.Request(SOURCES[SOURCE], headers=HEADERS)
                with urllib.request.urlopen(request, timeout=8) as answer:
                    cache.update(ac=json.load(answer)["ac"], at=time.monotonic(), error=None)
            except Exception as e:
                wait = 60  # refused requests count towards the limit too
                if isinstance(e, urllib.error.HTTPError):
                    retry = e.headers.get("Retry-After", "")
                    wait = max(wait, int(retry) if retry.isdigit() else 0)
                cache["error"] = str(e)
                print(f"{SOURCE}: {e}, next try in {wait} s")
            cache["next"] = time.monotonic() + wait
        return {"source": SOURCE, "error": cache["error"], "age": time.monotonic() - cache["at"], "ac": cache["ac"]}


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/flights":
            self.reply("application/json", json.dumps(flights()))
        elif path == "/live.js":
            self.reply("text/javascript; charset=utf-8", (HERE / "live.js").read_text("utf-8"))
        elif path == "/":
            page = (PUBLIC / "index.html").read_text("utf-8")
            self.reply("text/html; charset=utf-8", page.replace("</body>", '<script src="/live.js"></script>\n</body>'))
        else:
            super().do_GET()

    def reply(self, kind, text):
        body = text.encode()
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


print(f"http://127.0.0.1:8080, flights from {SOURCE} every {EVERY} s")
ThreadingHTTPServer(("127.0.0.1", 8080), partial(Handler, directory=PUBLIC)).serve_forever()
