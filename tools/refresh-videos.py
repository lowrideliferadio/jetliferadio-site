#!/usr/bin/env python3
"""Refresh assets/video/latest.json from the official Jet Life Recordings YouTube RSS.

Public Atom feed only — no API key and no secrets.
Channel: https://www.youtube.com/@jetliferecordings
         https://www.youtube.com/channel/UCpwOvOFobbf-qg-gMhrdymQ
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "video" / "latest.json"

CHANNEL_ID = "UCpwOvOFobbf-qg-gMhrdymQ"
HANDLE = "@jetliferecordings"
CHANNEL_URL = f"https://www.youtube.com/{HANDLE}"
CHANNEL_NAME = "Jet Life Recordings"
UPLOADS = "UU" + CHANNEL_ID[2:]
RSS = f"https://www.youtube.com/feeds/videos.xml?channel_id={CHANNEL_ID}"

ATOM = "http://www.w3.org/2005/Atom"
YT = "http://www.youtube.com/xml/schemas/2015"
MEDIA = "http://search.yahoo.com/mrss/"

UA = "JetLifeRadioVideoRefresh/1.0 (+https://lowrideliferadio.github.io/jetliferadio-site/)"


def fetch(url: str, attempts: int = 4) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/atom+xml, application/xml, text/xml"})
    last = None
    for i in range(attempts):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (429, 500, 502, 503, 504) and i < attempts - 1:
                time.sleep(1.5 * (i + 1))
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as e:
            last = e
            if i < attempts - 1:
                time.sleep(1.5 * (i + 1))
                continue
            raise
    raise last  # pragma: no cover


def text(el, *names: str) -> str:
    cur = el
    for name in names:
        if cur is None:
            return ""
        cur = cur.find(name)
    return (cur.text or "").strip() if cur is not None and cur.text else ""


def parse(feed: bytes) -> list[dict]:
    root = ET.fromstring(feed)
    videos = []
    for entry in root.findall(f"{{{ATOM}}}entry"):
        vid = text(entry, f"{{{YT}}}videoId")
        title = text(entry, f"{{{ATOM}}}title")
        published = text(entry, f"{{{ATOM}}}published")
        if not vid or not title:
            continue
        thumb = ""
        group = entry.find(f"{{{MEDIA}}}group")
        if group is not None:
            th = group.find(f"{{{MEDIA}}}thumbnail")
            if th is not None:
                thumb = th.get("url") or ""
        if not thumb:
            thumb = f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg"
        videos.append({
            "id": vid,
            "title": title,
            "published": published,
            "url": f"https://www.youtube.com/watch?v={vid}",
            "thumb": thumb,
        })
    return videos


def strip_updated(s: str) -> str:
    try:
        d = json.loads(s)
    except json.JSONDecodeError:
        return s
    d.pop("updated", None)
    return json.dumps(d, indent=2, sort_keys=True)


def main() -> None:
    videos = parse(fetch(RSS))
    if not videos:
        raise SystemExit("YouTube RSS returned no videos; leaving the committed fallback in place")
    payload = {
        "source": RSS,
        "channel": {
            "id": CHANNEL_ID,
            "handle": HANDLE,
            "name": CHANNEL_NAME,
            "url": CHANNEL_URL,
            "uploadsPlaylist": UPLOADS,
        },
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "videos": videos,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    new = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    old = OUT.read_text() if OUT.exists() else ""
    if strip_updated(old) == strip_updated(new):
        print("no video changes")
        return
    OUT.write_text(new)
    print(f"wrote {len(videos)} videos to {OUT}")


if __name__ == "__main__":
    main()
