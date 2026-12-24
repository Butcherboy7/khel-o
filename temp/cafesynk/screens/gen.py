import json, pathlib

root = pathlib.Path(__file__).parent
root.mkdir(exist_ok=True)

RED, INK, GREY, LINE, BG = "#D0463C", "#111318", "#5A5E6B", "#E8E6E2", "#F1EFEA"
GREEN, AMBER = "#047857", "#92400E"
HEAD = "'Space Grotesk',sans-serif"
MONO = "'JetBrains Mono',monospace"


def page(title, body, h=844):
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap">
<style>body{{margin:0}}a{{color:{RED}}}a:hover{{color:#B23A31}}</style>
</helmet>
<div style="width:390px;height:{h}px;box-sizing:border-box;position:relative;overflow:hidden;background:{BG};color:{INK};font-family:'Plus Jakarta Sans',sans-serif">
{body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":390,"height":{h}}}}}'>
class Component extends DCLogic {{}}
</script>
</body>
</html>
"""


header = f"""<div style="display:flex;align-items:center;gap:12px;padding:14px 16px;background:#fff;border-bottom:1px solid {LINE}">
<button aria-label="Back" style="width:44px;height:44px;border-radius:22px;border:1px solid {LINE};background:#fff;color:{INK};font-size:20px">&#8249;</button>
<div style="display:flex;flex-direction:column;gap:2px"><h1 style="margin:0;font-family:{HEAD};font-size:19px">XQZ Hyderabad</h1><span style="font-size:12px;color:{GREY}">Gachibowli &middot; Open till 10:00 PM</span></div>
</div>"""

nav = "".join(f'<span style="font-size:11px;font-weight:600;color:{GREY}">{t}</span>' for t in ["Home", "Explore", "Bookings", "Community", "Me"])
footer = f"""<div style="position:absolute;left:0;right:0;bottom:0;background:#fff;border-top:1px solid {LINE}">
<div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px">
<div style="display:flex;flex-direction:column"><span style="font-family:{MONO};font-size:24px;font-weight:700">&#8377;199<span style="font-size:12px;font-weight:500;color:{GREY}">/hr</span></span><span style="font-size:12px;color:{GREY}">RTX5060TI &middot; + platform fee</span></div>
<button style="height:48px;padding:0 24px;border:0;border-radius:16px;background:{RED};color:#fff;font-family:{HEAD};font-size:14px;font-weight:700">Pick a time &rarr;</button>
</div>
<div style="display:flex;justify-content:space-around;padding:12px 0 16px;border-top:1px solid {LINE}">{nav}</div>
</div>"""


def card(name, sub, price, extra="", selected=False):
    border = RED if selected else LINE
    return f"""<div style="background:#fff;border:2px solid {border};border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:10px">
<div style="display:flex;justify-content:space-between;gap:10px">
<div style="display:flex;flex-direction:column;gap:3px"><span style="font-family:{HEAD};font-size:15px;font-weight:700">{name}</span><span style="font-size:12px;color:{GREY}">{sub}</span></div>
<span style="font-family:{MONO};font-size:14px;font-weight:700">&#8377;{price}<span style="font-weight:500;color:{GREY}">/hr</span></span>
</div>{extra}</div>"""


def live(inner):
    return f'<div style="border-top:1px solid {LINE};padding-top:10px;display:flex;flex-direction:column;gap:8px">{inner}</div>'


def button(text, filled=False):
    style = f"border:0;background:{INK};color:#fff" if filled else f"border:1px solid {LINE};background:#fff;color:{INK}"
    return f'<button style="height:44px;border-radius:12px;{style};font-family:inherit;font-size:13px;font-weight:700">{text}</button>'


def setups(pc_block):
    return f"""<div style="padding:16px;display:flex;flex-direction:column;gap:10px">
<div style="display:flex;flex-direction:column;gap:2px"><h2 style="margin:0;font-family:{HEAD};font-size:16px">Choose your setup</h2><span style="font-size:12px;color:{GREY}">Price per hour. Tap one to pick your time.</span></div>
{card("RTX5060TI", "RTX 5060 Ti &middot; 540 Hz", 199, pc_block, True)}
{card("PS5 (Bean bags)", "PlayStation 5", 199)}
{card("PS5 (Sofa recliner)", "PlayStation 5", 299)}
</div>"""


def count(n, color, label):
    return f"""<div style="display:flex;align-items:baseline;justify-content:space-between">
<span style="font-size:13px;font-weight:600;color:{color}"><span style="font-family:{MONO};font-size:22px;font-weight:700">{n}</span> {label}</span>
<span style="font-size:11px;color:{GREY}">as of 7:48 PM</span></div>"""


loaded = live(count("39", GREEN, "of 42 PCs free now") + button("See which PCs are free"))
loading = live(f"""<span style="font-size:12px;color:{GREY}" role="status">Checking PCs at the caf&eacute;&hellip;</span>
<div style="height:22px;width:62%;border-radius:6px;background:{LINE}"></div>
<div style="height:44px;border-radius:12px;background:{LINE}"></div>""")
locked = live(f'<span style="font-size:13px;color:{GREY}">See how many PCs are free right now.</span>' + button("Log in to see live PCs", True))
failed = live(f'<span style="font-size:13px;color:{AMBER};font-weight:600">Live PC status isn\'t available right now.</span><span style="font-size:12px;color:{GREY}">You can still pick a time and book.</span>' + button("Try again"))
full = live(count("0", AMBER, "of 42 PCs free now") + f'<span style="font-size:12px;color:{GREY}">All PCs are in use. Pick a later time to book.</span>')

busy = {2, 11, 27}
numbers = list(range(1, 25)) + [27, 31, 32, 33, 36, 38, 39, 44, 45, 46, 48] + list(range(50, 57))
assert len(numbers) == 42


def tile(n):
    if n in busy:
        return f'<div aria-label="PC {n} in use" style="height:40px;border-radius:10px;background:{INK};color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:{MONO}"><span style="font-size:13px;font-weight:700">{n}</span><span style="font-size:8px">IN USE</span></div>'
    return f'<div aria-label="PC {n} free" style="height:40px;box-sizing:border-box;border-radius:10px;border:2px solid {GREEN};background:#ECFDF5;color:{GREEN};display:flex;align-items:center;justify-content:center;font-family:{MONO};font-size:13px;font-weight:700">{n}</div>'


sheet = f"""<div style="position:absolute;inset:0;background:rgba(17,19,24,0.55)"></div>
<div style="position:absolute;left:0;right:0;bottom:0;background:#fff;border-radius:24px 24px 0 0;padding:18px 16px 20px;display:flex;flex-direction:column;gap:14px">
<div style="display:flex;justify-content:space-between;align-items:center"><div style="display:flex;flex-direction:column;gap:2px"><h2 style="margin:0;font-family:{HEAD};font-size:18px">PCs right now</h2><span style="font-size:12px;color:{GREY}">39 free &middot; 3 in use &middot; as of 7:48 PM</span></div>
<button aria-label="Close" style="width:44px;height:44px;border-radius:22px;border:1px solid {LINE};background:#fff;font-size:18px;color:{INK}">&times;</button></div>
<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px">{''.join(tile(n) for n in numbers)}</div>
<span style="font-size:12px;color:{GREY}">Status can change before you arrive. Seeing a PC here doesn't hold it.</span>
{button("Refresh")}
<button style="height:48px;border:0;border-radius:16px;background:{RED};color:#fff;font-family:{HEAD};font-size:14px;font-weight:700">Pick a time &rarr;</button>
</div>"""

screens = [
    ("Main.dc.html", "1. Logged in: live count", header + setups(loaded) + footer),
    ("Map.dc.html", "2. Which PCs are free", header + setups(loaded) + footer + sheet),
    ("Loading.dc.html", "3. While checking", header + setups(loading) + footer),
    ("LoggedOut.dc.html", "4. Logged out", header + setups(locked) + footer),
    ("Full.dc.html", "5. All in use", header + setups(full) + footer),
    ("Error.dc.html", "6. CafeSynk unreachable", header + setups(failed) + footer),
]
boards = {}
for i, (name, title, body) in enumerate(screens):
    (root / name).write_text(page(title, body), encoding="utf-8")
    boards[name] = {"x": (i % 3) * 470, "y": (i // 3) * 964, "w": 390, "h": 844, "title": title}
(root / "canvas.json").write_text(json.dumps({
    "v": 3, "createdOnFiles": {"v": 1, "at": "2026-12-25T00:00:00Z"}, "title": "KHEL-O live PC availability screens",
    "launch": {"view": "canvas"}, "pages": [], "boards": boards, "order": [s[0] for s in screens],
    "notes": {"sample": {"x": 1410, "y": 0, "w": 260, "text": "Counts, times and which PCs are busy are sample data. PC numbers are the real 42 from CafeSynk. CafeSynk returns no PS5s, so PS5 cards show no live status."}},
    "designSystems": []}, indent=1), encoding="utf-8")
print("ok", len(screens))
