// 网易云音乐链接识别：链接 → 歌曲 ID，LRC → 原文/译文分组。
// 这里的解析逻辑都不碰 DOM，可以在 Node 里直接跑单元测试。
// 真正取数据走同源接口 `NETEASE_API`（server.mjs 里的 /api/netease/song），
// 纯静态部署没有这个接口，会给出明确提示。

import { NETEASE_API } from './config.js';

// 歌曲页 / 短链 / app 分享文案里的链接。只认网易云自己的域名，避免把别的链接当歌词导入。
const LINK_RE = /https?:\/\/(?:[a-z0-9-]+\.)*(?:music\.163\.com|163cn\.tv)\/[^\s"'<>，。；、）)】\]]*/gi;
// 纯数字的歌曲 ID
const ID_RE = /^\d{3,20}$/;
// LRC 时间标签：[mm:ss.xx] / [mm:ss] / [hh:mm:ss]，一行的开头可能有多个
const TIME_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
// 增强型 LRC 的逐字时间标签 <mm:ss.xx>
const WORD_TIME_RE = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
// [ti:..] [ar:..] [al:..] [by:..] [offset:..] 这类元数据
const META_RE = /\[\s*[A-Za-z]{1,12}\s*:[^\]]*\]/g;
// 歌词文件里的制作信息，例如「作词 : 张三」「OP : Amuse Inc.」「指挥家 : …」，不该出现在卡片里。
// 允许角色后面跟英文写法（如「制作人 Producer:」）和空格，但必须带冒号，避免误伤「曲终人散」这类歌词。
const CREDIT_ROLES = [
  '作词', '作曲', '编曲', '词曲', '作词人', '作曲人', '制作人', '制作', '出品人', '出品', '监制',
  '混音师', '混音助理', '混音', '母带工程师', '母带师', '母带制作', '母带', '录音师', '录音室',
  '录音棚', '录音', '音频工程师', '主人声', '人声', '和声编写', '和声', '配唱制作人', '声乐指导',
  '吉他', '贝斯', '鼓', '键盘', '弦乐', '钢琴', '打击乐', '指挥家', '指挥', '演唱', '原唱', '演奏',
  '小提琴', '大提琴', '中提琴', '长笛', '小号', '长号', '圆号', '合成器', '编程', '助理',
  '统筹', '企划', '发行', '出版', '版权', '说唱', '伴唱', '合唱', '词', '曲', 'OP', 'SP', 'ISRC',
].join('|');
const CREDIT_RE = new RegExp(`^(?:${CREDIT_ROLES})(?:\\s*[A-Za-z][A-Za-z /&.'-]*)?\\s*[:：]`, 'i');
// 英文制作名单常见的键名（Producers / Drums / Mixing / Lead & Background Vocals…）
const CREDIT_WORD_RE = /(?:producer|produced|production|vocal|drums?|percussion|guitar|keyboard|bass|piano|strings?|horns?|arrang|compos|written|lyric|mix(?:ed|ing)?|master(?:ed|ing)?|record(?:ed|ing)?|engineer|publish|management|art ?direction|photograph|design|a&r|executive|additional|programmi?ng)/i;
// 「Mixed at …」「Published by …」这类没有冒号的名单行
const CREDIT_PHRASE_RE = /^(?:mixed|recorded|mastered|published)\s+(?:at|by)\b/i;
// 网易云给纯音乐/无歌词歌曲的占位文案，不是歌词
const NO_LYRIC_RE = /^(?:纯音乐[，,]\s*请欣赏[。.!！]*|此歌曲为没有填词的纯音乐[^]*|暂无歌词[。.!！]*|该歌曲暂无歌词[。.!！]*)$/;

/**
 * 这一行是不是制作信息 / 占位文案（不该画进歌词卡片）。
 * 中文按角色名判断；英文按「键名 + 冒号」启发式判断，键名里出现制作类词才算。
 */
