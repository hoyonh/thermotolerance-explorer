#!/usr/bin/env python3
"""Static preview of Thermotolerance Explorer."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import webbrowser

ROOT = Path(__file__).resolve().parents[1] / 'dist'
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        if not self.path.startswith('/data/'):
            self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *args):
        pass

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8874)
    parser.add_argument('--lan', action='store_true', help='Allow a phone on the same Wi-Fi')
    parser.add_argument('--open', action='store_true')
    args = parser.parse_args()
    address = '0.0.0.0' if args.lan else '127.0.0.1'
    handler = partial(Handler, directory=str(ROOT))
    try:
        server = ThreadingHTTPServer((address, args.port), handler)
    except OSError:
        server = ThreadingHTTPServer((address, 0), handler)
    port = server.server_address[1]
    url = f'http://127.0.0.1:{port}/'
    print('Thermotolerance Explorer: '+url, flush=True)
    if args.lan:
        for interface in ('en0', 'en1'):
            r = subprocess.run(['ipconfig', 'getifaddr', interface], text=True, capture_output=True)
            if r.returncode == 0 and r.stdout.strip():
                print(f'Phone on the same Wi-Fi: http://{r.stdout.strip()}:{port}/', flush=True)
    print('Close this window or press Control-C to stop.', flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
if __name__ == '__main__':
    main()
