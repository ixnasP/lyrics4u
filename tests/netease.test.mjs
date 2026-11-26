// 网易云链接与歌词整理的单元测试：链接解析、LRC 解析、双语对齐、歌词排列。
// 运行：node tests/netease.test.mjs（在项目根目录）
// 取数据的 fetchNeteaseSong 需要服务端，这里只测纯逻辑。

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  extractSongId, isNeteaseLink, findNeteaseLink, looksLikeNeteaseShare, canonicalSongUrl,
  parseLrc, alignLyrics, buildLyricsText,
} from '../src/netease.js';
import { parseLyrics } from '../src/lyrics.js';

/* ================================================================== */
/* 链接解析                                                            */
/* ================================================================== */

describe('netease: extractSongId', () => {
  it('accepts a bare numeric id', () => {
    assert.equal(extractSongId('536622304'), '536622304');
    assert.equal(extractSongId('  2094118217  '), '2094118217');
  });

  it('reads the id from desktop, hash and mobile song links', () => {
    assert.equal(extractSongId('https://music.163.com/song?id=536622304'), '536622304');
    assert.equal(extractSongId('https://music.163.com/#/song?id=536622304'), '536622304');
    assert.equal(extractSongId('https://y.music.163.com/m/song?id=536622304&uct2=abc'), '536622304');
    assert.equal(extractSongId('https://music.163.com/song/?id=536622304'), '536622304');
    assert.equal(extractSongId('分享单曲《Lemon》 https://music.163.com/song?id=536622304 来自@网易云音乐'), '536622304');
  });

  it('ignores pages that are not a single song', () => {
    assert.equal(extractSongId('https://music.163.com/#/playlist?id=123456'), null);
    assert.equal(extractSongId('https://music.163.com/album?id=123456'), null);
    assert.equal(extractSongId('https://music.163.com/artist?id=123456'), null);
    assert.equal(extractSongId('https://example.com/song?id=536622304'), null);
  });

  it('leaves short links to the server (no id in a 163cn.tv link)', () => {
    assert.equal(extractSongId('http://163cn.tv/HXkRhPz'), null);
    assert.ok(isNeteaseLink('http://163cn.tv/HXkRhPz'));
  });

  it('returns null for empty or unrelated input', () => {
    for (const value of ['', '   ', null, undefined, 'hello', '12', '12345abc']) {
      assert.equal(extractSongId(value), null, String(value));
    }
  });

  it('canonicalSongUrl points at the desktop song page', () => {
    assert.equal(canonicalSongUrl('536622304'), 'https://music.163.com/song?id=536622304');
  });
});

describe('netease: link detection', () => {
  it('finds the first NetEase link inside share copy', () => {
    const text = '分享单曲《沧海飞尘》: http://163cn.tv/HXkRhPz (@网易云音乐)';
    assert.equal(findNeteaseLink(text), 'http://163cn.tv/HXkRhPz');
    assert.ok(isNeteaseLink(text));
  });

  it('does not treat unrelated URLs as NetEase', () => {
    assert.equal(findNeteaseLink('https://example.com/song?id=1'), '');
    assert.equal(isNeteaseLink('https://music.163.com.evil.com/song?id=1'), false);
  });

  it('looksLikeNeteaseShare only accepts short share copy or a bare link', () => {
    assert.equal(looksLikeNeteaseShare('分享单曲《Lemon》: http://163cn.tv/HXkRhPz (@网易云音乐)'), true);
    assert.equal(looksLikeNeteaseShare('https://music.163.com/song?id=536622304'), true);
    assert.equal(looksLikeNeteaseShare('536622304'), false); // 纯数字不当分享文案
    assert.equal(looksLikeNeteaseShare('今天听了一首歌，链接在这里 https://music.163.com/song?id=536622304，真的很好听，推荐给你'), false);
    assert.equal(looksLikeNeteaseShare(''), false);
  });
});

/* ================================================================== */
/* 接口地址                                                            */
/* ================================================================== */

