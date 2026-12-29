#!/usr/bin/env python3
"""Drive the Outdoor Adventure Oz WebView over DevTools + adb and measure main-thread long tasks / responsiveness."""
import sys, json, time, subprocess, urllib.request, re
import websocket
Q, OUT, PKG = sys.argv[1], sys.argv[2], sys.argv[3]
def adb(*a, t=60):
    try: return subprocess.run(['adb'] + list(a), capture_output=True, text=True, timeout=t).stdout
    except Exception as e: return 'ERR ' + str(e)
def shot(n): subprocess.run('adb exec-out screencap -p > "%s/%s.png"' % (OUT, n), shell=True, timeout=60)
pages = []
for i in range(30):
    try:
        pages = [p for p in json.load(urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5)) if p.get('type') == 'page']
        if pages: break
    except Exception as e: print('devtools wait', e)
    time.sleep(2)
print('pages', [(p.get('url'), p.get('title')) for p in pages])
ws = websocket.create_connection(pages[0]['webSocketDebuggerUrl'], timeout=120, suppress_origin=True)
mid = [0]; events = []
def send(method, params=None, timeout=60):
    mid[0] += 1; i = mid[0]; ws.send(json.dumps({'id': i, 'method': method, 'params': params or {}}))
    ws.settimeout(timeout); t0 = time.time()
    while True:
        m = json.loads(ws.recv())
        if m.get('id') == i: return m.get('result', m.get('error'))
        events.append(m)
        if time.time() - t0 > timeout: raise TimeoutError(method)
def ev(expr, timeout=60):
    r = send('Runtime.evaluate', {'expression': expr, 'returnByValue': True, 'awaitPromise': True}, timeout)
    return (r or {}).get('result', {}).get('value')
def ping():
    t = time.time()
    try: ev('1', timeout=30); return round(time.time() - t, 3)
    except Exception: return 30.0
INIT = """(()=>{ window.__lt=[]; window.__gaps=[];
 try{ new PerformanceObserver(l=>{ for(const e of l.getEntries()) window.__lt.push([Math.round(e.startTime),Math.round(e.duration)]); }).observe({type:'longtask',buffered:true}); }catch(e){}
 let last=performance.now(); (function f(t){ if(t-last>250) window.__gaps.push([Math.round(last),Math.round(t-last)]); last=t; requestAnimationFrame(f); })(last); })();"""
send('Runtime.enable'); send('Page.enable'); send('Log.enable')
send('Page.addScriptToEvaluateOnNewDocument', {'source': INIT + "if(!localStorage.getItem('oao-route-avoid'))localStorage.setItem('oao-route-avoid',JSON.stringify({mobile:true,fixed:true}));"})
send('Emulation.setGeolocationOverride', {'latitude': -26.688, 'longitude': 152.9603, 'accuracy': 8})
send('Page.reload', {'ignoreCache': False}); t0 = time.time()
ready = None
for i in range(240):
    time.sleep(0.5)
    try:
        if ev('window.__navReady===true', 10): ready = round(time.time() - t0, 1); break
    except Exception: pass
print('navReady after reload s', ready)
time.sleep(20)
res = {'ready_s': ready, 'ua': ev('navigator.userAgent'), 'sw': ev("navigator.serviceWorker&&navigator.serviceWorker.controller?'controlled':'none'"),
       'speech': ev("typeof window.speechSynthesis"), 'oaoBridge': ev("!!(window.OAOAndroid&&window.OAOAndroid.keepScreenOn)"), 'avoid': ev("localStorage.getItem('oao-route-avoid')")}
