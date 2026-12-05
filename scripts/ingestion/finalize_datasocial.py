"""Reclassify a completed metadata scan locally and attach the audited excerpt."""
import collections
import json
import pathlib
import random
import sys
from classify_archive import classify

BASE = pathlib.Path(__file__).resolve().parent

def main():
    stem = sys.argv[1] if len(sys.argv) > 1 else 'datasocial'
    input_file = BASE / (stem + '-video-checkpoints.jsonl')
    excerpts = {r['video_id']: r for r in (json.loads(line) for line in (BASE / (stem + '-excerpts.jsonl')).open())}
    reject_file = BASE / 'qa-rejections.json'
    explicit_rejects = json.loads(reject_file.read_text()) if reject_file.exists() else {}
    override_file = BASE / 'qa-overrides.json'
    overrides = json.loads(override_file.read_text()) if override_file.exists() else {}
    accepted, rejected, series = [], collections.Counter(), collections.Counter()
    for line in input_file.open():
        r = json.loads(line)
        if r['tiktokId'] in explicit_rejects:
            rejected['independent-qa-rejection'] += 1
            continue
        e = excerpts[r['tiktokId']]
        assert e['video_id'] == r['tiktokId'] and e['caption'] == r['sourceCaption']
        assert e['duration_ms'] / 1000 == r['durationSeconds']
        assert e['dataset_row_index'] == r['archiveSource']['rowIndex']
        assert e['dataset_row_group'] == r['archiveSource']['rowGroup']
        result, reason = classify(e['caption'])
        if r['tiktokId'] in overrides:
            o = overrides[r['tiktokId']]
            result = (o['series'], o['category'], o['evidence'])
        if not result:
            rejected[reason] += 1
            continue
        r['series'], r['category'], r['classificationEvidence'] = result
        r.update({'channel': None, 'channelUrl': None, 'authorHandle': None, 'creatorKnown': False,
                  'creatorCanonicalValidated': False, 'authorUnavailable': True, 'archiveRecord': e})
        accepted.append(r)
        series[r['series']] += 1
    report = {'accepted': len(accepted), 'rejectedAfterStrictPass': dict(rejected), 'seriesCounts': dict(series.most_common()),
              'sourceRowsAudited': True, 'metadataVerified': False, 'playbackVerified': False,
              'creatorKnown': False, 'partialArchive': True, 'license': 'CC-BY-NC-4.0'}
    (BASE / (stem + '-videos.json')).write_text(json.dumps(accepted, ensure_ascii=False, indent=2))
    (BASE / (stem + '-strict-report.json')).write_text(json.dumps(report, ensure_ascii=False, indent=2))
    sample = random.Random(20261205).sample(accepted, min(100, len(accepted)))
    (BASE / (stem + '-quality-sample.json')).write_text(json.dumps([{k:r[k] for k in ['tiktokId','series','category','title','url','classificationEvidence']} for r in sample], ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False))

if __name__ == '__main__':
    main()
