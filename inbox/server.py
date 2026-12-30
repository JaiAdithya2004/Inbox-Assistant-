"""Read-only viewer for out/results.json. It cannot send anything.  Run:  python -m inbox.server"""
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROUTES = {
    "/": (ROOT / "web" / "index.html", "text/html; charset=utf-8"),
    "/app.js": (ROOT / "web" / "app.js", "text/javascript; charset=utf-8"),
    "/api/results": (ROOT / "out" / "results.json", "application/json; charset=utf-8"),
}
CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'"


class Viewer(BaseHTTPRequestHandler):
    def do_GET(self):
        # Reject other Host headers so a web page cannot reach this through DNS rebinding.
        if not re.fullmatch(r"(localhost|127\.0\.0\.1)(:\d+)?", self.headers.get("Host", "")):
            return self._send(403, b"")
        route = ROUTES.get(self.path)
        if not route:
            return self._send(404, b"Not found")
        file, content_type = route
        if not file.exists():
            return self._send(404, b'No results yet. Run "python -m inbox" first.')
        self._send(200, file.read_bytes(), {
            "Content-Type": content_type, "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff"})

    def _send(self, status, body, headers=None):
        self.send_response(status)
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT") or 3000)
    print(f"Inbox viewer: http://localhost:{port}", flush=True)
    try:
        ThreadingHTTPServer(("127.0.0.1", port), Viewer).serve_forever()
    except KeyboardInterrupt:
        pass
