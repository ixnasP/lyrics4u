// 「仅保留几句」的渲染测试：用一块只记录 fillText 的桩画布，在 Node 里跑完整的 renderCard。
// 运行：node tests/keep.test.mjs（在项目根目录）

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { renderCard, keptSet, TEMPLATE_ORDER } from '../src/render/index.js';

/** 足够让模板跑完的 2D 上下文桩：测量按字符数给宽度，绘制只记录文字。 */
function stubCanvas() {
  const drawn = [];
  const grad = { addColorStop() {} };
  const ctx = new Proxy({
    measureText: (t) => ({ width: String(t).length * 20, actualBoundingBoxAscent: 16, actualBoundingBoxDescent: 4 }),
    fillText: (t) => { drawn.push(String(t)); },
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createPattern: () => ({}),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4), width: w, height: h }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4), width: w, height: h }),
    getTransform: () => ({ a: 1, d: 1 }),
  }, {
    get(target, key) {
      if (key in target) return target[key];
      return () => {};            // save / restore / fillRect / drawImage / clip …… 一律忽略
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  const canvas = { width: 1, height: 1, getContext: () => ctx };
  return { canvas, drawn };
}

// 照片模板（沉浸 / 景深）会走 blur.js，Node 里没有 document，它退回 OffscreenCanvas
globalThis.OffscreenCanvas = class {
  constructor(w, h) { this.width = w; this.height = h; this._ctx = stubCanvas().canvas.getContext(); }
  getContext() { return this._ctx; }
};

// 有些模板自己建离屏图层，用的是 document.createElement('canvas')
globalThis.document = { createElement: () => stubCanvas().canvas };

globalThis.ImageData = class {
  constructor(data, w, h) { this.data = data; this.width = w; this.height = h; }
};

// 一块小的假封面（canvas-like）。renderCard 用 assets.cover.source，尺寸来自 prepareCover 的形状。
const cover = { width: 64, height: 64, naturalWidth: 64, naturalHeight: 64, getContext: () => stubCanvas().canvas.getContext() };
const assets = { cover: { source: cover, width: 64, height: 64 }, analysis: null };

const LYRICS = ['第一句甲', '第二句乙', '第三句丙', '第四句丁', '第五句戊'].join('\n');
const base = { lyrics: LYRICS, parseMode: 'single', title: '歌名', artist: '歌手', ratio: 'auto', showRuby: true };

function render(state, template = 'compact') {
  const { canvas, drawn } = stubCanvas();
  const res = renderCard(canvas, { ...base, template, ...state }, assets, { scale: 1 });
  const text = drawn.join('');
  const shown = ['第一句甲', '第二句乙', '第三句丙', '第四句丁', '第五句戊'].filter((l) => text.includes(l));
  return { res, shown };
}

describe('keptSet', () => {
  it('keeps only valid in-range integer indices', () => {
    assert.deepEqual([...keptSet([0, 2, 2, 9, -1, 1.5, '3'], 5)].sort(), [0, 2]);
    assert.equal(keptSet(undefined, 5).size, 0);
    assert.equal(keptSet('0,1', 5).size, 0);
  });
});

describe('render: keep (仅保留几句)', () => {
  it('draws every line when nothing is kept', () => {
    assert.equal(render({}).shown.length, 5);
    assert.equal(render({ keep: [] }).shown.length, 5);
  });

  for (const template of TEMPLATE_ORDER) {
    it(`draws only the kept lines (${template})`, () => {
      const ratio = template === 'immersive' || template === 'depth' ? '9:16' : 'auto';
      const { shown } = render({ keep: [1, 3], ratio }, template);
      assert.deepEqual(shown, ['第二句乙', '第四句丁']);
    });
  }

  it('keeps original indices, so hits still point at the right line', () => {
    const { res } = render({ keep: [1, 3] });
    assert.deepEqual(res.hits.map((h) => h.index).sort(), [1, 3]);
  });

  it('focus still works together with keep', () => {
    const { res, shown } = render({ keep: [0, 2, 4], focus: [2] });
    assert.deepEqual(shown, ['第一句甲', '第三句丙', '第五句戊']);
    assert.deepEqual(res.hits.map((h) => h.index), [0, 2, 4]);
  });

  it('ignores out-of-range kept indices (falls back to all lines when none are valid)', () => {
    assert.equal(render({ keep: [42] }).shown.length, 5);
    assert.deepEqual(render({ keep: [42, 0] }).shown, ['第一句甲']);
  });

  it('a kept bilingual group keeps its translation', () => {
    const { canvas, drawn } = stubCanvas();
    renderCard(canvas, { ...base, template: 'compact', parseMode: 'bilingual', lyrics: 'one\n一\ntwo\n二\nthree\n三', keep: [1], showTrans: true }, assets, { scale: 1 });
    const text = drawn.join('');
    assert.ok(text.includes('two') && text.includes('二'), text);
    assert.ok(!text.includes('one') && !text.includes('three'), text);
  });
});
