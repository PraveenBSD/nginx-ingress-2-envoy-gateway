"""Lab only. Echo the raw upstream request target, without decoding it."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json


class Echo(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        # Legacy fixed response comes from the application, not a snippet.
        if self.path == "/fixed":
            message = b"Maintenance window"
            self.send_response(503)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(message)))
            self.send_header("X-Lab-Origin", "app")
            self.end_headers()
            self.wfile.write(message)
            return
        size = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(size)
        payload = json.dumps({
            "target": self.requestline.split()[1],
            "protocol": self.request_version,
            "bytes": len(body),
            "source": self.headers.get("X-Lab-Source"),
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    do_POST = do_GET


ThreadingHTTPServer(("0.0.0.0", 8080), Echo).serve_forever()
