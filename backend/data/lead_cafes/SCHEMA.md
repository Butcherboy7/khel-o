# Lead café research files

One JSON file per region: `<region>.json` = a JSON array of objects. Unknown = `null`. Never guess.

```
{
  "name": "Gamers Guild Banjara Hills",
  "city": "Hyderabad", "state": "Telangana", "area": "Banjara Hills",
  "address": "full street address as published, or null", "pincode": "500034 or null",
  "maps_url": "a real google.com/maps place URL if you saw one, else null",
  "lat": null, "lng": null,
  "phone": "+919876543210 (the café's PUBLISHED business line only) or null",
  "phone_source": "URL where the number was published",
  "instagram": "handle without @ or null", "ig_followers": 12400, "website": "https://... or null",
  "opens": "11:00", "closes": "23:00",
  "rigs": {"pcs": [{"gpu": "RTX 4060", "count": 20}], "ps5": 2, "ps4": 0, "xbox": 0, "vr": false, "sim_racing": false},
  "price_per_hour_min": 100, "price_per_hour_max": 200,
  "games": {"gta6": "confirmed|unconfirmed|no_info", "gta5": "...", "valorant": "..."},
  "status": "open_verified|open_unverified|unclear|closed",
  "status_evidence": "e.g. 'Google reviews dated Nov 2026', 'Instagram post 3 days ago'",
  "sources": ["https://..."],
  "notes": "free text, inconsistencies between sources go here"
}
```
Rules: `open_verified` only with evidence dated within the last 90 days (a recent review, post, event page).
Closed or "permanently closed" cafés go in with status `closed` so they are never re-added.
