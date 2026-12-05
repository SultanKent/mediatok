import test from 'node:test';
import assert from 'node:assert/strict';
import { loadYouTubeComments, loadYouTubeReplies } from '../lib/youtube-comments.mjs';

test('loads page 1 of YouTube comments with exact statistics total, chronological replies, and avatar sanitization', async () => {
  const videoId = 'AbCdEfGh123';
  const calls = [];
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    calls.push(u);
    if (u.pathname.endsWith('/videos')) {
      assert.equal(u.searchParams.get('id'), videoId);
      assert.equal(u.searchParams.get('part'), 'statistics');
      return Response.json({ items: [{ statistics: { commentCount: '1842' } }] });
    }
    assert.equal(u.pathname, '/youtube/v3/commentThreads');
    assert.equal(u.searchParams.get('videoId'), videoId);
    assert.equal(u.searchParams.get('maxResults'), '50');
    assert.equal(u.searchParams.get('order'), 'relevance');
    assert.equal(u.searchParams.get('textFormat'), 'plainText');
    assert.equal(u.searchParams.get('key'), 'TEST_KEY');
    return Response.json({
      nextPageToken: 'NEXT_PAGE_TOKEN_001',
      items: [
        {
          id: 'UgzThread1',
          snippet: {
            totalReplyCount: 7,
            topLevelComment: {
              id: 'UgzThread1',
              snippet: {
                authorDisplayName: '@BerserkFan',
                authorProfileImageUrl: 'https://yt3.ggpht.com/ytc/safe-avatar=s48',
                textOriginal: 'Best Griffith edit ever',
                likeCount: 540,
                publishedAt: '2025-05-01T12:00:00Z',
              },
            },
          },
          replies: {
            comments: [
              {
                id: 'UgzThread1.r2',
                snippet: {
                  authorDisplayName: '@SecondReply',
                  authorProfileImageUrl: 'https://evil.example/avatar.png',
                  textOriginal: 'Newer reply',
                  likeCount: 2,
                  publishedAt: '2025-05-02T10:00:00Z',
                },
              },
              {
                id: 'UgzThread1.r1',
                snippet: {
                  authorDisplayName: '@FirstReply',
                  authorProfileImageUrl: 'https://yt3.googleusercontent.com/ok=s48',
                  textOriginal: 'Older reply',
                  likeCount: 15,
                  publishedAt: '2025-05-01T13:00:00Z',
                },
              },
            ],
          },
        },
      ],
    });
  };

  const res = await loadYouTubeComments(videoId, { apiKey: 'TEST_KEY', fetchImpl });
  assert.equal(calls.length, 2);
  assert.equal(res.total, 1842);
  assert.equal(res.nextPageToken, 'NEXT_PAGE_TOKEN_001');
  assert.equal(res.order, 'relevance');
  assert.equal(res.comments.length, 1);
  assert.equal(res.comments[0].author, 'BerserkFan');
  assert.equal(res.comments[0].avatar, 'https://yt3.ggpht.com/ytc/safe-avatar=s48');
  assert.equal(res.comments[0].likes, 540);
  assert.equal(res.comments[0].rcount, 7);
  // Embedded replies reversed to chronological order, and untrusted avatar stripped
  assert.deepEqual(
    res.comments[0].replies.map((r) => ({ id: r.id, author: r.author, avatar: r.avatar || '' })),
    [
      { id: 'UgzThread1.r1', author: 'FirstReply', avatar: 'https://yt3.googleusercontent.com/ok=s48' },
      { id: 'UgzThread1.r2', author: 'SecondReply', avatar: '' },
    ]
  );

  // Subsequent identical call hits bounded memory cache
  const cached = await loadYouTubeComments(videoId, { apiKey: 'TEST_KEY', fetchImpl });
  assert.equal(calls.length, 2);
  assert.deepEqual(cached, res);
});