describe('netease: fetchNeteaseSong endpoint', () => {
  async function callWithBase(baseURI, input = 'https://music.163.com/song?id=1') {
    const realFetch = globalThis.fetch;
    const realDoc = globalThis.document;
    const seen = [];
    globalThis.document = { baseURI };
    globalThis.fetch = async (url) => {
      seen.push(String(url));
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    try {
      const { fetchNeteaseSong } = await import('../src/netease.js');
      await fetchNeteaseSong(input);
    } finally {
      globalThis.fetch = realFetch;
      if (realDoc === undefined) delete globalThis.document; else globalThis.document = realDoc;
    }
    return seen[0];
  }

  it('resolves the relative API path against the page directory (subpath deployments work)', async () => {
    assert.equal(
      await callWithBase('https://example.com/sub/'),
      'https://example.com/sub/api/netease/song?url=https%3A%2F%2Fmusic.163.com%2Fsong%3Fid%3D1',
    );
  });

  it('keeps the API path at the site root when the page is at the root', async () => {
    assert.equal(
      await callWithBase('https://example.com/'),
      'https://example.com/api/netease/song?url=https%3A%2F%2Fmusic.163.com%2Fsong%3Fid%3D1',
    );
  });
});

/* ================================================================== */
/* LRC 解析                                                            */
/* ================================================================== */

describe('netease: parseLrc', () => {
  it('drops timestamps, metadata and production credits', () => {
    const lrc = [
      '[ti:Lemon]',
      '[by:someone]',
      '[00:00.000] 作词 : 米津玄師',
      '[00:00.212] 作曲 : 米津玄師',
      '[00:00.851]夢ならばどれほどよかったでしょう',
      '[00:04.050]',
      '[00:06.650]未だにあなたのことを夢にみる',
    ].join('\n');
    assert.deepEqual(parseLrc(lrc), [
      { ms: 851, text: '夢ならばどれほどよかったでしょう' },
      { ms: 6650, text: '未だにあなたのことを夢にみる' },
    ]);
  });

  it('handles fraction digits, multiple timestamps and word timestamps', () => {
    const lrc = [
      '[00:06.79]Everyday 流れる雲を',
      '[00:19.39][00:41.25]同じ歌',
      '[00:23.61]<00:23.61>逐字<00:24.00>标注',
      '[01:02.345]最后的',
    ].join('\n');
    assert.deepEqual(parseLrc(lrc), [
      { ms: 6790, text: 'Everyday 流れる雲を' },
      { ms: 19390, text: '同じ歌' },
      { ms: 41250, text: '同じ歌' },
      { ms: 23610, text: '逐字标注' },
      { ms: 62345, text: '最后的' },
    ]);
  });

  it('keeps plain bracket text that is not an LRC tag only when timed', () => {
    const lrc = ['[Chorus]', '[00:10.00]Oh [Chorus]', '[00:12.00]'].join('\n');
    assert.deepEqual(parseLrc(lrc), [{ ms: 10000, text: 'Oh [Chorus]' }]);
  });

  it('drops credits written with English roles, spaces or production roles, and instrumental placeholders', () => {
    const lrc = [
      '[00:00.00] 作词 : 米津玄師',
      '[00:01.00] OP : Amuse Inc. & Fun House Inc.',
      '[00:02.00]SP：Amuse H.K. Ltd.',
      '[00:03.00] 制作人 Producer : 张三',
      '[00:04.00] 指挥家 : Craig Pruess',
      '[00:05.00] 人声 : Lidija Horvat Dunjko',
      '[00:06.00] 钢琴 : Maksim Mrvica',
      '[00:07.00] 打击乐 : Hrvoje Rupcic',
      '[00:08.00]纯音乐，请欣赏',
    ].join('\n');
    assert.deepEqual(parseLrc(lrc), []);
  });

  it('drops English credit lines and studio/role compounds', () => {
    const lrc = [
      '[00:01.00] 音频工程师 : Chris Laws',
      '[00:02.00] 主人声 : Ed Sheeran',
      '[00:03.00] 混音助理 : Geoff Swan',
      '[00:04.00] 母带工程师 : Stuart Hawkes',
      '[00:05.00] 录音室 : Greenbird Studio',
      '[00:06.00]Producers : Steve Mac / Ed Sheeran (Co.)',
      '[00:07.00]Drums : Chris Laws',
      '[00:08.00]Mixing : Mark "Spike" Stent',
      '[00:09.00]Lead & Background Vocals : Ed Sheeran',
      '[00:10.00]Mixed at The Mixsuite (South London)',
      '[00:11.00]Published by Ed Sheeran Limited',
      '[00:12.00]Recorded at Rokstone Studios, 2016',
      '[00:13.00]Mastered at Metropolis Mastering',
      "[00:14.00]The club isn't the best place to find a lover",
    ].join('\n');
    assert.deepEqual(parseLrc(lrc), [
      { ms: 14000, text: "The club isn't the best place to find a lover" },
    ]);
  });

  it('treats NetEase instrumental placeholder as no lyrics', () => {
    assert.deepEqual(parseLrc('[00:05.00]纯音乐，请欣赏'), []);
    assert.deepEqual(parseLrc('[00:05.00]此歌曲为没有填词的纯音乐，请您欣赏'), []);
  });

  it('keeps lyric lines that merely contain a colon', () => {
    const lrc = ['[00:10.00]他说：我爱你', '[00:12.00]Hello : world', '[00:14.00]词不达意'].join('\n');
    assert.deepEqual(parseLrc(lrc), [
      { ms: 10000, text: '他说：我爱你' },
      { ms: 12000, text: 'Hello : world' },
      { ms: 14000, text: '词不达意' },
    ]);
  });

  it('does not mistake real lyric lines starting with a role character for credits', () => {
    const lrc = ['[00:10.00]曲终人散', '[00:12.00]词不达意', '[00:14.00]作曲家的下午'].join('\n');
    assert.deepEqual(parseLrc(lrc), [
      { ms: 10000, text: '曲终人散' },
      { ms: 12000, text: '词不达意' },
      { ms: 14000, text: '作曲家的下午' },
    ]);
  });

  it('returns [] for empty input', () => {
    assert.deepEqual(parseLrc(''), []);
    assert.deepEqual(parseLrc(null), []);
  });
});

/* ================================================================== */
/* 双语对齐                                                            */
/* ================================================================== */

describe('netease: alignLyrics', () => {
  it('aligns original and translated lines by timestamp', () => {
    const lrc = '[00:00.851]夢ならばどれほどよかったでしょう\n[00:06.650]未だにあなたのことを夢にみる';
    const tl = '[00:00.851]如果这一切都是梦境该有多好\n[00:06.650]至今仍能与你在梦中相遇';
    assert.deepEqual(alignLyrics(lrc, tl), [
      { o: '夢ならばどれほどよかったでしょう', t: '如果这一切都是梦境该有多好', ms: 851 },
      { o: '未だにあなたのことを夢にみる', t: '至今仍能与你在梦中相遇', ms: 6650 },
    ]);
  });

  it('tolerates a small timing offset and missing translations', () => {
    const lrc = '[00:10.000]One\n[00:14.000]Two\n[00:18.000]Three';
    const tl = '[00:10.300]一\n[00:18.000]三';
    assert.deepEqual(alignLyrics(lrc, tl), [
      { o: 'One', t: '一', ms: 10000 },
      { o: 'Two', t: '', ms: 14000 },
      { o: 'Three', t: '三', ms: 18000 },
    ]);
  });

  it('does not force a far-away translation onto a line', () => {
    const lrc = '[00:10.000]One\n[00:30.000]Two';
    const tl = '[00:10.000]一\n[00:31.500]二';
    assert.deepEqual(alignLyrics(lrc, tl), [
      { o: 'One', t: '一', ms: 10000 },
      { o: 'Two', t: '', ms: 30000 },
    ]);
  });

  it('skips a "translation" that is identical to the original', () => {
    const lrc = '[00:10.000]同一句';
    const tl = '[00:10.000]同一句';
    assert.deepEqual(alignLyrics(lrc, tl), [{ o: '同一句', t: '', ms: 10000 }]);
  });

  it('returns empty groups when there is no lyric text', () => {
    assert.deepEqual(alignLyrics('', ''), []);
    assert.deepEqual(alignLyrics('', '[00:01.00]译'), []);
  });

  it('falls back to line pairing when the lyrics have no timestamps at all', () => {
    const lrc = '第一句\n第二句\n作词 : 张三\n第三句';
    assert.deepEqual(alignLyrics(lrc, ''), [
      { o: '第一句', t: '', ms: 0 },
      { o: '第二句', t: '', ms: 1 },
      { o: '第三句', t: '', ms: 2 },
    ]);
    const tl = 'First\nSecond\nThird';
    assert.deepEqual(alignLyrics(lrc, tl), [
      { o: '第一句', t: 'First', ms: 0 },
      { o: '第二句', t: 'Second', ms: 1 },
      { o: '第三句', t: 'Third', ms: 2 },
    ]);
  });
});

/* ================================================================== */
/* 歌词排列                                                            */
/* ================================================================== */

describe('netease: buildLyricsText', () => {
  const groups = [
    { o: 'one', t: '一' },
    { o: 'two', t: '二' },
  ];

  it('uses alternating bilingual layout when every line is translated', () => {
    assert.deepEqual(buildLyricsText(groups), { text: 'one\n一\ntwo\n二', mode: 'bilingual' });
  });

  it('uses blank-line blocks when only some lines are translated', () => {
    const partial = [{ o: 'one', t: '一' }, { o: 'two', t: '' }, { o: 'three', t: '三' }];
    assert.deepEqual(buildLyricsText(partial), { text: 'one\n一\n\ntwo\n\nthree\n三', mode: 'blocks' });
  });

  it('uses plain single-language layout when there is no translation', () => {
    const none = [{ o: 'one', t: '' }, { o: 'two', t: '' }];
    assert.deepEqual(buildLyricsText(none), { text: 'one\ntwo', mode: 'single' });
  });

  it('returns empty text for no groups', () => {
    assert.deepEqual(buildLyricsText([]), { text: '', mode: 'single' });
    assert.deepEqual(buildLyricsText(null), { text: '', mode: 'single' });
  });

  // 生成出来的文本要能被现有的歌词解析器原样读回去，否则卡片会串行。
  for (const [name, source] of [
    ['fully translated', [{ o: 'a1', t: 't1' }, { o: 'a2', t: 't2' }]],
    ['partially translated', [{ o: 'a1', t: 't1' }, { o: 'a2', t: '' }, { o: 'a3', t: 't3' }]],
    ['untranslated', [{ o: 'a1', t: '' }, { o: 'a2', t: '' }]],
  ]) {
    it(`round-trips through parseLyrics (${name})`, () => {
      const built = buildLyricsText(source);
      const parsed = parseLyrics(built.text, built.mode);
      assert.deepEqual(parsed, source.map((g) => ({ o: g.o, t: g.t })));
    });
  }
});