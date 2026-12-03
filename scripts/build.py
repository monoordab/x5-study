"""Builds public/index.html from the app page (app/x5-study.html) and adds the PWA and account bits.

Run after any change to the app page:  python build.py
"""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "app" / "x5-study.html"

body = SRC.read_text(encoding="utf-8")
# the page's own <title>/<meta claude:...> live in the body for the artifact; lift the title into <head>
body = re.sub(r"<title>.*?</title>\s*", "", body, count=1)
body = body.replace('<meta name="claude:viewport-fit-sides" content="cover">\n', "")

head = """<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>X5 Plan</title>
<meta name="description" content="برنامج الدراسة اليومي: لغات، برمجة، ديني، وقراءة">
<meta name="theme-color" content="#010309">
<link rel="manifest" href="manifest.webmanifest">
<script>window.X5_DEFAULT_PLAN='basic'</script>
<link rel="icon" type="image/png" href="icons/favicon.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="X5 Plan">
<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}</style>
</head>
<body>
"""

tail = """
<script src="sync.js"></script>
<script src="groups.js"></script>
<script src="outings.js"></script>
<script src="board.js"></script>
<script src="khatma.js"></script>
<script src="admin.js"></script>
<script src="share.js"></script>
<script>
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
</script>
</body>
</html>
"""

(ROOT / "public" / "index.html").write_text(head + body + tail, encoding="utf-8")
print("built index.html,", len(head + body + tail), "chars")
