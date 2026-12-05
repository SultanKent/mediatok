#!/usr/bin/env python3
"""Merge attributed public edit metadata without downloading video streams.

Usage: python scripts/merge-catalog.py --incoming videos.json --write
       --thumbs instagram=/path/to/thumbs --audit instagram=/path/to/report.json
Repeat --incoming, --thumbs and --audit for additional sources. A bare --thumbs
path retains the original YouTube behavior. Without --write this is a dry run.
"""
import argparse
import datetime
from collections import Counter, OrderedDict, deque
import json
import hashlib
import math
from pathlib import Path
import re
import shutil
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "public"
PROVIDERS = ("tiktok", "instagram", "youtube")
CATEGORIES = ["Аниме", "Новеллы", "Манга", "Кино и сериалы", "Игры"]
COLLECTION_SERIES = {"Аниме", "Манга и манхва", "Кино и сериалы"}
CLASSIFICATION_CORRECTIONS = {
    "tiktok:7684709351646399766": {
        "category": "Аниме", "series": "Magi",
        "reason": "The source caption explicitly says Magi Edit and includes #magi, #animanga and #sinbad.",
    },
}
ALIASES = {
    "Subarashiki Hibi": "Subahibi", "Umineko When They Cry": "Umineko",
    "Re Zero": "Re:Zero", "Re: Zero": "Re:Zero", "Re Zero − Starting Life in Another World": "Re:Zero",
    "Evangelion": "Neon Genesis Evangelion", "Bungou Stray Dogs": "Bungo Stray Dogs",
    "Lord of Mysteries": "Lord of the Mysteries", "Mr Robot": "Mr. Robot",
    "House in Fata Morgana": "The House in Fata Morgana",
    "Omniscient Reader": "Omniscient Reader's Viewpoint",
}
RUNTIME_KEYS = (
    "id", "mediaKey", "youtubeId", "tiktokId", "instagramId", "provider",
    "category", "series", "character", "title", "channel", "channelUrl",
    "url", "thumbnail", "poster", "posterType", "durationSeconds", "tags",
    "metadataVerified", "verificationType", "playbackVerified", "oembedProvided",
    "creatorKnown", "creatorCanonicalValidated", "postedAt",
)
ID_FIELDS = {"youtube": "youtubeId", "tiktok": "tiktokId", "instagram": "instagramId"}
ID_PATTERNS = {"youtube": r"[A-Za-z0-9_-]{11}", "tiktok": r"[0-9]{15,22}", "instagram": r"[A-Za-z0-9_-]{5,30}"}


def load(path):
    return json.loads(Path(path).read_text())


SOURCE_INLINE_LIMIT = 5 * 1024 * 1024
SOURCE_SHARD_LIMIT = 5 * 1024 * 1024
SOURCE_SHARD_RECORDS = 1000
SOURCE_STORAGE_KEYS = ("videoFiles", "videoFileChecks", "sourceVideoCount")


def load_sources(path):
    """Read either legacy inline sources or an integrity-checked shard manifest."""
    path = Path(path)
    result = load(path)
    if "videoFiles" not in result:
        if not isinstance(result.get("videos"), list):
            raise ValueError("Sources require a videos array or videoFiles manifest")
        return result
    files, checks = result.get("videoFiles"), result.get("videoFileChecks")
    if (not isinstance(files, list) or not files or not isinstance(checks, dict)
            or result.get("videos") not in (None, [])
            or len(files) != len(set(files)) or set(files) != set(checks)):
        raise ValueError("Invalid source videoFiles manifest")
    root = path.parent.resolve()
    videos = []
    for url in files:
        if not isinstance(url, str) or not re.fullmatch(r"/sources/videos-[0-9]{5}-[0-9a-f]{16}\.json", url):
            raise ValueError(f"Invalid source shard path: {url!r}")
        target = (root / url.lstrip("/")).resolve()
        if not target.is_relative_to(root):
            raise ValueError(f"Source shard escapes site root: {url}")
        content = target.read_bytes()
        checksum = checks[url]
        if (not isinstance(checksum, dict)
                or checksum.get("bytes") != len(content)
                or checksum.get("sha256") != hashlib.sha256(content).hexdigest()):
            raise ValueError(f"Source shard integrity mismatch: {url}")
        rows = json.loads(content)
        if not isinstance(rows, list) or len(rows) != checksum.get("records"):
            raise ValueError(f"Source shard record count mismatch: {url}")
        videos.extend(rows)
    if type(result.get("sourceVideoCount")) is not int or len(videos) != result["sourceVideoCount"]:
        raise ValueError("Source manifest total does not match its shards")
    result["videos"] = videos
    return result


