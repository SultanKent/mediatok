# MEDIATOK public metadata ingestion

This bundle records the classification and provenance work for the frozen TikTok
metadata import. The three large incoming JSON files and their published source
excerpts are stored separately. `frozen-handoff.json` identifies their exact
SHA256 hashes and record counts.

## Scope

- DataSocial: 16,793 selected public post records from the October 2026 file and
  row groups 0–4 of the September 2026 file. The declared dataset license is
  CC BY-NC 4.0; the intended site use is personal and non-commercial. Retain the
  dataset attribution, license link and description of the selection changes.
- EinzzCookie: 164 selected public post records under the dataset's declared MIT
  license. The 950,656-row source contains only 6,258 distinct video IDs; repeated
  rows were not counted as new videos.
- No video streams, media files, comments, location fields or private profile
  extras were downloaded. Source IDs are exact strings.
- DataSocial has no creator handles. `channel`, `channelUrl` and `authorHandle`
  remain null, with `creatorKnown:false` and `creatorCanonicalValidated:false`.
  The dataset documents the `@_/video/{id}` address template. `_` is a placeholder,
  not the name of an identified creator.
- `metadataVerified:false` and `playbackVerified:false` are retained. Archive
  field parity is checked separately. The three oEmbed samples returned their
  requested IDs, but that is not a playback check.

## Local classification

Python 3.12 and its standard library are sufficient for `classify_archive.py` and
`finalize_datasocial.py`. All configuration paths are relative to the script
directory. `worlds.json` freezes the starting site taxonomy; additional explicit
aliases and ambiguity rules are in the classifier. `qa-rejections.json` and
`qa-overrides.json` preserve the concrete independent QA decisions.

Work in a copy of this bundle. To reproduce the final DataSocial classification,
place the frozen incoming JSON beside the scripts, then materialize the two
local inputs from the retained source records:

```python
import json
from pathlib import Path

for stem in ("datasocial", "datasocial-september"):
    rows = json.loads(Path(f"{stem}-videos.json").read_text())
    with Path(f"{stem}-video-checkpoints.jsonl").open("w") as checkpoints:
        with Path(f"{stem}-excerpts.jsonl").open("w") as excerpts:
            for row in rows:
                checkpoints.write(json.dumps(row, ensure_ascii=False) + "\n")
                excerpts.write(json.dumps(row["archiveRecord"], ensure_ascii=False) + "\n")
```

Run:

```sh
python finalize_datasocial.py datasocial
python finalize_datasocial.py datasocial-september
```

Compare the resulting file hashes to `frozen-handoff.json`. JSONL must be read by
file iteration, not `str.splitlines()`: genuine captions contain U+2028.

For the Einzz input, `candidates.jsonl` uses the minimal source excerpt schema
stored in each row's `archiveRecord`. `classify_archive.py` optionally accepts an
existing catalog path as its first argument for deduplication. Without that
argument it reads `existing-catalog.json` if supplied, otherwise it treats the
existing catalog as empty.

## Public metadata retrieval

Install `requirements.txt` only if repeating the remote Parquet retrieval. The
readers use documented HTTPS byte ranges and select public metadata leaf columns.
They never read `video` media fields or whole creator profile objects. The source
file URLs and repository revisions are pinned. Run in a separate working copy,
because retrieval writes intermediate JSONL and report files next to the scripts.

```sh
python scan_datasocial.py data/2026-10.parquet datasocial 0 2
python scan_datasocial.py data/2026-09.parquet datasocial-september 0 5
python scan_archive.py
```

The historical scan reports describe candidate stages before later QA fixes.
The locked accepted records are the exact finalizer inputs. A fresh full harvest
with the final expanded alias set may discover additional records; do not use its
candidate count as a substitute for the frozen output manifest.

The selected compressed metadata columns total 420,386,446 bytes for DataSocial
and 29,675,763 bytes for Einzz, plus HTTP/footer overhead. The 460 GB DataSocial
archive was not downloaded in full. October's complete file was inspected by
selected columns; September was limited to 5,232,720 of 98,594,752 rows.

## Files and external inputs

- `scan_*.py`: public metadata readers.
- `classify_archive.py`: deterministic caption classification and ambiguity guards.
- `finalize_datasocial.py`: local source-field parity check and final QA decisions.
- `worlds.json`, dataset provenance JSON, `datasocial-tree.json`: pinned config.
- `*-report.json`, `scan-plan.json`, `frozen-handoff.json`: retrieval and output audit.
- `*-dataset-card.md`: saved dataset license declarations and provenance.
- `sample-oembed-checks.json`: three bounded official embed metadata checks.
- `requirements.txt`: remote reader dependencies; not needed for local finalizers.

Large raw candidates, video checkpoints, source excerpt bodies, incoming JSON,
installed packages and downloaded media are deliberately not duplicated in this
small code bundle. Use the retained incoming/source audit files as external inputs.
