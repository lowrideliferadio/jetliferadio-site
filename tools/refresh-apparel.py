#!/usr/bin/env python3
"""Refresh assets/shop/latest.json from the public Jet Life Apparel Shopify feed.
No credentials. Clean product URLs only. Newest published first.
"""
from __future__ import annotations
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "shop" / "latest.json"
STORE = "https://jetlifeapparel.com"


def fetch(url: str) -> dict:
    req = urllib.request.Request(
        url, headers={"User-Agent": "JetLifeRadioApparelRefresh/1.0", "Accept": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def first_image(pr: dict) -> str:
    for im in pr.get("images") or []:
        src = (im or {}).get("src") or ""
        if src:
            return src
    return ((pr.get("image") or {}).get("src")) or ""


def price_of(pr: dict) -> str | None:
    nums = []
    for v in pr.get("variants") or []:
        try:
            nums.append(float(v.get("price")))
        except (TypeError, ValueError):
            pass
    return f"{min(nums):.2f}" if nums else None


def main() -> None:
    seen: dict[str, dict] = {}
    for page in (1, 2):
        data = fetch(f"{STORE}/products.json?limit=250&page={page}")
        for pr in data.get("products") or []:
            if pr.get("handle"):
                seen[pr["handle"]] = pr
    items = []
    for handle, pr in seen.items():
        price = price_of(pr)
        image = first_image(pr)
        if price is None or not image:
            continue
        items.append({
            "title": pr.get("title") or handle,
            "handle": handle,
            "url": f"{STORE}/products/{handle}",
            "price": price,
            "currency": "USD",
            "image": image,
            "published_at": pr.get("published_at") or pr.get("created_at") or "",
            "created_at": pr.get("created_at") or "",
        })
    items.sort(key=lambda x: (x.get("published_at") or "", x.get("created_at") or ""), reverse=True)
    payload = {
        "source": f"{STORE}/products.json",
        "store": STORE,
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sort": "published_at_desc",
        "products": items[:24],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    new = json.dumps(payload, indent=2) + "\n"
    old = OUT.read_text() if OUT.exists() else ""
    # Compare without the updated timestamp so we don't no-op-commit on date alone
    def strip_updated(s: str) -> str:
        try:
            d = json.loads(s)
        except json.JSONDecodeError:
            return s
        d.pop("updated", None)
        return json.dumps(d, indent=2, sort_keys=True)

    if strip_updated(old) == strip_updated(new):
        print("no product changes")
        return
    OUT.write_text(new)
    print(f"wrote {len(payload['products'])} products to {OUT}")


if __name__ == "__main__":
    main()
