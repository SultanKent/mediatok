import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTikTokComments } from '../lib/tiktok-comments.mjs';

test('imports visible text only for the requested TikTok and deduplicates concurrent fetches', async () => {
  const id = '7687361369980620053';
  const comment = { cid: '7654000000000000000', aweme_id: id, status: 1, text: 'Hi', user: { nickname: 'Reader' } };
  let calls = 0;
  const fetchImpl = async url => {
    calls++;
    assert.equal(url.searchParams.get('aweme_id'), id);
    return Response.json({ status_code: 0, comments: [comment, { ...comment, no_show: true }, { ...comment, aweme_id: 'other' }, { ...comment, text: ' ' }] });
  };
  const [a,b] = await Promise.all([loadTikTokComments(id,fetchImpl),loadTikTokComments(id,fetchImpl)]);
  assert.deepEqual(a,[{id:comment.cid,author:'Reader',text:'Hi'}]);
  assert.deepEqual(a,b);
  assert.equal(calls,1);
});
