"""Read only public post metadata leaf columns from an openly published Parquet.

Never fetches TikTok media, comments, profile extras, locations or private APIs.
Dataset access uses normal HTTPS byte ranges supported by Hugging Face.
"""
import collections
import datetime
import json
import pathlib
import re
import time

import fsspec
import pyarrow.parquet as pq

BASE = pathlib.Path(__file__).resolve().parent
DATASET = "EinzzCookie/tiktok-videos-users-info"
REVISION = "68899264e287bef0fffe389e683fdb1043b2a03f"
URL = f"https://huggingface.co/datasets/{DATASET}/resolve/{REVISION}/tiktok_video_user_data.parquet"
WORLD_FILE = BASE / "worlds.json"
COLS = ["aweme_id", "desc", "author.unique_id", "author.nickname", "create_time",
        "video.duration", "aweme_type", "content_type", "is_ads",
        "status.is_delete", "status.is_prohibited", "status.private_status", "status.self_see"]

def norm(value):
    return re.sub(r"[^\w]+", "", str(value).casefold(), flags=re.UNICODE)

def main():
    start = time.monotonic()
    worlds = json.loads(WORLD_FILE.read_text())
    words = {"anime", "аниме", "amv", "manga", "манга", "manhwa", "манхва", "mediatok", "медиаток", "edit", "эдит"}
    words.update(norm(w["series"]) for w in worlds)
    words.update(norm(c) for w in worlds for c in w["characters"] if len(norm(c)) >= 4)
    words.discard("86")
    wanted = re.compile("|".join(re.escape(w) for w in sorted(words, key=len, reverse=True)))
    fs = fsspec.open(URL, "rb", block_size=65536, cache_type="readahead", client_kwargs={"trust_env": True}).open()
    archive = pq.ParquetFile(fs)
    totals = collections.Counter()
    types = collections.Counter()
    seen = set()
    candidates = []
    compression = {}
    for g in range(archive.num_row_groups):
        group = archive.metadata.row_group(g)
        for i in range(group.num_columns):
            c = group.column(i)
            if c.path_in_schema in COLS:
                compression[c.path_in_schema] = compression.get(c.path_in_schema, 0) + c.total_compressed_size
    scan = {"dataset": DATASET, "revision": REVISION, "license": "MIT", "sourceUrl": URL,
            "rowsInFile": archive.metadata.num_rows, "rowGroups": archive.num_row_groups,
            "selectedCompressedBytes": sum(compression.values()), "columnsCompressedBytes": compression,
            "startedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    (BASE / "scan-plan.json").write_text(json.dumps(scan, indent=2))
    print(json.dumps({k:v for k,v in scan.items() if k != "columnsCompressedBytes"}), flush=True)
    row_offset = 0
    output = (BASE / "candidates.jsonl").open("w", encoding="utf-8")
    for g in range(archive.num_row_groups):
        table = archive.read_row_group(g, columns=COLS, use_threads=False)
        for local_index, row in enumerate(table.to_pylist()):
            totals["scannedRows"] += 1
            identifier = str(row.get("aweme_id", ""))
            if not re.fullmatch(r"[0-9]{15,21}", identifier):
                totals["invalidId"] += 1
                continue
            if identifier in seen:
                totals["duplicateIds"] += 1
                continue
            seen.add(identifier)
            totals["uniqueIds"] += 1
            status = row.get("status") or {}
            if row.get("is_ads") or status.get("is_delete") or status.get("is_prohibited") or status.get("self_see") or status.get("private_status") not in (None, 0):
                totals["excludedAdOrNonPublic"] += 1
                continue
            duration = (row.get("video") or {}).get("duration") or 0
            types[str(row.get("content_type")) + ":" + str(row.get("aweme_type"))] += 1
            if duration <= 0 or row.get("aweme_type") == 150:
                totals["excludedPhotoOrMissingDuration"] += 1
                continue
            desc = str(row.get("desc") or "").strip()
            if not wanted.search(norm(desc)):
                totals["excludedNoCandidateTerms"] += 1
                continue
            author = row.get("author") or {}
            handle = str(author.get("unique_id") or "").strip()
            if not re.fullmatch(r"[A-Za-z0-9._]{1,30}", handle):
                totals["excludedMissingHandle"] += 1
                continue
            record = {"video_id": identifier, "caption": desc, "handle": handle,
                      "display_name": author.get("nickname") or handle,
                      "url": f"https://www.tiktok.com/@{handle}/video/{identifier}",
                      "duration_ms": duration, "created_at_unix": row.get("create_time"),
                      "content_type": row.get("content_type"), "aweme_type": row.get("aweme_type"),
                      "dataset": DATASET, "dataset_revision": REVISION,
                      "dataset_row_index": row_offset + local_index, "dataset_row_group": g}
            output.write(json.dumps(record, ensure_ascii=False) + "\n")
            totals["candidateRows"] += 1
        output.flush()
        row_offset += table.num_rows
        progress = {"completedRowGroups": g + 1, "elapsedSeconds": round(time.monotonic()-start, 1),
                    **dict(totals)}
        (BASE / "scan-progress.json").write_text(json.dumps(progress, indent=2))
        print(json.dumps(progress), flush=True)
        del table
    output.close()
    scan.update(dict(totals))
    scan["contentTypes"] = dict(types)
    scan["finishedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    scan["elapsedSeconds"] = round(time.monotonic()-start, 1)
    (BASE / "scan-report.json").write_text(json.dumps(scan, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
