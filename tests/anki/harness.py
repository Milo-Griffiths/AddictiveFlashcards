"""A real Anki collection behind the real AnkiConnect add-on, for the mirror tests (tests/mirror.e2e.test.js).

Runs the add-on's own request handlers (legacy at /, JSON-RPC v1 at /api/v1) over a pip-installed Anki
collection, the way the add-on's own test suite does, without starting Anki's window. `--old` behaves like
AnkiConnect before its 2026 rewrite: no /api/v1, and setSpecificValueOfCard / insertReviews write the card
and the review log directly, as those versions did.

POST /__ctl {"py": "..."} runs Python with `col` (the collection) in scope and returns `out`. The clock is
whatever libfaketime says (FAKETIME_TIMESTAMP_FILE, re-read on every call), so tests can move days.

Usage: python harness.py --addon /path/to/anki-connect --port 8765 [--old]
"""
import argparse, json, os, sys, tempfile, traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from types import SimpleNamespace

ap = argparse.ArgumentParser()
ap.add_argument('--addon', required=True)
ap.add_argument('--port', type=int, default=8765)
ap.add_argument('--old', action='store_true')
args = ap.parse_args()
os.environ.setdefault('QT_QPA_PLATFORM', 'offscreen')
sys.path.insert(0, args.addon)

import anki.lang
anki.lang.set_lang('en')
from anki.collection import Collection
import aqt
import concurrent.futures
import aqt.operations
from plugin import AnkiConnect, compat, util
from plugin.services import Services

state = {}

def open_collection():
    if state.get('col'):
        state['col'].close()
    path = os.path.join(tempfile.mkdtemp(), 'collection.anki2')
    col = Collection(path)
    owner = AnkiConnect()
    runtime = owner.runtime
    runtime._collection, runtime._session, runtime.profile_name = col, 'test-session', 'test'
    runtime.active_reviewer_card = None
    service = Services(runtime, col, 'test-session')
    work, timers = [], []
    mw = SimpleNamespace(col=col, pm=SimpleNamespace(name='test'), reviewer=None, state='deckBrowser', _background_op_count=0,
                         addonManager=SimpleNamespace(getConfig=lambda module: {**util.DEFAULT_CONFIG, 'webCorsOriginList': ['*']}))
    def inc(): mw._background_op_count += 1
    def dec(): mw._background_op_count -= 1
    mw._increase_background_ops, mw._decrease_background_ops = inc, dec
    def background(task, on_done, **kwargs):
        def run():
            f = concurrent.futures.Future()
            try: f.set_result(task())
            except Exception as e: f.set_exception(e)
            on_done(f)
        work.append(run)
    mw.taskman = SimpleNamespace(run_in_background=background, run_on_main=work.append)
    mw.reset = lambda: None
    aqt.mw = mw
    aqt.operations.on_op_finished = lambda mw, change, initiator=None: None
    runtime.schedule = timers.append
    runtime.schedule_later = timers.append
    runtime.operations.schedule = timers.append
    runtime.current_session()
    def drain():
        while timers or work:
            (work if work else timers).pop(0)()
    state.update(col=col, owner=owner, service=service, drain=drain)

def settle(deferred):
    state['drain']()
    if not deferred.done:
        raise RuntimeError('request did not finish')
    if deferred.error:
        raise deferred.error
    return deferred.value

# AnkiConnect before the rewrite (e.g. the AnkiWeb release of 2024-2025): these two wrote straight to the card / revlog.
def old_set_specific(p):
    col = state['col']
    keys, values = p.get('keys'), p.get('newValues')
    if not isinstance(keys, list) or not isinstance(values, list) or len(keys) != len(values):
        return False
    for k in keys:
        if k in ['did', 'id', 'ivl', 'lapses', 'left', 'mod', 'nid', 'odid', 'odue', 'ord', 'queue', 'reps', 'type', 'usn'] and not p.get('warning_check'):
            return False
    try:
        card = col.get_card(int(p['card']))
        for k, v in zip(keys, values):
            setattr(card, k, v)
        card.flush()
        return [True]
    except Exception as e:
        return [[False, str(e)]]

def old_insert_reviews(p):
    rows = p.get('reviews') or []
    if rows:
        sql = 'insert into revlog(id,cid,usn,ease,ivl,lastIvl,factor,time,type) values ' + ','.join('(%s)' % ','.join(map(str, r)) for r in rows)
        state['col'].db.execute(sql)
    return None

OLD = {'setSpecificValueOfCard': old_set_specific, 'insertReviews': old_insert_reviews}

def legacy(req):
    if args.old and isinstance(req, dict):
        name = req.get('action')
        if name in OLD:
            try: return {'result': OLD[name](req.get('params') or {}), 'error': None}
            except Exception as e: return {'result': None, 'error': str(e)}
        if name == 'multi':
            out = []
            for a in (req.get('params') or {}).get('actions', []):
                r = legacy({**a, 'version': a.get('version', req.get('version', 6))})
                out.append(r)
            return {'result': out, 'error': None}
    return settle(state['owner'].handler_async(req))

def rpc(req):
    return settle(state['owner'].runtime.dispatcher.request(req, {'origin': '', 'allowed': True}))

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.end_headers()
    def reply(self, value, status=200):
        body = json.dumps(value).encode()
        self.send_response(status); self.cors()
        self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers()
        self.wfile.write(body)
    def do_POST(self):
        n = int(self.headers.get('content-length') or 0)
        raw = self.rfile.read(n)
        try:
            req = json.loads(raw or b'null')
            path = self.path.rstrip('/')
            if path == '/__ctl':
                if req.get('reset'):
                    open_collection()
                env = {'col': state['col'], 'out': None}
                exec(req.get('py') or '', env)
                return self.reply({'out': env['out']})
            if path == '/api/v1':
                if args.old:
                    return self.reply(None, 404)
                v = rpc(req)
                return self.reply(v) if v is not None else self.reply(None, 204)
            return self.reply(legacy(req))
        except Exception as e:
            traceback.print_exc()
            return self.reply({'result': None, 'error': 'harness: %s' % e}, 500)

open_collection()
print('ready', flush=True)
HTTPServer(('127.0.0.1', args.port), H).serve_forever()
