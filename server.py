"""Local server for Sandevistan Web.

Same as `python -m http.server`, but:
- tells the browser not to reuse old copies of the files (otherwise, after an update, the browser
  can keep running an older script next to new ones);
- accepts POST /api/defaults from this computer only, and saves the settings it receives as
  defaults.json next to index.html (the page loads that file at start as its default settings);
- accepts POST /api/layout the same way (edit mode: edited names, tooltips and order) and saves
  it as layout.json;
- accepts POST /api/sound?name=on|off|psy&ext=mp3|wav|... the same way (an audio file as the body)
  and keeps it as the default sound in sounds/ (listed in sounds/sounds.json).

Usage: python server.py [port]
"""
import http.server
import json
import os
import sys
import urllib.parse

MAX_BODY = 64 * 1024
MAX_LAYOUT = 512 * 1024
DEFAULTS_FILE = 'defaults.json'
LAYOUT_FILE = 'layout.json'
MAX_SOUND = 20 * 1024 * 1024
SOUND_DIR = 'sounds'
SOUND_NAMES = ('on', 'off', 'psy')
SOUND_EXTS = ('mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'webm', 'opus')


def valid_layout(data):
    """{ text: { ko: {key: text}, en: {...} }, order: { container: [item, ...] } } with short strings only."""
    if not isinstance(data, dict) or set(data) - {'text', 'order'}:
        return False
    text, order = data.get('text', {}), data.get('order', {})
    if not isinstance(text, dict) or set(text) - {'ko', 'en'} or not isinstance(order, dict):
        return False
    for entries in text.values():
        if not isinstance(entries, dict) or not all(
                isinstance(k, str) and len(k) < 80 and isinstance(v, str) and len(v) < 2000 for k, v in entries.items()):
            return False
    return all(isinstance(k, str) and len(k) < 80 and isinstance(v, list) and len(v) < 200
               and all(isinstance(x, str) and len(x) < 80 for x in v) for k, v in order.items())


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()

    def _reply(self, code, obj):
        body = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path not in ('/api/defaults', '/api/layout', '/api/sound'):
            return self._reply(404, {'ok': False, 'error': 'not found'})
        # only pages served by this server on this computer may save (no other site can)
        port = self.server.server_address[1]
        origin = self.headers.get('Origin', '')
        if origin not in (f'http://localhost:{port}', f'http://127.0.0.1:{port}'):
            return self._reply(403, {'ok': False, 'error': 'forbidden origin'})
        if url.path == '/api/sound':
            return self._save_sound(urllib.parse.parse_qs(url.query))
        layout = self.path == '/api/layout'
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0 or length > (MAX_LAYOUT if layout else MAX_BODY):
            return self._reply(400, {'ok': False, 'error': 'bad size'})
        try:
            data = json.loads(self.rfile.read(length).decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            return self._reply(400, {'ok': False, 'error': 'bad json'})
        if layout:
            if not valid_layout(data):
                return self._reply(400, {'ok': False, 'error': 'bad layout'})
            self._write(LAYOUT_FILE, data)
            return self._reply(200, {'ok': True, 'file': LAYOUT_FILE})
        # a flat object of setting name -> number / text / true-false only
        if not isinstance(data, dict) or not all(
                isinstance(k, str) and len(k) < 64 and isinstance(v, (int, float, str, bool)) and not (isinstance(v, str) and len(v) > 64)
                for k, v in data.items()):
            return self._reply(400, {'ok': False, 'error': 'bad settings'})
        self._write(DEFAULTS_FILE, data)
        return self._reply(200, {'ok': True, 'file': DEFAULTS_FILE, 'count': len(data)})

    def _save_sound(self, query):
        name = (query.get('name') or [''])[0]
        ext = (query.get('ext') or [''])[0].lower()
        if name not in SOUND_NAMES or ext not in SOUND_EXTS:
            return self._reply(400, {'ok': False, 'error': 'bad sound name'})
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0 or length > MAX_SOUND:
            return self._reply(400, {'ok': False, 'error': 'bad size'})
        data = self.rfile.read(length)
        os.makedirs(SOUND_DIR, exist_ok=True)
        file = f'{name}.{ext}'
        tmp = os.path.join(SOUND_DIR, file + '.tmp')
        with open(tmp, 'wb') as f:
            f.write(data)
        os.replace(tmp, os.path.join(SOUND_DIR, file))
        for other in SOUND_EXTS:   # an older default with another file type
            if other != ext and os.path.exists(os.path.join(SOUND_DIR, f'{name}.{other}')):
                os.remove(os.path.join(SOUND_DIR, f'{name}.{other}'))
        listing = os.path.join(SOUND_DIR, 'sounds.json')
        try:
            with open(listing, encoding='utf-8') as f:
                files = json.load(f)
            if not isinstance(files, dict):
                files = {}
        except (OSError, ValueError):
            files = {}
        files[name] = file
        self._write(listing, {k: v for k, v in files.items() if k in SOUND_NAMES})
        return self._reply(200, {'ok': True, 'file': f'{SOUND_DIR}/{file}'})

    @staticmethod
    def _write(name, data):
        tmp = name + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        os.replace(tmp, name)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    with http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler) as srv:
        print(f'Serving http://localhost:{port}  (close this window to stop)')
        srv.serve_forever()


if __name__ == '__main__':
    main()
