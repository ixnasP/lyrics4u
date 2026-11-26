import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractSongId, isNeteaseLink, findNeteaseLink, canonicalSongUrl } from './src/netease.js';

const ROOT = path.resolve(process.env.SITE_ROOT || path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT || 8080);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const BLOCKED_PREFIXES = ['.git', '.github', 'tests', 'tools', 'docs'];
// Local development only: SERVE_TESTS=1 also serves tests/visual/ (the visual-regression page).
const SERVE_TESTS = process.env.SERVE_TESTS === '1';
const BLOCKED_FILES = new Set(['server.mjs', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', '.gitignore']);

function cacheControlFor(rel) {
  if (rel === 'index.html' || rel === 'sw.js' || rel === 'manifest.webmanifest') {
    return 'no-cache';
  }
  if (rel.startsWith('icons/') || rel.startsWith('vendor/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=300, stale-while-revalidate=86400';
}

/* ====================================================================
 * 网易云音乐解析接口：GET /api/netease/song?url=<链接或歌曲 ID>
 * 浏览器直接请求网易云接口会被跨域拦住，封面也会弄脏 canvas，
 * 所以交给这里的服务端取：歌曲信息 + 原文歌词 + 官方译文 + 封面（data URL）。
 * 只允许访问网易云自己的域名，避免被当成任意 URL 代理。
 * ==================================================================== */

const NET_API_HEADERS = {
  Referer: 'https://music.163.com/',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  Accept: '*/*',
};
const NET_TIMEOUT = 12000;
const NET_MAX_JSON = 3 * 1024 * 1024;
const NET_MAX_COVER = 5 * 1024 * 1024;
const NET_SHORT_HOST = /(^|\.)163cn\.tv$/i;
const NET_PAGE_HOST = /(^|\.)music\.163\.com$/i;
const NET_IMAGE_HOST = /(^|\.)(music\.126\.net|126\.net)$/i;

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

function netError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function netDeadline() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NET_TIMEOUT);
  return { signal: ctrl.signal, done: () => clearTimeout(timer) };
}

async function netFetch(url, { redirect = 'follow' } = {}) {
  const deadline = netDeadline();
  try {
    return await fetch(url, { headers: NET_API_HEADERS, redirect, signal: deadline.signal });
  } finally {
    deadline.done();
  }
}

async function readLimited(res, max) {
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > max) throw new Error('response too large');
  return buf;
}

// 163cn.tv 短链不支持直接取到 id，跟随重定向直到落到歌曲页。
async function expandNeteaseLink(text) {
  const link = findNeteaseLink(text);
  if (!link) throw netError(400, '这看起来不是网易云的链接。');
  let url;
  try {
    url = new URL(link);
  } catch {
    throw netError(400, '链接格式不对，请重新复制。');
  }
  let fromShort = false;
  for (let hop = 0; hop < 6; hop += 1) {
    const direct = extractSongId(url.href);
    if (direct) return { id: direct, url: canonicalSongUrl(direct) };
    const host = url.hostname.toLowerCase();
    if (NET_SHORT_HOST.test(host)) {
      const r = await netFetch(url.href, { redirect: 'manual' });
      const loc = r.headers.get('location');
      if (!loc) throw netError(404, '这条分享短链已经失效了，请重新复制。');
      url = new URL(loc, url.href);
      fromShort = true;
      continue;
    }
    if (NET_PAGE_HOST.test(host)) {
      const pathHash = `${url.pathname}${url.hash || ''}`;
      // 短链落到歌单/专辑/歌手页：不是失效，是打开错了页面
      if (/(?:playlist|album|artist|radio|dj|mv)\b/i.test(pathHash) || /[?&](?:playlist|album|artist)\b/i.test(pathHash)) {
        throw netError(400, '这条链接打开的是歌单/专辑，请打开单曲后复制链接。');
      }
      throw netError(404, fromShort ? '这条分享短链已经失效了，请重新复制。' : '这个页面不是单曲页，请打开歌曲后再复制链接。');
    }
    throw netError(400, '只支持网易云音乐的歌曲链接。');
  }
  throw netError(404, '短链跳转次数太多，请直接粘贴歌曲页链接。');
}

async function fetchNeteaseSongInfo(id) {
  const url = `https://music.163.com/api/song/detail?ids=${encodeURIComponent(`[${id}]`)}`;
  const r = await netFetch(url);
  if (!r.ok) throw netError(502, 'upstream detail failed');
  const data = JSON.parse((await readLimited(r, NET_MAX_JSON)).toString('utf8'));
  return Array.isArray(data && data.songs) ? data.songs[0] : null;
}

async function fetchNeteaseLyrics(id) {
  const url = `https://music.163.com/api/song/lyric?os=pc&id=${id}&lv=-1&kv=-1&tv=-1`;
  try {
    const r = await netFetch(url);
    if (!r.ok) return { lrc: '', tlyric: '' };
    const data = JSON.parse((await readLimited(r, NET_MAX_JSON)).toString('utf8'));
    return {
      lrc: String((data && data.lrc && data.lrc.lyric) || ''),
      tlyric: String((data && data.tlyric && data.tlyric.lyric) || ''),
    };
  } catch (err) {
    console.warn('[netease] 取歌词失败', err && err.message);
    return { lrc: '', tlyric: '' };
  }
}

async function fetchNeteaseCover(picUrl) {
  if (!picUrl) return '';
  let url;
  try {
    url = new URL(String(picUrl));
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || !NET_IMAGE_HOST.test(url.hostname)) return '';
  url.searchParams.set('param', '700y700');
  try {
    const r = await netFetch(url.href);
    let type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r.ok || !type.startsWith('image/')) return '';
    if (type === 'image/jpg') type = 'image/jpeg'; // 有的 CDN 头写法不规范，浏览器不认
    const buf = await readLimited(r, NET_MAX_COVER);
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch (err) {
    console.warn('[netease] 取封面失败', err && err.message);
    return '';
  }
}

async function handleNeteaseSong(req, res) {
  try {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const raw = String(params.get('url') || params.get('id') || '').trim();
    if (!raw) throw netError(400, '请输入网易云歌曲链接或歌曲 ID。');
    if (raw.length > 1000) throw netError(400, '链接太长了，请只复制歌曲链接。');

    let id = extractSongId(raw);
    let songUrl = id ? canonicalSongUrl(id) : '';
    if (!id) {
      if (!isNeteaseLink(raw)) throw netError(400, '这看起来不是网易云歌曲链接。');
      const resolved = await expandNeteaseLink(raw);
      id = resolved.id;
      songUrl = resolved.url;
    }

    const song = await fetchNeteaseSongInfo(id);
    if (!song) throw netError(404, '没找到这首歌，请检查链接或歌曲 ID。');
    const pic = (song.album && (song.album.picUrl || song.album.blurPicUrl)) || '';
    const [lyrics, cover] = await Promise.all([fetchNeteaseLyrics(id), fetchNeteaseCover(pic)]);

    sendJson(res, 200, {
      ok: true,
      id: String(id),
      name: String(song.name || ''),
      artists: Array.isArray(song.artists) ? song.artists.map((a) => a && a.name).filter(Boolean).join('/') : '',
      album: String((song.album && song.album.name) || ''),
      duration: Number(song.duration) || 0,
      cover,
      lrc: lyrics.lrc,
      tlyric: lyrics.tlyric,
      url: songUrl,
    });
  } catch (err) {
    const status = Number(err && err.status) || 502;
    const message = status === 502 ? '网易云接口暂时不可用，请稍后重试。' : String((err && err.message) || '解析失败。');
    console.warn('[netease]', status, message);
    if (!res.headersSent) sendJson(res, status, { ok: false, error: message });
    else res.end();
  }
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? '' : 'ok');
    return;
  }

  if (pathname === '/api/netease/song') {
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    handleNeteaseSong(req, res);
    return;
  }

  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const top = rel.split('/')[0];
  const testPage = SERVE_TESTS && rel.startsWith('tests/visual/');
  if (!testPage && (BLOCKED_PREFIXES.includes(top) || BLOCKED_FILES.has(rel))) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(req.method === 'HEAD' ? '' : 'Not Found');
    return;
  }

  const full = path.resolve(ROOT, rel);
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(full, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(req.method === 'HEAD' ? '' : 'Not Found');
      return;
    }
    const ext = path.extname(full).toLowerCase();
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': cacheControlFor(rel),
      'ETag': etag,
      'Last-Modified': stat.mtime.toUTCString(),
      'X-Content-Type-Options': 'nosniff',
    };
    const inm = req.headers['if-none-match'];
    if (inm && inm.split(',').some((tag) => tag.trim() === etag || tag.trim() === '*')) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(full);
    stream.on('error', () => { if (!res.headersSent) res.writeHead(500); res.end(); });
    stream.pipe(res);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`lyric-card-generator listening on http://localhost:${PORT}`);
});