def atomic_write(path, content):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_bytes(content)
    temporary.replace(path)


def write_sources(path, sources):
    """Keep small legacy files inline; bound larger source excerpts by real bytes."""
    path = Path(path)
    document = {key: value for key, value in sources.items() if key not in SOURCE_STORAGE_KEYS}
    inline = (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if len(inline) <= SOURCE_INLINE_LIMIT:
        atomic_write(path, inline)
        return {"format": "inline", "records": len(document["videos"]), "bytes": len(inline)}
    videos = document.pop("videos")
    files, checks, pending, pending_bytes = [], {}, [], 4

    def flush():
        nonlocal pending, pending_bytes
        if not pending:
            return
        content = b"[\n" + b",\n".join(pending) + b"\n]\n"
        digest = hashlib.sha256(content).hexdigest()
        url = f"/sources/videos-{len(files):05d}-{digest[:16]}.json"
        atomic_write(path.parent / url.lstrip("/"), content)
        files.append(url)
        checks[url] = {"records": len(pending), "bytes": len(content), "sha256": digest}
        pending, pending_bytes = [], 4

    for record in videos:
        encoded = json.dumps(record, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        # JSON framing occupies five bytes for a one-record shard.
        if len(encoded) + 5 > SOURCE_SHARD_LIMIT:
            raise ValueError(f"One source record exceeds shard byte limit: {record.get('id')}")
        prospective_bytes = pending_bytes + len(encoded) + (2 if pending else 1)
        if pending and (len(pending) >= SOURCE_SHARD_RECORDS or prospective_bytes > SOURCE_SHARD_LIMIT):
            flush()
        pending_bytes += len(encoded) + (2 if pending else 1)
        pending.append(encoded)
    flush()
    if any(check["bytes"] > SOURCE_SHARD_LIMIT for check in checks.values()):
        raise ValueError("Source shard byte accounting exceeded its configured limit")
    document.update(videoFiles=files, videoFileChecks=checks, sourceVideoCount=len(videos))
    manifest = (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    atomic_write(path, manifest)
    return {"format": "sharded", "records": len(videos), "files": len(files), "manifestBytes": len(manifest)}


def identity(item):
    provider = item.get("provider", "youtube")
    if provider not in PROVIDERS:
        raise ValueError(f"Unknown provider: {provider!r}")
    raw_id = item.get(ID_FIELDS[provider]) or item.get("id", "")
    if isinstance(raw_id, str) and raw_id.startswith(provider + "-"):
        raw_id = raw_id[len(provider) + 1:]
    if not isinstance(raw_id, str) or not re.fullmatch(ID_PATTERNS[provider], raw_id):
        raise ValueError(f"Invalid {provider} ID: {raw_id!r}")
    return provider, raw_id, f"{provider}:{raw_id}"


def https_url(value, label):
    parsed = urlsplit(value or "")
    if parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password or parsed.port:
        raise ValueError(f"Invalid {label}: {value!r}")
    return parsed


def canonical_url(item, provider, raw_id):
    page = https_url(item.get("url"), "original URL")
    creator = https_url(item.get("channelUrl"), "creator attribution")
    host = page.netloc.lower()
    creator_host = creator.netloc.lower()
    if provider == "youtube":
        if host == "youtu.be":
            parsed_id = page.path.strip("/")
        elif host in ("youtube.com", "www.youtube.com", "m.youtube.com"):
            path_match = re.fullmatch(r"/(?:shorts|embed|v)/([A-Za-z0-9_-]{11})/?", page.path)
            parsed_id = parse_qs(page.query).get("v", [None])[0] if page.path == "/watch" else (path_match[1] if path_match else None)
        else:
            parsed_id = None
        if parsed_id != raw_id or creator_host not in ("youtube.com", "www.youtube.com") or not creator.path.strip("/"):
            raise ValueError(f"Invalid YouTube attribution: {raw_id}")
        return f"https://www.youtube.com/watch?v={raw_id}"
    if provider == "tiktok":
        match = re.fullmatch(r"/@([A-Za-z0-9_.]+)/video/([0-9]+)/?", page.path)
        if host not in ("tiktok.com", "www.tiktok.com") or not match or match[2] != raw_id:
            raise ValueError(f"Invalid TikTok canonical URL: {raw_id}")
        if creator_host not in ("tiktok.com", "www.tiktok.com") or creator.path.rstrip("/") != "/@" + match[1]:
            raise ValueError(f"Invalid TikTok creator attribution: {raw_id}")
        return f"https://www.tiktok.com/@{match[1]}/video/{raw_id}"
    match = re.fullmatch(r"/(?:[A-Za-z0-9_.]+/)?reels?/([A-Za-z0-9_-]+)/?", page.path)
    if host not in ("instagram.com", "www.instagram.com") or not match or match[1] != raw_id:
        raise ValueError(f"Invalid Instagram Reel URL: {raw_id}")
    if creator_host not in ("instagram.com", "www.instagram.com") or not re.fullmatch(r"/[A-Za-z0-9_.]+/?", creator.path):
        raise ValueError(f"Invalid Instagram creator attribution: {raw_id}")
    return f"https://www.instagram.com/reel/{raw_id}/"


# Review helper for merger-archive.patch; deliberately limited to these two sources.
ARCHIVE_REGISTRY = {
    ("https://huggingface.co/datasets/EinzzCookie/tiktok-videos-users-info", "tiktok_video_user_data.parquet"): {
        "revision": "68899264e287bef0fffe389e683fdb1043b2a03f",
        "file": "tiktok_video_user_data.parquet",
        "sha256": "037b614040cad425da5efde24a1eed8f64f28ec19ad6e62f818d431eba15597f",
        "rows": 950656, "groups": 10, "creatorAvailable": True,
    },
    ("https://huggingface.co/datasets/datasocial/tiktok-5.6B-videos", "data/2026-10.parquet"): {
        "revision": "a466d03349b4afa490ac8906c8b5d17f6006abc0",
        "file": "data/2026-10.parquet",
        "sha256": "17e55544fd07fd544cd9e77444f7093646d68649e18affab840f0484a1312520",
        "rows": 1734031, "groups": 2, "groupRanges": ((0, 1046544), (1046544, 1734031)),
        "creatorAvailable": False,
    },
    ("https://huggingface.co/datasets/datasocial/tiktok-5.6B-videos", "data/2026-09.parquet"): {
        "revision": "a466d03349b4afa490ac8906c8b5d17f6006abc0",
        "file": "data/2026-09.parquet",
        "sha256": "c950689e5ba94d29d17b0abe171004bfbb8ad0999b64a418839c4581b7ffbc65",
        "rows": 98594752, "groups": 96, "allowedGroups": (0, 1, 2, 3, 4),
        "groupRanges": tuple((i * 1046544, (i + 1) * 1046544) for i in range(5)),
        "creatorAvailable": False,
    },
}


def archive_provenance(item, provider, raw_id):
    """Validate exact archived metadata; do not assert live metadata or playback."""
    provenance, record = item.get("archiveSource"), item.get("archiveRecord")
    if provider != "tiktok" or not isinstance(provenance, dict) or not isinstance(record, dict):
        raise ValueError(f"Missing supported archive provenance: {provider}:{raw_id}")
    dataset = provenance.get("datasetUrl")
    config = next((entry for (source_dataset, filename), entry in ARCHIVE_REGISTRY.items()
                   if source_dataset == dataset and provenance.get("fileUrl") ==
                   f"{source_dataset}/resolve/{entry['revision']}/{filename}"), None)
    if config is None:
        raise ValueError(f"Unsupported archive dataset: {dataset!r}")
    file_url = f"{dataset}/resolve/{config['revision']}/{config['file']}"
    if (item.get("metadataVerified") is not False
            or item.get("archiveMetadataVerified") is not True
            or item.get("playbackVerified") is not False
            or item.get("oembedProvided") is True):
        raise ValueError(f"Archive-only evidence cannot verify live metadata or playback: {raw_id}")
    if (provenance.get("revision") != config["revision"]
            or provenance.get("fileUrl") != file_url
            or provenance.get("fileSha256") != config["sha256"]
            or item.get("metadataSource") != file_url
            or provenance.get("rowKey") != raw_id):
        raise ValueError(f"Unpinned or inconsistent archive source: {raw_id}")
    row_index, row_group = provenance.get("rowIndex"), provenance.get("rowGroup")
    if (type(row_index) is not int or not 0 <= row_index < config["rows"]
            or type(row_group) is not int or not 0 <= row_group < config["groups"]):
        raise ValueError(f"Invalid archive row address: {raw_id}")
    if row_group not in config.get("allowedGroups", range(config["groups"])):
        raise ValueError(f"Archive row group has not been selected for this intake: {raw_id}")
    if "groupRanges" in config:
        start, end = config["groupRanges"][row_group]
        if not start <= row_index < end:
            raise ValueError(f"Archive row/group mismatch: {raw_id}")
    try:
        retrieved = datetime.datetime.fromisoformat(provenance.get("retrievedAt", "").replace("Z", "+00:00"))
    except (AttributeError, TypeError, ValueError):
        raise ValueError(f"Invalid archive retrieval time: {raw_id}") from None
    if retrieved.utcoffset() != datetime.timedelta(0):
        raise ValueError(f"Archive retrieval time must include UTC offset: {raw_id}")
    caption, duration_ms = record.get("caption"), record.get("duration_ms")
    if (record.get("video_id") != raw_id or not isinstance(caption, str) or not caption.strip()
            or isinstance(duration_ms, bool) or not isinstance(duration_ms, (int, float))
            or not math.isfinite(duration_ms) or not 0 < duration_ms <= 3600000):
        raise ValueError(f"Invalid archived metadata excerpt: {raw_id}")
    display_title = re.sub(r"\s+", " ", caption).strip()[:220]
    if (item.get("title") not in (caption.strip(), display_title)
            or item.get("durationSeconds") != round(duration_ms / 1000, 3)
            or item.get("sourceCaption", caption) != caption):
        raise ValueError(f"Runtime fields differ from archived metadata excerpt: {raw_id}")
    if config["creatorAvailable"]:
        handle, display_name = record.get("handle"), record.get("display_name")
        if (not isinstance(handle, str) or not re.fullmatch(r"[A-Za-z0-9_.]{1,30}", handle)
                or not isinstance(display_name, str) or not display_name.strip()
                or item.get("channel") != display_name
                or item.get("channelUrl") != f"https://www.tiktok.com/@{handle}"
                or item.get("url") != f"https://www.tiktok.com/@{handle}/video/{raw_id}"):
            raise ValueError(f"Creator fields differ from archived metadata: {raw_id}")
    else:
        # This archive contains no creator handle. @_ is its documented ID URL,
        # not an author attribution, and is admitted only within this branch.
        original = f"https://www.tiktok.com/@_/video/{raw_id}"
        if ("channel" not in item or item["channel"] is not None
                or "channelUrl" not in item or item["channelUrl"] is not None
                or item.get("creatorKnown") is not False
                or item.get("creatorCanonicalValidated") is not False
                or item.get("authorHandle") is not None
                or item.get("url") != original):
            raise ValueError(f"Unknown archive creator must remain unknown: {raw_id}")
        if (record.get("type") != "video" or duration_ms > 300000
                or record.get("source_url") != original
                or record.get("source_file") != config["file"]
                or record.get("dataset_row_index") != row_index
                or record.get("dataset_row_group") != row_group
                or item.get("postedAt") != record.get("posted_at")
                or not isinstance(item.get("classificationEvidence"), str)
                or not item["classificationEvidence"].strip()
                or any(record.get(field) for field in ("is_ad", "is_shop_video", "branded_content", "sound_muted"))):
            raise ValueError(f"Archive selection evidence is inconsistent: {raw_id}")
        if (provenance.get("license") != "CC-BY-NC-4.0"
                or provenance.get("licenseUrl") != "https://creativecommons.org/licenses/by-nc/4.0/"
                or provenance.get("attribution") != "TikTok Videos (5.6 billion), datasocial, CC BY-NC 4.0"
                or not isinstance(provenance.get("changes"), str) or not provenance["changes"].strip()):
            raise ValueError(f"Missing archive attribution: {raw_id}")


def normalize(item):
    item = dict(item)
    provider, raw_id, key = identity(item)
    runtime_id = raw_id if provider == "youtube" else f"{provider}-{raw_id}"
    if item.get("id") not in (None, raw_id, runtime_id) or item.get("mediaKey", key) != key:
        raise ValueError(f"Conflicting identifiers: {key}")
    item.update(id=runtime_id, provider=provider, mediaKey=key)
    item[ID_FIELDS[provider]] = raw_id
    archived = item.get("verificationType") == "public-metadata-archive"
    if not item.get("title") or not item.get("metadataSource") or (not archived and not item.get("channel")):
        raise ValueError(f"Missing title, author or metadata source: {key}")
    https_url(item["metadataSource"], "metadata source")
    if archived:
        # Includes exact original URL checks, with a narrowly pinned exception
        # for archives that genuinely have no creator fields.
        archive_provenance(item, provider, raw_id)
    else:
        item["url"] = canonical_url(item, provider, raw_id)
    item.setdefault("verificationType", "oembed" if provider == "youtube" else "public-page")
    if not archived and item.get("metadataVerified") is not True:
        # An indexed TikTok caption is weaker evidence than official metadata.
        # Accept that explicitly recorded provenance without upgrading its status.
        endpoint = https_url(item.get("oembedSource"), "TikTok oEmbed source") if provider == "tiktok" else None
        embedded_url = parse_qs(endpoint.query).get("url", [None])[0] if endpoint else None
        confirmed = (
            provider == "tiktok" and item.get("verificationType") == "search-index"
            and item.get("oembedProvided") is True and item.get("oembedStatus") == 200
            and endpoint.netloc == "www.tiktok.com" and endpoint.path == "/oembed"
            and embedded_url == item["url"]
            and item.get("embedUrl") == f"https://www.tiktok.com/player/v1/{raw_id}"
        )
        if not confirmed:
            raise ValueError(f"Missing supported metadata provenance: {key}")
        item["metadataVerified"] = False
    correction = CLASSIFICATION_CORRECTIONS.get(key) if archived else None
    if correction and (item.get("category"), item.get("series")) == ("Медиаток", "Медиаток"):
        item["sourceClassification"] = {field: item.get(field) for field in ("category", "series", "character")}
        item["category"], item["series"] = correction["category"], correction["series"]
        if item.get("character") == "Медиаток":
            item["character"] = correction["series"]
        item["classificationCorrection"] = correction["reason"]
    if item.get("category") not in CATEGORIES:
        raise ValueError(f"Unknown category for {key}: {item.get('category')}")
    if not item.get("series"):
        raise ValueError(f"Missing series: {key}")
    item["series"] = ALIASES.get(item["series"], item["series"])
    item["character"] = item.get("character") or item["series"]
    duration = item.get("durationSeconds")
    if duration is not None and (isinstance(duration, bool) or not isinstance(duration, (float, int)) or not math.isfinite(duration) or not 0 < duration <= 3600):
        raise ValueError(f"Invalid source duration for {key}: {duration}")
    item["durationSeconds"] = duration
    tags = item.get("tags", [])
    if not isinstance(tags, list) or any(not isinstance(tag, str) for tag in tags):
        raise ValueError(f"Invalid tags: {key}")
    item["tags"] = list(dict.fromkeys(tags + [item["series"], "медиаток"]))
    if item.get("channelUrl"):
        # Preserve known attribution when weaker archive metadata is deduplicated.
        item.setdefault("creatorKnown", True)
        item.setdefault("creatorCanonicalValidated", True)
    item.setdefault("playbackVerified", False)
    item.setdefault("thumbnail", None)
    return item


def balanced(items):
    """Alternate categories and worlds, preserving discovery order within a world."""
    buckets = {category: OrderedDict() for category in CATEGORIES}
    for item in items:
        buckets[item["category"]].setdefault(item["series"], deque()).append(item)
    result = []
    while any(buckets.values()):
        for worlds in buckets.values():
            if worlds:
                series, queue = worlds.popitem(last=False)
                result.append(queue.popleft())
                if queue:
                    worlds[series] = queue
    return result


def order_catalog(merged, original_keys):
    """Interleave platforms and surface newly discovered TikToks first."""
    established = set(original_keys)
    queues = {}
    for provider in PROVIDERS:
        existing = [merged[key] for key in original_keys if merged[key]["provider"] == provider]
        additions = [v for key, v in merged.items() if key not in established and v["provider"] == provider]
        additions.sort(key=lambda item: item["series"] in COLLECTION_SERIES)
        incoming = balanced(additions)
        queues[provider] = deque(incoming + existing if provider == "tiktok" else existing + incoming)
    result = []
    while any(queues.values()):
        for queue in queues.values():
            if queue:
                result.append(queue.popleft())
    return result


def named_path(value, default=None):
    provider, separator, path = value.partition("=")
    if not separator:
        provider, path = default, value
    if provider not in PROVIDERS or not path:
        raise argparse.ArgumentTypeError("Expected provider=/path (youtube, tiktok or instagram)")
    return provider, Path(path)


def valid_image(path):
    if not path.is_file() or path.stat().st_size <= 200:
        return False
    with path.open("rb") as stream:
        header = stream.read(12)
    return header.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n", b"GIF8")) or (header[:4] == b"RIFF" and header[8:12] == b"WEBP")


def assign_poster(item, folders, write):
    provider, raw_id, _ = identity(item)
    relative = Path("assets/thumbs") / (raw_id + ".jpg") if provider == "youtube" else Path("assets/thumbs") / provider / (raw_id + ".jpg")
    target = DIST / relative
    candidates = [target]
    for folder in folders.get(provider, []):
        candidates.extend((folder / (raw_id + ".jpg"), folder / provider / (raw_id + ".jpg"), folder / (item["id"] + ".jpg")))
    valid = next((path for path in candidates if valid_image(path)), None)
    if valid is None:
        item["poster"] = None
        item["posterType"] = "unavailable"
        if item.get("thumbnail") and not item["thumbnail"].startswith(("https://", "http://")):
            item["thumbnail"] = None
        return False
    item["poster"] = "/" + relative.as_posix()
    item["posterType"] = "source-thumbnail"
    if provider != "youtube":
        item["thumbnail"] = item["poster"]
    if write and valid != target:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(valid, target)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--incoming", action="append", default=[], type=Path)
    parser.add_argument("--thumbs", action="append", default=[], type=lambda value: named_path(value, "youtube"))
    parser.add_argument("--audit", action="append", default=[], type=named_path)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    catalog = load(DIST / "catalog.json")
    sources = load_sources(DIST / "sources.json")
    source_by_key = {identity(item)[2]: item for item in sources["videos"]}
    original = []
    for runtime_item in catalog["videos"]:
        key = identity(runtime_item)[2]
        item = dict(source_by_key[key])
        for field in ("series", "category", "character"):
            item[field] = runtime_item[field]
        original.append(normalize(item))
    incoming = [normalize(row) for path in args.incoming for row in load(path)]
    merged = OrderedDict()
    duplicate_count = 0
    for item in original + incoming:
        key = item["mediaKey"]
        if key in merged:
            duplicate_count += 1
            old = merged[key]
            if old.get("durationSeconds") is None and item.get("durationSeconds") is not None:
                old["durationSeconds"] = item["durationSeconds"]
                old["durationSource"] = item.get("durationSource") or item.get("metadataSource") or item.get("discoverySource")
            old["tags"] = list(dict.fromkeys(old["tags"] + item["tags"]))
            for field, value in item.items():
                old.setdefault(field, value)
        else:
            merged[key] = item
    ordered = order_catalog(merged, [item["mediaKey"] for item in original])
    ingestion_audits = dict(sources.get("ingestionAudits", {}))
    for provider, path in args.audit:
        ingestion_audits[provider] = load(path)
    for check in ingestion_audits.get("instagram", {}).get("checks", []):
        item = merged.get("instagram:" + check.get("instagramId", ""))
        if item is not None and check.get("metadataVerified") is True:
            if check.get("thumbnailSource"):
                item.setdefault("thumbnailSource", check["thumbnailSource"])
            if check.get("canonicalSource"):
                item.setdefault("metadataCanonicalSource", check["canonicalSource"])
            item.setdefault("metadataVerifiedAt", ingestion_audits["instagram"].get("checkedAt"))
    folders = {provider: [] for provider in PROVIDERS}
    for provider, path in args.thumbs:
        folders[provider].append(path)
    for item in ordered:
        assign_poster(item, folders, args.write)
    if len({v["id"] for v in ordered}) != len(ordered) or len({v["mediaKey"] for v in ordered}) != len(ordered):
        raise ValueError("Duplicate runtime IDs or provider media keys")
    report = {
        "uniqueVideos": len(ordered),
        "duplicateMediaKeys": 0,
        "providerCounts": dict(Counter(v["provider"] for v in ordered)),
        "providerCreators": {p: len({v["channelUrl"] for v in ordered if v["provider"] == p and v.get("channelUrl")}) for p in PROVIDERS},
        "providerWorlds": {p: len({v["series"] for v in ordered if v["provider"] == p and v["series"] not in COLLECTION_SERIES}) for p in PROVIDERS},
        "worlds": len({v["series"] for v in ordered if v["series"] not in COLLECTION_SERIES}),
        "generalCollections": sorted({v["series"] for v in ordered if v["series"] in COLLECTION_SERIES}),
        "creators": len({v["channelUrl"] for v in ordered if v.get("channelUrl")}),
        "creatorAttributionKnown": sum(bool(v.get("channelUrl")) for v in ordered),
        "creatorAttributionUnknown": sum(not v.get("channelUrl") for v in ordered),
        "categoryCounts": dict(Counter(v["category"] for v in ordered)),
        "seriesCounts": dict(Counter(v["series"] for v in ordered)),
        "knownDurations": sum(v["durationSeconds"] is not None for v in ordered),
        "unknownDurations": sum(v["durationSeconds"] is None for v in ordered),
        "localPosters": sum(v["poster"] is not None for v in ordered),
        "providerLocalPosters": {p: sum(v["poster"] is not None for v in ordered if v["provider"] == p) for p in PROVIDERS},
        "metadataVerified": all(v.get("metadataVerified") is True for v in ordered),
        "metadataVerifiedCount": sum(v.get("metadataVerified") is True for v in ordered),
        "providerMetadataVerified": {p: sum(v.get("metadataVerified") is True for v in ordered if v["provider"] == p) for p in PROVIDERS},
        "playbackVerifiedCount": sum(v.get("playbackVerified") is True for v in ordered),
        "canonicalUrlsValidated": all(v.get("creatorCanonicalValidated") is not False for v in ordered),
        "videoIdUrlsValidated": True,
        "documentedVideoIdUrlCount": sum(v.get("creatorCanonicalValidated") is False for v in ordered),
        "archiveMetadataVerifiedCount": sum(v.get("archiveMetadataVerified") is True for v in ordered),
        "allVideoStreamsTested": False,
        "videoStreamsDownloaded": False,
    }
    if args.write:
        if "providerCounts" not in sources.get("catalogAudit", {}):
            sources.setdefault("legacyYoutubeCatalogAudit", sources.get("catalogAudit", {}))
            sources.setdefault("legacyYoutubeVerificationLimits", sources.get("verificationLimits"))
        catalog["videos"] = [{key: item[key] for key in RUNTIME_KEYS if key in item} for item in ordered]
        sources["videos"] = ordered
        sources["catalogAudit"] = report
        sources["ingestionAudits"] = ingestion_audits
        sources["note"] = (
            "Catalog links to public YouTube, TikTok and Instagram posts. "
            "Creator attribution is retained where the source supplies it; missing archive creator fields remain null. "
            "TikTok and Instagram can use temporary public playback URLs in the Mediatok player, "
            "with each source platform's embed as a fallback; no video copies are hosted. "
            "Artwork remains attributed promotional reference material."
        )
        sources["verificationLimits"] = (
            "YouTube titles and creator metadata were obtained from official oEmbed. "
            "Instagram titles, authors, canonical URLs and poster images were confirmed in public page metadata. "
            "Existing indexed TikTok entries retain their search-index and matching oEmbed evidence. "
            "New archive entries preserve exact excerpts from pinned public metadata datasets; "
            "archiveMetadataVerified records parity with that historical row, not current platform metadata or availability. "
            "DataSocial supplies no creator handles: channel and channelUrl remain null, creatorKnown and "
            "creatorCanonicalValidated remain false, and its documented @_ URL addresses the video ID only. "
            "Archive-only entries keep metadataVerified and playbackVerified false. "
            "Neither metadata nor an offered iframe guarantees regional availability, embed permission or playback. "
            "Only source-confirmed durations are shown; unknown durations remain null. "
            "No full catalog playback audit was performed and no video streams were copied."
        )
        (DIST / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")))
        report["sourceStorage"] = write_sources(DIST / "sources.json", sources)
    print(json.dumps({**report, "incomingRows": len(incoming), "duplicateInputsMerged": duplicate_count, "written": args.write}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
