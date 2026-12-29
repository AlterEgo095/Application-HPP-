"""Mesure le poids transféré (gzip) des chunks référencés par une page."""
import re
import gzip
import urllib.request

BASE = "http://localhost:3002"

def fetch(url):
    req = urllib.request.Request(url, headers={"Accept-Encoding": "gzip"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = r.read()
        if r.headers.get("Content-Encoding") == "gzip":
            return len(data)
        return len(gzip.compress(data))

for path in ["/", "/login"]:
    html = urllib.request.urlopen(BASE + path, timeout=30).read().decode("utf-8", "ignore")
    assets = set(re.findall(r'/(?:_next/static/[^"\']+\.(?:js|css))', html))
    js = [a for a in assets if a.endswith(".js")]
    css = [a for a in assets if a.endswith(".css")]
    js_size = sum(fetch(BASE + "/" + a) for a in js)
    css_size = sum(fetch(BASE + "/" + a) for a in css)
    print(f"{path}: {len(js)} JS chunks = {js_size/1024:.1f} KB gzip | {len(css)} CSS = {css_size/1024:.1f} KB gzip | total {(js_size+css_size)/1024:.1f} KB")
