"""Extract attributed, non-commercial public metadata; never download video media.

The public dataset does not include author handles.  The documented @_/video URL
is a source-address placeholder, not a verified author identity.  Attribution to
the original video creator remains in the official TikTok player.
"""
import collections
import datetime
import json
import pathlib
import random
import re
import sys
import time

import fsspec
import pyarrow.parquet as pq
from classify_archive import classify, compact, PATTERNS

BASE = pathlib.Path(__file__).resolve().parent
DATASET = 'datasocial/tiktok-5.6B-videos'
REVISION = 'a466d03349b4afa490ac8906c8b5d17f6006abc0'
FILE = sys.argv[1] if len(sys.argv) > 1 else 'data/2026-10.parquet'
STEM = sys.argv[2] if len(sys.argv) > 2 else 'datasocial'
START_GROUP = int(sys.argv[3]) if len(sys.argv) > 3 else 0
MAX_GROUPS = int(sys.argv[4]) if len(sys.argv) > 4 else None
TREE = json.loads((BASE / 'datasocial-tree.json').read_text())
SHA256 = next(f['lfs']['oid'] for f in TREE if f['path'] == FILE)
URL = f'https://huggingface.co/datasets/{DATASET}/resolve/{REVISION}/{FILE}'
COLS = ['video_id', 'caption', 'posted_at', 'type', 'duration_ms', 'is_ad', 'is_shop_video', 'branded_content', 'sound_muted']
SIGNALS = re.compile('|'.join(re.escape(a) for _, terms in PATTERNS for a in terms if a) + '|anime|аниме|manga|manhwa|mediatok|медиаток|amv|манга|манхва|onepiece|bleach|monster|vagabond|akagi|dexter|movieedit|filmedit|cinematok')

