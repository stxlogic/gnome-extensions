"""Fetch feeds and optional thumbnails outside the Shell UI thread."""
import hashlib
import io
import json
import signal
import sys
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from http.client import HTTPException
from itertools import zip_longest
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen


def web_url(url):
    parts = urlsplit(url)
    return parts.scheme in ('http', 'https') and parts.hostname


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class Summary(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.image = ''

    def handle_data(self, data):
        self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag == 'img' and not self.image:
            self.image = dict(attrs).get('src')


def field(node, *names):
    for name in names:
        element = node.find('{*}' + name)
        if element is not None:
            value = ' '.join(' '.join(element.itertext()).split())
            if value:
                return value
    return ''


def timestamp(value):
    for parse_date in (datetime.fromisoformat, parsedate_to_datetime):
        try:
            date = parse_date(value.replace('Z', '+00:00') if value.endswith('Z') else value)
            if not date.tzinfo:
                date = date.replace(tzinfo=timezone.utc)
            return int(date.timestamp())
        except (ValueError, TypeError, OverflowError, OSError):
            continue
    return None


def thumbnail(item, base, fallback):
    for child in item.iter():
        tag = child.tag.split('}')[-1]
        if tag == 'thumbnail' or (tag in ('content', 'enclosure', 'link') and
                (child.get('medium') == 'image' or child.get('type', '').startswith('image/'))):
            href = child.get('url') or child.get('href')
            if href:
                return urljoin(base, href)
    return urljoin(base, fallback) if fallback else ''


def parse(data, base):
    root = ET.fromstring(data)
    channel = root.find('{*}channel')
    source = field(channel if channel is not None else root, 'title') or urlsplit(base).hostname
    stories = []
    for item in root.iter():
        if item.tag.split('}')[-1] not in ('item', 'entry'):
            continue
        title = field(item, 'title')
        if not title:
            continue
        for link in item.findall('{*}link'):
            if link.get('rel', 'alternate') != 'alternate':
                continue
            href = (link.get('href') or link.text or '').strip()
            url = urljoin(base, href)
            if not href or not web_url(url) or len(url) > 4096:
                continue
            guid = field(item, 'guid', 'id')
            summary = Summary()
            summary.feed(field(item, 'description', 'summary', 'encoded', 'content')[:8192])
            summary.close()
            image = thumbnail(item, url, summary.image)
            stories.append(dict(source=source[:160], title=title[:300], url=url,
                                id=digest(base + '\0' + guid if guid else url),
                                date=timestamp(field(item, 'pubDate', 'published', 'date', 'updated')),
                                summary=' '.join(' '.join(summary.parts).split())[:500],
                                image=image if len(image) <= 4096 and web_url(image) else ''))
            break
    return stories


def download(url):
    if web_url(url):
        with urlopen(Request(url, headers={'User-Agent': 'NewsTracker/1'}), timeout=8) as response:
            data = response.read(2_000_001)
            if len(data) <= 2_000_000 and web_url(response.url):
                return data, response.url
    raise ValueError('Invalid URL or oversized response')


def fetch(url):
    try:
        return parse(*download(url))
    except (HTTPException, OSError, ValueError, ET.ParseError, LookupError):
        return []


def merge(feeds, newest, limit):
    candidates = (story for row in zip_longest(*feeds) for story in row if story)
    if newest:
        candidates = sorted(candidates, key=lambda s: s['date'] or 0, reverse=True)
    seen = set()
    stories = []
    for story in candidates:
        if story['id'] in seen or story['url'] in seen:
            continue
        seen.update((story['id'], story['url']))
        stories.append(story)
        if len(stories) >= limit:
            break
    return stories


def images(folder, urls):
    from PIL import Image, ImageDraw, ImageOps
    folder.mkdir(parents=True, exist_ok=True)
    files = sorted(folder.glob('*.png'), key=lambda p: p.stat().st_mtime, reverse=True)
    for i, path in enumerate(files):
        if i >= 100 - len(urls) or time.time() - path.stat().st_mtime > 604800:
            path.unlink(missing_ok=True)

    def resize(url):
        path = folder / (digest(url) + '.png')
        try:
            if not path.exists():
                with Image.open(io.BytesIO(download(url)[0]), formats=['JPEG', 'PNG', 'WEBP', 'GIF']) as img:
                    if img.width * img.height > 8000000:
                        return None
                    icon = ImageOps.fit(img.convert('RGB'), (112, 112))
                    mask = Image.new("L", icon.size)
                    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 111, 111), radius=16, fill=255)
                    icon.putalpha(mask)
                    tmp = path.with_suffix('.tmp')
                    icon.save(tmp, format='PNG')
                    tmp.replace(path)
            return str(path)
        except (HTTPException, OSError, ValueError, Image.DecompressionBombError):
            return None

    with ThreadPoolExecutor(max_workers=5) as pool:
        return dict(zip(urls, pool.map(resize, urls)))


if __name__ == '__main__':
    signal.alarm(25)
    if sys.argv[1] == '--images':
        print(json.dumps(images(Path(sys.argv[2]), json.load(sys.stdin))))
    else:
        with ThreadPoolExecutor(max_workers=5) as pool:
            feeds = list(pool.map(fetch, sys.argv[3:8]))
        stories = merge(feeds, sys.argv[2] == 'true', int(sys.argv[1]))
        print(json.dumps(dict(stories=stories, failed=feeds.count([]))))