m0 = ev('performance.now()'); shot('01_launch')
# real Android tap on the Where to? bar (uiautomator node if exposed, else CSS rect * dpr + WebView offset)
rect = ev("(()=>{const r=document.getElementById('nav-where-q').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,dpr:devicePixelRatio,ih:innerHeight}})()")
adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); xml = adb('shell', 'cat', '/sdcard/ui.xml')
mm = re.search(r'resource-id="nav-where-q"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml)
if mm: x, y = (int(mm.group(1)) + int(mm.group(3))) // 2, (int(mm.group(2)) + int(mm.group(4))) // 2; how = 'uiautomator'
else:
    sz = re.search(r'(\d+)x(\d+)', adb('shell', 'wm', 'size')); H = int(sz.group(2)) if sz else 2400
    off = H - rect['ih'] * rect['dpr']; x, y = int(rect['x'] * rect['dpr']), int(rect['y'] * rect['dpr'] + max(0, off) / 2); how = 'css'
print('tap where-to at', x, y, how, rect)
adb('shell', 'input', 'tap', str(x), str(y)); time.sleep(1.5); shot('02_keyboard')
res['focused'] = ev("document.activeElement&&document.activeElement.id")
if res['focused'] != 'nav-where-q': ev("document.getElementById('nav-where-q').focus()"); time.sleep(1)
adb('shell', 'input', 'text', Q.replace(' ', '%s')); time.sleep(2.5); shot('03_typed')
m1 = ev('performance.now()')
res['typed'] = ev("document.getElementById('nav-where-q').value")
pings = []; tgo = time.time()
adb('shell', 'input', 'keyevent', '66')  # Enter / Go on the soft keyboard
done = None; states = []
for i in range(120):
    p = ping(); pings.append(p)
    try: s = ev("(()=>{const g=window.__navGo||{},w=window.__navWhere||{};return {t:Math.round(performance.now()),r:(g.routes||[]).length,c:!!g.computing,wb:!!w.busy,wm:(w.msg||'').slice(0,80),msg:(g.msg||'').slice(0,120)}})()", 30)
    except Exception as e: s = {'err': str(e)[:60]}
    states.append(s)
    if i in (2, 6, 12, 20): shot('04_go_%02d' % i)
    if s and s.get('r') and not s.get('c') and done is None: done = round(time.time() - tgo, 2)
    if done is not None and time.time() - tgo > done + 4: break
    time.sleep(0.4)
shot('05_routes')
m2 = ev('performance.now()')
lt = ev('window.__lt') or []; gaps = ev('window.__gaps') or []
def win(a, b): xs = [x for x in lt if a <= x[0] < b]; return {'n': len(xs), 'max': max([x[1] for x in xs] or [0]), 'over200': len([x for x in xs if x[1] > 200]), 'sum': sum(x[1] for x in xs)}
res.update({'launch': win(0, m0), 'typing': win(m1 - 99999 if False else m0, m1), 'go': win(m1, m2), 'go_worst': sorted([x for x in lt if m1 <= x[0] < m2], key=lambda x: -x[1])[:10],
            'go_gaps': [g for g in gaps if m1 <= g[0] < m2][:15], 'go_to_routes_s': done, 'ping_max_s': max(pings or [0]), 'pings': pings[:60], 'states': states[:6] + states[-3:],
            'info': ev("(()=>{const g=gfNavGo.info();return {routes:g.routes.map(r=>[r.label,r.min,r.km,r.hits,r.detour]),msg:g.msg}})()")})
# Start route + simulated drive a few fixes, then free drive
m3 = ev('performance.now()')
try:
    ev("document.getElementById('nav-go-start')&&document.getElementById('nav-go-start').click()"); time.sleep(3)
    cs = ev("gfNavGo.routeCoords()") or []
    for k in range(0, min(len(cs), 60), 2): ev("gfNavGo.simulateFix(%f,%f,8,null,14)" % (cs[k][0], cs[k][1])); time.sleep(0.25)
    shot('06_nav'); ev("gfNavGo.stop();gfNavGo.close()"); time.sleep(1)
    ev("document.getElementById('nav-gps-btn')&&document.getElementById('nav-gps-btn').click()"); time.sleep(6); shot('07_freedrive')
except Exception as e: res['nav_err'] = str(e)[:200]
m4 = ev('performance.now()'); lt = ev('window.__lt') or []
res['nav'] = win(m3, m4) if False else {'n': len([x for x in lt if m3 <= x[0] < m4]), 'max': max([x[1] for x in lt if m3 <= x[0] < m4] or [0])}
res['console'] = [ (e['params'].get('type'), ' '.join(str(a.get('value', a.get('description', '')))[:200] for a in e['params'].get('args', []))) for e in events if e.get('method') == 'Runtime.consoleAPICalled' and e['params'].get('type') in ('error', 'warning')][:40]
res['exceptions'] = [e['params']['exceptionDetails'].get('exception', {}).get('description', e['params']['exceptionDetails'].get('text'))[:300] for e in events if e.get('method') == 'Runtime.exceptionThrown'][:20]
res['log'] = [(e['params']['entry'].get('level'), e['params']['entry'].get('text', '')[:200], e['params']['entry'].get('url', '')[:100]) for e in events if e.get('method') == 'Log.entryAdded'][:40]
print(json.dumps(res, indent=1))
json.dump(res, open(OUT + '/smoke.json', 'w'), indent=1)