test('loads paginated time-sorted page 2 without re-fetching video statistics', async () => {
  const videoId = 'XyZ98765432';
  const calls = [];
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    calls.push(u);
    assert.equal(u.pathname, '/youtube/v3/commentThreads');
    assert.equal(u.searchParams.get('order'), 'time');
    assert.equal(u.searchParams.get('pageToken'), 'PAGE_2_TOK');
    return Response.json({
      items: [
        {
          id: 'UgzThread2',
          snippet: {
            totalReplyCount: 0,
            topLevelComment: {
              id: 'UgzThread2',
              snippet: {
                authorDisplayName: 'FreshViewer',
                textOriginal: 'Just saw this edit!',
                likeCount: 0,
                publishedAt: '2026-01-10T08:00:00Z',
              },
            },
          },
        },
      ],
    });
  };

  const res = await loadYouTubeComments(videoId, {
    apiKey: 'TEST_KEY',
    order: 'time',
    pageToken: 'PAGE_2_TOK',
    fetchImpl,
  });
  assert.equal(calls.length, 1);
  assert.equal(res.order, 'time');
  assert.equal(res.nextPageToken, null);
  assert.equal(res.comments.length, 1);
  assert.equal(res.comments[0].text, 'Just saw this edit!');
});

test('handles commentsDisabled gracefully and surfaces missing_api_key / quota_exceeded / invalid_id errors', async () => {
  await assert.rejects(() => loadYouTubeComments('bad', { apiKey: 'K' }), /invalid_id/);
  await assert.rejects(() => loadYouTubeComments('dQw4w9WgXcQ', { apiKey: '' }), /missing_api_key/);
  await assert.rejects(
    () => loadYouTubeComments('dQw4w9WgXcQ', { apiKey: 'K', pageToken: 'bad token with spaces' }),
    /invalid_page_token/
  );

  const disabledRes = await loadYouTubeComments('DisAbled123', {
    apiKey: 'K',
    fetchImpl: async (url) => {
      if (String(url).includes('/videos')) return Response.json({ items: [] });
      return Response.json(
        { error: { errors: [{ reason: 'commentsDisabled' }] } },
        { status: 403 }
      );
    },
  });
  assert.deepEqual(disabledRes, { comments: [], total: 0, nextPageToken: null, disabled: true });

  await assert.rejects(
    () =>
      loadYouTubeComments('QuoTaHit123', {
        apiKey: 'K',
        fetchImpl: async (url) => {
          if (String(url).includes('/videos')) return Response.json({ items: [] });
          return Response.json(
            { error: { errors: [{ reason: 'quotaExceeded' }] } },
            { status: 403 }
          );
        },
      }),
    /quota_exceeded/
  );
});

test('loads YouTube reply thread pages and validates parentId', async () => {
  await assert.rejects(() => loadYouTubeReplies('short', { apiKey: 'K' }), /invalid_id/);
  await assert.rejects(() => loadYouTubeReplies('UgzParent1234', { apiKey: '' }), /missing_api_key/);

  const res = await loadYouTubeReplies('UgzParent1234', {
    apiKey: 'TEST_KEY',
    fetchImpl: async (url) => {
      const u = new URL(String(url));
      assert.equal(u.pathname, '/youtube/v3/comments');
      assert.equal(u.searchParams.get('parentId'), 'UgzParent1234');
      assert.equal(u.searchParams.get('maxResults'), '50');
      return Response.json({
        items: [
          {
            id: 'UgzParent1234.r2',
            snippet: { authorDisplayName: '@Two', textOriginal: 'Reply 2', likeCount: 3 },
          },
          {
            id: 'UgzParent1234.r1',
            snippet: { authorDisplayName: '@One', textOriginal: 'Reply 1', likeCount: 9 },
          },
        ],
      });
    },
  });

  assert.equal(res.nextPageToken, null);
  assert.deepEqual(
    res.replies.map((r) => r.author),
    ['One', 'Two']
  );
});
