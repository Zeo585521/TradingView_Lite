"""Loopback preview and no-database, fixed-upstream quote relay."""
from collections import deque
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import threading
import time
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parents[1] / 'web'


def parse_symbols(value):
    symbols = list(dict.fromkeys(value.split(',')))
    if not 1 <= len(symbols) <= 21 or any(not re.fullmatch(r'\d{4,6}', code, flags=re.ASCII) for code in symbols):
        raise ValueError('Expected 1-21 valid TWSE security codes')
    return symbols


class QuoteRelay:
    def __init__(self):
        self.lock = threading.Lock()
        self.cache = {}
        self.calls = deque()

    def fetch(self, symbols):
        key = ','.join(sorted(symbols))
        with self.lock:
            now = time.monotonic()
            cached = self.cache.get(key)
            if cached and now-cached[0] < 4.5:
                return cached[1]
            while self.calls and now-self.calls[0] >= 5:
                self.calls.popleft()
            if len(self.calls) >= 20:
                raise ValueError('Quote request limit: 20 requests per 5 seconds')
            self.calls.append(now)
            query = urlencode({'ex_ch':'|'.join('tse_%s.tw' % code for code in symbols), 'json':'1','delay':'0'})
            # Fixed public upstream, strict TLS verification, no cookies or tokens.
            with urlopen('https://mis.twse.com.tw/stock/api/getStockInfo.jsp?'+query, timeout=7) as response:
                body = response.read(2_000_000)
            data = json.loads(body)
            if data.get('rtcode') != '0000' or not isinstance(data.get('msgArray'), list):
                raise ValueError('Upstream did not return valid quote data')
            fields = ('c','n','d','t','z','o','h','l','y','v')
            filtered = []
            for item in data['msgArray']:
                quote = {name:item.get(name) for name in fields}
                trade = item.get('trade')
                if isinstance(trade,dict):
                    quote['trade'] = {name:trade.get(name) for name in ('t','z')}
                filtered.append(quote)
            body = json.dumps({'rtcode':'0000','msgArray':filtered},ensure_ascii=False).encode('utf-8')
            self.cache[key] = (time.monotonic(), body)
            if len(self.cache) > 32:
                oldest = min(self.cache, key=lambda item:self.cache[item][0])
                self.cache.pop(oldest)
            return body


def create_server(port=8765):
    relay = QuoteRelay()

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def send_json(self, status, data):
            body = data if isinstance(data, bytes) else json.dumps(data).encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type','application/json; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Content-Length',str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            host = self.headers.get('Host','')
            valid_hosts = {'127.0.0.1:%s' % self.server.server_port, 'localhost:%s' % self.server.server_port}
            if host not in valid_hosts:
                self.send_error(403)
                return
            path = urlsplit(self.path).path
            if path == '/api/health':
                self.send_json(200,{'app':'tradingview-lite-data-v1'})
                return
            if path == '/api/quotes':
                origin = self.headers.get('Origin')
                if origin and origin not in {'http://'+item for item in valid_hosts}:
                    self.send_json(403,{'error':'Origin not allowed'})
                    return
                try:
                    values = parse_qs(urlsplit(self.path).query)
                    symbols = parse_symbols(values.get('symbols',[''])[0])
                    body = relay.fetch(symbols)
                    self.send_json(200,body)
                except ValueError as exc:
                    self.send_json(400,{'error':str(exc)})
                except Exception:
                    self.send_json(502,{'error':'TWSE quote request failed; retain last valid data'})
                return
            target = Path(self.translate_path(self.path)).resolve()
            if not target.is_relative_to(ROOT.resolve()):
                self.send_error(403)
                return
            if target.is_dir() and not (target/'index.html').is_file():
                self.send_error(404)
                return
            super().do_GET()

        def guess_type(self, path):
            return 'text/javascript' if path.endswith('.mjs') else super().guess_type(path)

    server = ThreadingHTTPServer(('127.0.0.1',port), partial(Handler,directory=str(ROOT)))
    server.daemon_threads = True
    return server


def run(port=8765, no_browser=False):
    server = create_server(port)
    url = 'http://127.0.0.1:%s/' % server.server_port
    print('TradingView Lite:',url,flush=True)
    print('No database. Press Ctrl+C to stop.',flush=True)
    if not no_browser:
        threading.Timer(.3,lambda:webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0
