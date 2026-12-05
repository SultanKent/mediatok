"""Fetch counters only from the pinned public archive rows cited for site videos."""
import concurrent.futures as cf
from collections import defaultdict
from pathlib import Path
import json
import re
import fsspec
import pyarrow as pa
import pyarrow.parquet as pq

root = Path(__file__).resolve().parents[2]
groups = defaultdict(dict)
for f in root.glob('public/sources/*.json'):
    for v in json.loads(f.read_text()):
        a = v.get('archiveSource') or {}
        url = a.get('fileUrl') or ''
        if not re.fullmatch(r'https://huggingface\.co/datasets/datasocial/tiktok-5\.6B-videos/resolve/a466d03349b4afa490ac8906c8b5d17f6006abc0/data/2026-(09|10)\.parquet', url):
            continue
        groups[url, a['rowGroup']][a['rowIndex']] = a['rowKey']
fields = ['video_id', 'views', 'likes', 'comments', 'shares', 'stats_updated_at']
def get(task):
    (url, i), targets = task
    with fsspec.open(url, 'rb', block_size=65536, cache_type='readahead', client_kwargs={'trust_env':True}) as fs:
        parquet = pq.ParquetFile(fs)
        begin = sum(parquet.metadata.row_group(j).num_rows for j in range(i))
        columns = set(parquet.schema.names)
        selected = [c for c in fields if c in columns]
        if 'views' not in selected: raise ValueError(columns)
        table = parquet.read_row_group(i, columns=selected, use_threads=True)
        indexes = sorted(targets)
        actual = table.take(pa.array([k-begin for k in indexes])).to_pylist()
        result={}
        for row, j in zip(actual,indexes,strict=True):
            match = str(row.pop('video_id'))
            assert match == targets[j], (url, i, j, targets[j], match)
            measured = row.pop('stats_updated_at',None)
            result[match] = {**{k:v for k,v in row.items() if isinstance(v,int) and v>=0},'measuredAt':measured.isoformat() if measured else None}
        print(url.rsplit('/',1)[-1], i, len(result), sum(int((k.get('views') or 0)>0) for k in result.values()), flush=True)
        return result

out = {}
with cf.ThreadPoolExecutor(max_workers=4) as pool:
    for task in cf.as_completed([pool.submit(get,t) for t in groups.items()]):
        try:
            out.update(task.result())
        except Exception as e:
            print(type(e).__name__, str(e).split('?')[0][:200], flush=True)
if len(out) != sum(map(len, groups.values())):
    raise SystemExit(f'Only {len(out)} exact archive records read; output has not been replaced')
(root / 'public/recommendation-metrics.json').write_text(
    json.dumps(out,sort_keys=True,separators=(',',':'))+'\n')
print('Total matching source records:',len(out),flush=True)
