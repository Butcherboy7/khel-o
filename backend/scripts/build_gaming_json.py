"""Build data/lead_cafes/gaming_cafes_maps.json from the raw Google Maps list (_more_raw.txt).

Rows: name|lat,lng|rating|reviews|phone10. City, state and area come from the nearest locality
centroid (area is shown as "near X"); the exact location is the Maps pin.
Anything within ~150 m of an already-researched cafe is skipped."""
import json
import math
import re
from collections import Counter
from pathlib import Path

D = Path(__file__).resolve().parent.parent / "data" / "lead_cafes"
MH, TS, TN, KA = "Maharashtra", "Telangana", "Tamil Nadu", "Karnataka"
# (area, city, state, lat, lng)
LOC = [
    ("Colaba", "Mumbai", MH, 18.9067, 72.8147), ("Grant Road", "Mumbai", MH, 18.9640, 72.8150), ("Worli", "Mumbai", MH, 19.0176, 72.8180),
    ("Lower Parel", "Mumbai", MH, 18.9950, 72.8300), ("Dadar", "Mumbai", MH, 19.0178, 72.8478), ("Matunga", "Mumbai", MH, 19.0270, 72.8570),
    ("Sion", "Mumbai", MH, 19.0390, 72.8619), ("Bandra", "Mumbai", MH, 19.0596, 72.8295), ("Santacruz", "Mumbai", MH, 19.0810, 72.8390),
    ("Vile Parle", "Mumbai", MH, 19.1000, 72.8450), ("Kurla", "Mumbai", MH, 19.0728, 72.8826), ("Ghatkopar", "Mumbai", MH, 19.0860, 72.9081),
    ("Chembur", "Mumbai", MH, 19.0522, 72.9005), ("Vikhroli", "Mumbai", MH, 19.1100, 72.9270), ("Powai", "Mumbai", MH, 19.1176, 72.9060),
    ("Andheri East", "Mumbai", MH, 19.1136, 72.8697), ("Andheri West", "Mumbai", MH, 19.1197, 72.8350), ("Versova", "Mumbai", MH, 19.1300, 72.8190),
    ("Jogeshwari", "Mumbai", MH, 19.1350, 72.8490), ("Goregaon West", "Mumbai", MH, 19.1640, 72.8430), ("Goregaon East", "Mumbai", MH, 19.1720, 72.8640),
    ("Malad West", "Mumbai", MH, 19.1870, 72.8350), ("Malad East", "Mumbai", MH, 19.1850, 72.8560), ("Kandivali West", "Mumbai", MH, 19.2050, 72.8450),
    ("Kandivali East", "Mumbai", MH, 19.2070, 72.8700), ("Borivali West", "Mumbai", MH, 19.2300, 72.8500), ("Borivali East", "Mumbai", MH, 19.2400, 72.8650),
    ("Dahisar", "Mumbai", MH, 19.2550, 72.8600), ("Mulund", "Mumbai", MH, 19.1720, 72.9420), ("Bhandup", "Mumbai", MH, 19.1430, 72.9370),
    ("Mira Road", "Thane", MH, 19.2810, 72.8700), ("Bhayandar", "Thane", MH, 19.3010, 72.8540), ("Vasai", "Palghar", MH, 19.3900, 72.8300),
    ("Virar", "Palghar", MH, 19.4550, 72.8100), ("Thane West", "Thane", MH, 19.2000, 72.9750), ("Ghodbunder Road", "Thane", MH, 19.2400, 72.9850),
    ("Airoli", "Navi Mumbai", MH, 19.1560, 72.9990), ("Ghansoli", "Navi Mumbai", MH, 19.1200, 73.0000), ("Vashi", "Navi Mumbai", MH, 19.0770, 72.9980),
    ("Nerul", "Navi Mumbai", MH, 19.0330, 73.0190), ("CBD Belapur", "Navi Mumbai", MH, 19.0200, 73.0400), ("Kharghar", "Navi Mumbai", MH, 19.0450, 73.0650),
    ("Panvel", "Navi Mumbai", MH, 18.9900, 73.1150), ("Kalamboli", "Navi Mumbai", MH, 19.0300, 73.1000), ("Dombivli", "Thane", MH, 19.2150, 73.0900),
    ("Kalyan", "Thane", MH, 19.2400, 73.1300), ("Ulhasnagar", "Thane", MH, 19.2200, 73.1600),
    ("Madhapur", "Hyderabad", TS, 17.4480, 78.3900), ("Gachibowli", "Hyderabad", TS, 17.4400, 78.3500), ("Kondapur", "Hyderabad", TS, 17.4700, 78.3600),
    ("Banjara Hills", "Hyderabad", TS, 17.4130, 78.4480), ("Jubilee Hills", "Hyderabad", TS, 17.4300, 78.4100), ("Ameerpet", "Hyderabad", TS, 17.4380, 78.4480),
    ("Begumpet", "Hyderabad", TS, 17.4430, 78.4700), ("Secunderabad", "Hyderabad", TS, 17.4400, 78.4980), ("Kukatpally", "Hyderabad", TS, 17.4900, 78.4000),
    ("Miyapur", "Hyderabad", TS, 17.4970, 78.3560), ("Kompally", "Hyderabad", TS, 17.5400, 78.4800), ("Alwal", "Hyderabad", TS, 17.5100, 78.5000),
    ("Uppal", "Hyderabad", TS, 17.4050, 78.5600), ("LB Nagar", "Hyderabad", TS, 17.3500, 78.5500), ("Dilsukhnagar", "Hyderabad", TS, 17.3690, 78.5240),
    ("Mehdipatnam", "Hyderabad", TS, 17.3950, 78.4350), ("Tolichowki", "Hyderabad", TS, 17.4000, 78.4100), ("Attapur", "Hyderabad", TS, 17.3650, 78.4300),
    ("Nizampet", "Hyderabad", TS, 17.5100, 78.3900), ("Bachupally", "Hyderabad", TS, 17.5400, 78.3900), ("Hayathnagar", "Hyderabad", TS, 17.3300, 78.6000),
    ("Nungambakkam", "Chennai", TN, 13.0600, 80.2400), ("T Nagar", "Chennai", TN, 13.0400, 80.2340), ("Adyar", "Chennai", TN, 13.0067, 80.2570),
    ("Mylapore", "Chennai", TN, 13.0330, 80.2680), ("Anna Nagar", "Chennai", TN, 13.0850, 80.2100), ("Kolathur", "Chennai", TN, 13.1200, 80.2100),
    ("Perambur", "Chennai", TN, 13.1180, 80.2300), ("Vadapalani", "Chennai", TN, 13.0500, 80.2120), ("Porur", "Chennai", TN, 13.0360, 80.1580),
    ("Ambattur", "Chennai", TN, 13.1140, 80.1480), ("Avadi", "Chennai", TN, 13.1150, 80.1000), ("Velachery", "Chennai", TN, 12.9800, 80.2200),
    ("Thoraipakkam OMR", "Chennai", TN, 12.9400, 80.2350), ("Sholinganallur", "Chennai", TN, 12.9000, 80.2270), ("Tambaram", "Chennai", TN, 12.9250, 80.1170),
    ("Pallavaram", "Chennai", TN, 12.9680, 80.1500), ("Guindy", "Chennai", TN, 13.0070, 80.2200), ("Royapettah", "Chennai", TN, 13.0560, 80.2600),
    ("Egmore", "Chennai", TN, 13.0780, 80.2600), ("Kilpauk", "Chennai", TN, 13.0830, 80.2400),
    ("Jayanagar", "Bengaluru", KA, 12.9250, 77.5930), ("JP Nagar", "Bengaluru", KA, 12.9060, 77.5850), ("Basavanagudi", "Bengaluru", KA, 12.9420, 77.5750),
    ("Banashankari", "Bengaluru", KA, 12.9250, 77.5460), ("Koramangala", "Bengaluru", KA, 12.9350, 77.6240), ("HSR Layout", "Bengaluru", KA, 12.9120, 77.6400),
    ("Indiranagar", "Bengaluru", KA, 12.9780, 77.6400), ("Marathahalli", "Bengaluru", KA, 12.9560, 77.7010), ("Whitefield", "Bengaluru", KA, 12.9700, 77.7500),
    ("Electronic City", "Bengaluru", KA, 12.8400, 77.6600), ("Hebbal", "Bengaluru", KA, 13.0350, 77.5970), ("Yelahanka", "Bengaluru", KA, 13.1000, 77.5960),
    ("Rajajinagar", "Bengaluru", KA, 12.9900, 77.5500), ("Malleshwaram", "Bengaluru", KA, 13.0030, 77.5700), ("Yeshwanthpur", "Bengaluru", KA, 13.0230, 77.5500),
    ("Vijayanagar", "Bengaluru", KA, 12.9700, 77.5300), ("RR Nagar", "Bengaluru", KA, 12.9260, 77.5150), ("Kengeri", "Bengaluru", KA, 12.9150, 77.4800),
    ("Sahakar Nagar", "Bengaluru", KA, 13.0640, 77.5900), ("Kammanahalli", "Bengaluru", KA, 13.0100, 77.6400), ("Sarjapur Road", "Bengaluru", KA, 12.9100, 77.6800),
    ("Bannerghatta Road", "Bengaluru", KA, 12.8900, 77.5970), ("Vidyaranyapura", "Bengaluru", KA, 13.0780, 77.5600),
    ("Mysuru", "Mysuru", KA, 12.3000, 76.6400), ("Mangaluru", "Mangaluru", KA, 12.8700, 74.8400), ("Hubballi", "Hubballi", KA, 15.3600, 75.1200),
    ("Belagavi", "Belagavi", KA, 15.8600, 74.5100),
    ("Central", "Coimbatore", TN, 11.0200, 76.9500), ("Saravanampatti", "Coimbatore", TN, 11.0800, 76.9900), ("Peelamedu", "Coimbatore", TN, 11.0250, 77.0200),
    ("Madurai", "Madurai", TN, 9.9300, 78.1200), ("Tiruchirappalli", "Tiruchirappalli", TN, 10.8000, 78.6900), ("Salem", "Salem", TN, 11.6700, 78.1400),
    ("Erode", "Erode", TN, 11.3300, 77.6900), ("Tiruppur", "Tiruppur", TN, 11.1100, 77.3400), ("Thanjavur", "Thanjavur", TN, 10.7700, 79.1300),
    ("Vellore", "Vellore", TN, 12.9700, 79.1500), ("Hosur", "Hosur", TN, 12.7400, 77.8200), ("Nagercoil", "Nagercoil", TN, 8.1800, 77.4300),
    ("Dindigul", "Dindigul", TN, 10.3600, 77.9800), ("Puducherry", "Puducherry", "Puducherry", 11.9300, 79.8300),
]
SKIP_NAME = re.compile(
    r"board ?game|escape|timezone|laser|fun city|kids|shop|electronics|sales & service|vr galaxy|vr gaming\.com|irusu vr|tesseract|"
    r"virtual play|zone out|resqroom|games r us|service centre|game palace|adamsden", re.I)