def main():
    start = time.monotonic()
    retrieved = datetime.datetime.now(datetime.timezone.utc).isoformat()
    fp = fsspec.open(URL, 'rb', block_size=65536, cache_type='readahead', client_kwargs={'trust_env': True}).open()
    pf = pq.ParquetFile(fp)
    groups = list(range(START_GROUP, min(pf.num_row_groups, START_GROUP + MAX_GROUPS if MAX_GROUPS else pf.num_row_groups)))
    bytes_selected = 0
    for g in groups:
        md = pf.metadata.row_group(g)
        bytes_selected += sum(md.column(i).total_compressed_size for i in range(md.num_columns) if md.column(i).path_in_schema in COLS)
    print(json.dumps({'dataset': DATASET, 'file': FILE, 'fileSha256': SHA256, 'rows': pf.metadata.num_rows, 'selectedGroups': groups,
                      'selectedCompressedBytes': bytes_selected, 'fileTotalBytes': fp.size}), flush=True)
    seen = set()
    counts = collections.Counter()
    series_counts = collections.Counter()
    videos = []
    source_rows = []
    row_offset = sum(pf.metadata.row_group(g).num_rows for g in range(START_GROUP))
    with (BASE / (STEM + '-video-checkpoints.jsonl')).open('w', encoding='utf-8') as output, (BASE / (STEM + '-excerpts.jsonl')).open('w', encoding='utf-8') as audit:
        for g in groups:
            local_row = 0
            for batch in pf.iter_batches(batch_size=32768, row_groups=[g], columns=COLS, use_threads=False):
                for r in batch.to_pylist():
                    row_index = row_offset + local_row
                    local_row += 1
                    counts['scannedRows'] += 1
                    identifier = str(r.get('video_id') or '')
                    if not re.fullmatch(r'[0-9]{15,21}', identifier):
                        counts['invalidId'] += 1
                        continue
                    if identifier in seen:
                        counts['duplicateIds'] += 1
                        continue
                    seen.add(identifier)
                    counts['uniqueIds'] += 1
                    if r.get('type') != 'video' or not r.get('duration_ms'):
                        counts['excludedPhotoOrNoDuration'] += 1
                        continue
                    if r.get('is_ad') or r.get('is_shop_video') or r.get('branded_content') or r.get('sound_muted'):
                        counts['excludedAdShopOrMuted'] += 1
                        continue
                    if r['duration_ms'] > 300000:
                        counts['excludedLongerThan5Minutes'] += 1
                        continue
                    caption = str(r.get('caption') or '').strip()
                    if not SIGNALS.search(compact(caption)):
                        counts['excludedNoThematicSignal'] += 1
                        continue
                    hit, why = classify(caption)
                    if not hit:
                        counts[why] += 1
                        continue
                    series, category, evidence = hit
                    post_date = r.get('posted_at')
                    iso_date = post_date.isoformat() if hasattr(post_date, 'isoformat') else str(post_date or '')
                    source_url = f'https://www.tiktok.com/@_/video/{identifier}'
                    excerpt = {'video_id': identifier, 'caption': caption, 'posted_at': iso_date,
                               'type': r['type'], 'duration_ms': r['duration_ms'], 'is_ad': r['is_ad'],
                               'is_shop_video': r.get('is_shop_video'), 'branded_content': r.get('branded_content'),
                               'sound_muted': r.get('sound_muted'), 'dataset_row_index': row_index,
                               'dataset_row_group': g, 'source_file': FILE, 'source_url': source_url}
                    archive = {'datasetUrl': f'https://huggingface.co/datasets/{DATASET}', 'revision': REVISION,
                               'fileUrl': URL, 'fileSha256': SHA256, 'rowKey': identifier, 'rowIndex': row_index,
                               'rowGroup': g, 'retrievedAt': retrieved, 'license': 'CC-BY-NC-4.0',
                               'licenseUrl': 'https://creativecommons.org/licenses/by-nc/4.0/',
                               'attribution': 'TikTok Videos (5.6 billion), datasocial, CC BY-NC 4.0',
                               'changes': 'Selected public metadata, deduplicated and classified by caption; no media copied.'}
                    video = {'id': 'tiktok-' + identifier, 'mediaKey': 'tiktok:' + identifier, 'tiktokId': identifier,
                             'provider': 'tiktok', 'category': category, 'series': series, 'character': '',
                             'title': re.sub(r'\s+', ' ', caption).strip()[:220], 'channel': None,
                             'channelUrl': None, 'authorHandle': None, 'authorUnavailable': True, 'creatorKnown': False,
                             'creatorCanonicalValidated': False, 'url': source_url,
                             'thumbnail': None, 'poster': None, 'posterType': 'unavailable',
                             'durationSeconds': round(r['duration_ms'] / 1000, 3),
                             'tags': list(dict.fromkeys(re.findall(r'#([\w]+)', caption.casefold())))[:30],
                             'postedAt': iso_date, 'metadataVerified': False, 'playbackVerified': False,
                             'verificationType': 'public-metadata-archive', 'archiveMetadataVerified': True,
                             'archiveSource': archive, 'metadataSource': URL, 'sourceCaption': caption,
                             'classificationEvidence': evidence, 'archiveRecord': excerpt}
                    output.write(json.dumps(video, ensure_ascii=False) + '\n')
                    audit.write(json.dumps(excerpt, ensure_ascii=False) + '\n')
                    videos.append(video)
                    counts['thematicVideos'] += 1
                    series_counts[series] += 1
                output.flush()
                audit.flush()
                if counts['scannedRows'] % 262144 < 32768:
                    progress = {**dict(counts), 'elapsedSeconds': round(time.monotonic()-start, 1), 'currentGroup': g}
                    (BASE / (STEM + '-progress.json')).write_text(json.dumps(progress, indent=2))
                    print(json.dumps(progress), flush=True)
            row_offset += pf.metadata.row_group(g).num_rows
    (BASE / (STEM + '-videos.json')).write_text(json.dumps(videos, ensure_ascii=False, indent=2))
    sampled = random.Random(20261205).sample(videos, min(100, len(videos)))
    (BASE / (STEM + '-quality-sample.json')).write_text(json.dumps([{k:r[k] for k in ['tiktokId','series','category','title','url','classificationEvidence']} for r in sampled], ensure_ascii=False, indent=2))
    report = {**dict(counts), 'seriesCounts': dict(series_counts.most_common()), 'elapsedSeconds': round(time.monotonic()-start, 1),
              'dataset': DATASET, 'revision': REVISION, 'sourceFile': FILE, 'selectedCompressedBytes': bytes_selected,
              'fileTotalBytes': fp.size, 'fileRowCount': pf.metadata.num_rows, 'scannedGroups': groups, 'fullArchiveNotScanned': True, 'authorHandleAvailable': False,
              'metadataVerified': False, 'playbackVerified': False, 'sampleSeed': 20261205,
              'license': 'CC-BY-NC-4.0', 'attributionRequired': True, 'retrievedAt': retrieved}
    (BASE / (STEM + '-report.json')).write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False), flush=True)

if __name__ == '__main__':
    main()