function isCreditLine(text) {
  if (CREDIT_RE.test(text)) return true;
  if (CREDIT_PHRASE_RE.test(text)) return true;
  if (NO_LYRIC_RE.test(text)) return true;
  // 英文名单：「Lead & Background Vocals : Ed Sheeran」。键名每个词都得是制作类词汇，
  // 值要像人名/机构名（大写或数字开头），避免误删「Piano: the only friend I have」这类歌词。
  const m = text.match(/^([A-Za-z][A-Za-z &/.'-]{0,58}?)\s*[:：]\s*(\S.*)$/);
  if (m && isCreditKey(m[1]) && /^[A-Z0-9"“'(]/.test(m[2])) return true;
  return false;
}

// 英文名单键名里允许出现的修饰词（本身不是角色，但常和角色连用）
const CREDIT_FILLER_RE = /^(?:and|lead|background|backing|assistants?|co\.?|additional|executive|chief|main|sound|audio|studio|music|all|instruments?|synths?|synthesizers?|sax(?:ophone)?|trumpet|violin|cello|flute|bvs?)$/i;

function isCreditKey(key) {
  const words = String(key).split(/[\s&/,]+/).filter(Boolean);
  if (!words.length || words.length > 5) return false;
  return words.every((w) => CREDIT_WORD_RE.test(w) || CREDIT_FILLER_RE.test(w))
    && words.some((w) => CREDIT_WORD_RE.test(w));
}
// 翻译和原文的时间轴最多差这么多毫秒时，仍按同一句处理
const ALIGN_TOLERANCE = 600;

/** 从一段文字里找出第一个网易云链接（分享文案里也适用）；找不到返回 ''。 */
export function findNeteaseLink(text) {
  LINK_RE.lastIndex = 0;
  const m = String(text ?? '').match(LINK_RE);
  return m && m.length ? m[0] : '';
}

/** 这段文字里有没有网易云链接。 */
export function isNeteaseLink(text) {
  return !!findNeteaseLink(text);
}

/** 从网易云歌曲页链接里取歌曲 ID；歌单/专辑/歌手页返回 null。 */
function songIdFromUrl(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!/(^|\.)music\.163\.com$/.test(host)) return null; // 短链 163cn.tv 要交给服务端展开
  // 路径和 hash 连起来看：/song?id=1 和 /#/song?id=1 都算
  const pathPart = `${url.pathname}${url.hash || ''}`;
  if (!/\/song(?:\?|\/|$)/.test(pathPart)) return null;
  // id 可能在 ? 上，也可能在 #/song?id= 里
  const m = `${url.search}${url.hash || ''}`.match(/[?&#]id=(\d{3,20})/);
  return m ? m[1] : null;
}

/**
 * 把用户输入的任意文字变成歌曲 ID：
 * - 纯数字 ID 直接用；
 * - music.163.com 的歌曲页链接（含手机版 / #/ 形式）取出 id 参数；
 * - 163cn.tv 短链取不到 ID，返回 null（要让服务端跳一次）。
 */
export function extractSongId(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (ID_RE.test(raw)) return raw;
  LINK_RE.lastIndex = 0;
  for (const link of raw.match(LINK_RE) || []) {
    const id = songIdFromUrl(link);
    if (id) return id;
  }
  return null;
}

export function canonicalSongUrl(id) {
  return `https://music.163.com/song?id=${encodeURIComponent(String(id))}`;
}

/**
 * 判断这段粘贴内容是不是「分享单曲」的短文案（链接 + 歌名 + @网易云音乐）。
 * 用来决定要不要接管粘贴：只有几乎全是链接的分享文案才自动识别，
 * 正文里提到链接的普通歌词还是按原文粘贴。
 */
export function looksLikeNeteaseShare(text) {
  const raw = String(text ?? '').trim();
  if (!raw || raw.length > 400 || ID_RE.test(raw)) return false;
  if (!findNeteaseLink(raw)) return false;
  const rest = raw.replace(LINK_RE, '').replace(/https?:\/\//g, '').trim();
  if (!rest) return true; // 只粘了一条链接
  // 剩下必须像「分享」文案；普通句子里提到链接就不接管粘贴
  if (!/(分享(?:单曲|歌曲|歌单|专辑|电台|mv)|网易云音乐|网易云)/.test(rest)) return false;
  const leftover = rest
    .replace(/分享(?:单曲|歌曲|歌单|专辑|电台|mv)|@?网易云音乐|网易云音乐|网易云|来自/gi, '')
    .replace(/[《》「」【】()（）\[\]<>"'`~!@#$%^&*+=|\\/:;,.?！？，。；：、\s-]/g, '');
  return leftover.length <= 24;
}

function fractionToMs(frac) {
  const digits = String(frac ?? '').replace(/\D/g, '').slice(0, 3);
  if (!digits) return 0;
  return Number(digits.padEnd(3, '0'));
}

/**
 * 没有时间轴的纯文本歌词（少数老歌/纯音乐接口会这么返回）：
 * 按行取正文，去掉元数据和制作信息。
 */
function parsePlainLines(raw) {
  const out = [];
  for (const line of String(raw ?? '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const text = line
      .replace(TIME_RE, '')
      .replace(WORD_TIME_RE, '')
      .replace(META_RE, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text || isCreditLine(text)) continue;
    out.push(text);
  }
  return out;
}

/**
 * 解析 LRC：只保留有时间轴、且有正文的行；去掉时间标签、逐字标签、元数据和制作信息。
 * 同一行带多个时间标签时展开成多条。返回 [{ ms, text }]，保持原顺序。
 */
export function parseLrc(raw) {
  const out = [];
  const source = String(raw ?? '').replace(/^\uFEFF/, '');
  for (const line of source.split(/\r\n|\r|\n/)) {
    if (!line.trim()) continue;
    const times = [];
    TIME_RE.lastIndex = 0;
    let m;
    while ((m = TIME_RE.exec(line))) times.push(Number(m[1]) * 60000 + Number(m[2]) * 1000 + fractionToMs(m[3]));
    if (!times.length) continue; // 没有时间轴的行（说明文字、空行）跳过
    const text = line
      .replace(TIME_RE, '')
      .replace(WORD_TIME_RE, '')
      .replace(META_RE, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text || isCreditLine(text)) continue;
    for (const ms of times) out.push({ ms, text });
  }
  return out;
}

/** 在有序时间轴里找离 target 最近、且距离在容差内的下标；没有返回 -1。 */
function nearestIndex(times, target) {
  let lo = 0;
  let hi = times.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= target) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  let pick = -1;
  let pickGap = Infinity;
  for (const i of [best, best + 1]) {
    if (i < 0 || i >= times.length) continue;
    const gap = Math.abs(times[i] - target);
    if (gap <= ALIGN_TOLERANCE && gap < pickGap) {
      pick = i;
      pickGap = gap;
    }
  }
  return pick;
}

/**
 * 把原文 LRC 和译文 LRC 按时间轴对齐成 [{ o, t, ms }]。
 * 译文缺失、和原文相同（比如中文歌自带的「翻译」）时 t 为空字符串。
 */
export function alignLyrics(lrcText, tlyricText) {
  let orig = parseLrc(lrcText);
  let trans = parseLrc(tlyricText || '').filter((line) => line.text);

  // 原文完全没有时间轴时，退回按行配对（译文也按行配对，不硬套时间戳）
  if (!orig.length) {
    const plainOrig = parsePlainLines(lrcText);
    if (!plainOrig.length) return [];
    const plainTrans = trans.length ? [] : parsePlainLines(tlyricText || '');
    return plainOrig.map((text, i) => {
      const t = plainTrans[i] || '';
      return { o: text, t: t === text ? '' : t, ms: i };
    });
  }

  const exact = new Map();
  for (const line of trans) if (!exact.has(line.ms)) exact.set(line.ms, line.text);
  const times = [...exact.keys()].sort((a, b) => a - b);

  const groups = [];
  for (const line of orig) {
    let t = exact.get(line.ms) || '';
    if (!t && times.length) {
      const i = nearestIndex(times, line.ms);
      if (i >= 0) t = exact.get(times[i]) || '';
    }
    if (t === line.text) t = '';
    groups.push({ o: line.text, t, ms: line.ms });
  }
  return groups;
}

/**
 * 分组 → 歌词文本框内容和对应的排列方式。
 * - 全部都有译文：「交替双语」，一行原文一行译文；
 * - 只译了一部分：用「空行分段」，每段原文 + 可选译文，缺译文的地方不会串行；
 * - 完全没有译文：「纯单语」。
 */
export function buildLyricsText(groups) {
  const list = Array.isArray(groups) ? groups.filter((g) => g && g.o) : [];
  if (!list.length) return { text: '', mode: 'single' };
  const hasTrans = list.some((g) => g.t);
  if (!hasTrans) return { text: list.map((g) => g.o).join('\n'), mode: 'single' };
  if (list.every((g) => g.t)) {
    return { text: list.map((g) => `${g.o}\n${g.t}`).join('\n'), mode: 'bilingual' };
  }
  return { text: list.map((g) => (g.t ? `${g.o}\n${g.t}` : g.o)).join('\n\n'), mode: 'blocks' };
}

/** 识别失败时抛的错，message 直接拿去给用户看。 */
export class NeteaseError extends Error {
  constructor(message, { status = 0 } = {}) {
    super(message);
    this.name = 'NeteaseError';
    this.status = status;
  }
}

function browserBase() {
  try {
    // document.baseURI 会跟着页面所在目录走，子路径部署时 NETEASE_API 的相对路径才正确
    if (typeof document !== 'undefined' && document.baseURI) return document.baseURI;
    if (typeof location !== 'undefined' && location.href) return location.href;
  } catch {
    /* 忽略，用下面的兜底 */
  }
  return 'http://localhost/';
}

/**
 * 请求本机的网易云解析接口，返回 { id, name, artists, album, cover, lrc, tlyric, url }。
 * cover 是 data URL，可以直接变成 Blob 交给封面处理，不需要跨域。
 */
export async function fetchNeteaseSong(input, { endpoint = NETEASE_API, timeout = 20000 } = {}) {
  const query = String(input ?? '').trim();
  if (!query) throw new NeteaseError('先粘贴网易云歌曲链接或歌曲 ID。');
  if (!endpoint) throw new NeteaseError('这个页面没有启用网易云识别，请在 src/config.js 里配置 NETEASE_API。');

  let url;
  try {
    url = new URL(endpoint, browserBase());
  } catch {
    throw new NeteaseError('识别接口地址配置有误，请检查 src/config.js。');
  }
  url.searchParams.set('url', query);

  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  let res;
  try {
    res = await fetch(url.href, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined,
    });
  } catch {
    throw new NeteaseError('连不上识别服务：请用 node server.mjs 启动（纯静态部署没有这个接口）。');
  } finally {
    if (timer) clearTimeout(timer);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || data.ok !== true) {
    const serverSaid = data && typeof data.error === 'string' ? data.error.trim() : '';
    if (serverSaid) throw new NeteaseError(serverSaid, { status: res.status });
    if (res.status === 404) {
      throw new NeteaseError('当前部署没有网易云识别接口，请用 node server.mjs 启动后再试。', { status: res.status });
    }
    throw new NeteaseError('识别失败，请稍后重试。', { status: res.status });
  }
  return data;
}