def dist(a, b, c, d):
    return math.hypot((a - c) * 111.0, (b - d) * 111.0 * math.cos(math.radians(a)))


def main():
    known = []
    for f in D.glob("*.json"):
        if f.name == "gaming_cafes_maps.json":
            continue
        for e in json.loads(f.read_text(encoding="utf-8")):
            if e.get("lat"):
                known.append((e["lat"], e["lng"]))
    out, seen = [], set()
    for line in (D / "_more_raw.txt").read_text(encoding="utf-8").splitlines():
        p = line.split("|")
        if len(p) < 5 or not re.match(r"^-?[\d.]+,-?[\d.]+$", p[1]):
            continue
        name = p[0].strip()
        la, lo = map(float, p[1].split(","))
        if SKIP_NAME.search(name) or any(dist(la, lo, a, b) < 0.15 for a, b in known):
            continue
        key = (round(la, 4), round(lo, 4))
        if key in seen:
            continue
        seen.add(key)
        area, city, state, d = min(((a, c, s, dist(la, lo, x, y)) for a, c, s, x, y in LOC), key=lambda t: t[3])
        if d > 12:
            continue
        digits = re.sub(r"\D", "", p[4])
        phone = ("+91" + digits[-10:]) if len(digits) >= 10 else None
        rating = float(p[2]) if p[2] else None
        reviews = int(p[3]) if p[3].isdigit() else 0
        out.append({
            "name": name, "city": city, "state": state, "area": f"near {area}",
            "address": f"Near {area}, {city} (open the Maps pin for the exact spot)",
            "pincode": None, "maps_url": f"https://www.google.com/maps/search/?api=1&query={la},{lo}", "lat": la, "lng": lo,
            "phone": phone, "phone_source": "Google Maps listing (30 Nov 2026)" if phone else None,
            "instagram": None, "ig_followers": None, "website": None, "opens": None, "closes": None, "rigs": {}, "games": {},
            "price_per_hour_min": None, "price_per_hour_max": None,
            "status": "open_unverified" if reviews >= 8 else "unclear",
            "status_evidence": f"Live Google Maps listing, {rating} stars, {reviews} reviews, not marked closed (30 Nov 2026)",
            "maps_rating": rating, "maps_reviews": reviews, "sources": ["google maps"],
            "notes": "Found by Maps search for gaming cafes. Rigs, GTA 6 and Valorant unknown until the call.",
        })
    # phones read from each place's Google Maps page (by row index in this output)
    patch = D / "_phone_patch.txt"
    if patch.exists():
        for k, v in json.loads(patch.read_text()).items():
            row = out[int(k)]
            dg = re.sub(r"\D", "", v)
            if not row["phone"] and len(dg) >= 10:
                row["phone"], row["phone_source"] = "+91" + dg[-10:], "Google Maps place page (30 Nov 2026)"
    for row in out:
        if re.search(r"ps ?[345]|playstation|console", row["name"], re.I):
            row["notes"] += " Name mentions PlayStation/console, so likely has consoles for GTA 6 (not confirmed)."
            row["games"] = {"console_in_name": "yes"}
    (D / "gaming_cafes_maps.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    print(len(out), Counter(o["city"] for o in out).most_common(14), "no phone:", sum(1 for o in out if not o["phone"]),
          "unclear:", sum(1 for o in out if o["status"] == "unclear"))


main()
