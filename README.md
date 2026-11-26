# Lyrics 4U · 歌词分享图片生成器

一个纯前端、零构建的歌词分享图片生成工具。填入封面、歌名、歌手和双语歌词，自动从封面提取动态配色，一键导出高清 PNG 分享图。

> **关于本项目**：fork 自 [spacedge/lyric-card-generator](https://github.com/spacedge/lyric-card-generator)。在原版基础上新增了「粘贴网易云链接自动填入」「仅保留选中的句子」两项功能，以及 `serve.sh` 本地启停脚本，并补了对应的单元测试与 CI 步骤。原项目的版权与 **AGPL-3.0** 许可保持不变，具体改动见提交历史。

- **上游在线体验**：https://lyrics.sw0721.me/ （原版站点，不含本 fork 的改动）
- **开源协议**：GNU AGPL-3.0（见 [LICENSE](./LICENSE)）
- **隐私说明**：封面图片、歌词文本与自定义字体全部在浏览器本地处理，不上传任何服务器；只有主动粘贴网易云链接时，才会由你本机（或站点自己）的 Node 服务向网易云请求这首歌的信息。

![桌面端界面预览](./docs/screenshots/desktop.png)

## 特性

- **封面动态取色**：上传、拖入或直接 `Ctrl+V` 粘贴封面后，把封面聚成它实际用到的几种颜色（黑、白、灰也算），给出主色、强调色和最多 6 个色板，也可以自选颜色。页面自身主题会同步跟随。
- **风格与明暗**：
  - 「忠实」用封面原本的颜色，「柔和」调淡，「鲜明」用这个色相最鲜艳的一档，「单色」只保留强调色。
  - 明暗默认「自动」，按封面亮暗出深色或浅色卡，也可以手动固定。
  - 正文和背景的对比度能做到 7:1 时就做到 7:1（中间明度的背景最高只有 5 到 6），任何情况下不低于 4.5:1；副文字和强调色不低于 4.5:1。
- **五套模板**：
  - **紧凑**：小封面顶栏 + 宽松双语歌词，适合较长歌词分享；
  - **经典**：顶部封面，封面底边和背景色相近时自然溶入；
  - **沉浸**：完整封面轻模糊做背景，上下用重度模糊补满，可调轻 / 中 / 重；
  - **景深**：封面铺满画面、按视觉重心取景，上清下柔，取景位置可以用滑块或在预览上左右拖动；
  - **留白**：大面积留白 + 右侧竖排歌名，短句舒展、长词自适应延展。
- **专为复制歌词优化**：自动去除 LRC 时间轴，支持 **交替双语 / 空行分段 / 纯单语** 三种排列与 CJK 避头尾换行；支持一键粘贴替换与清空。
- **粘贴网易云链接自动填入**：把网易云歌曲的分享链接（`music.163.com/song?id=…`、`y.music.163.com/m/song?id=…`、`163cn.tv` 短链，或整段「分享单曲」文案）粘进「内容」面板，自动填好歌名、歌手、封面、原文歌词和官方译文，并按现有取色流程生成配色；在页面任意位置粘贴分享文案也会触发。歌词里的时间轴和「作词/作曲」等制作信息会自动清掉，翻译缺失时不会串行。纯音乐或暂无歌词的歌曲只会填入歌名、歌手和封面。已知限制：官方译文偶尔把两三句合并成一条，逐行配对时可能出现半句错位，可以在歌词框里手动调整。
- **日文注音（振假名）**：歌词里写 `漢字《かんじ》` 就会在汉字上方排出半号假名；要给假名或一部分汉字注音时在前面加 `｜`（如 `｜明日《あした》`），也可以写 `{八月|はちがつ}`。注音和被注音的字不会被拆到两行，注音比字宽时可以探出到相邻假名上方。中文的书名号（如 `《晴天》`）不受影响；`｜《` 写出字面上的 `《`。歌词里有注音时，「文字」面板会出现「显示注音」开关。
- **可选重点句与附加项**：默认只保留封面、歌名、歌手与歌词；可直接在预览图或折叠列表里点选重点句，也可按需开启日期、角落小字、进度条或二维码。同一个列表里还能在句子左边打勾「只保留」——勾几句就只出几句，和重点句互不影响（都不勾就是全部显示）。
- **手机端优先体验**：窄屏下采用「固定顶部实时预览 + 底部抽屉与导航栏（内容 / 模板 / 配色 / 文字 / 附加）」，编辑文字时预览自动收折为迷你条，调外观时实时可见；支持 1080 宽 / 2160 宽 PNG 导出、长按保存与系统分享。
- **字体与离线支持**：内置黑体、明朝、圆体、手写四种预设，也支持导入本地 `.ttf / .otf / .woff / .woff2`；带 PWA Manifest 与 Service Worker 离线缓存。

![移动端与模板展示](./docs/screenshots/mobile-and-templates.png)

## 本地运行

项目无构建步骤，使用浏览器原生 ES 模块，任选一种方式启动静态服务即可（不要直接双击 `index.html` 以 `file://` 打开）：

```bash
# 方式一：Node 22+（推荐，自带正确的 MIME、缓存头，以及网易云链接解析接口）
node server.mjs

# 方式二：Python 3（只有静态文件，粘贴网易云链接会提示接口不可用）
python -m http.server 8080
```

启动后访问 `http://localhost:8080/`。

后台运行（关掉终端也继续跑）用仓库里的 `serve.sh`：

```bash
./serve.sh start     # 后台启动
./serve.sh status    # 看是否在运行、PID 和地址
./serve.sh stop      # 停止
./serve.sh restart   # 重启
PORT=8081 ./serve.sh start   # 换端口
```

日志在 `/tmp/lyrics4u-8080.log`（换端口后文件名跟着端口变）。

> 「粘贴网易云链接」需要 `node server.mjs`：浏览器直接请求网易云接口会被跨域拦住，封面也会弄脏 canvas，所以由这个本地服务代取歌曲信息、歌词和封面（`GET /api/netease/song`）。纯静态部署可以自己搭一层同款接口，再把 `src/config.js` 里的 `NETEASE_API` 指过去；不需要这个功能就把 `NETEASE_API` 设成空字符串。

## 目录结构

```text
index.html                页面结构
styles/app.css            界面样式（Material 3 动态变量 + 手机端适配）
src/app.js                界面状态、本地存储、响应式调度与导出
src/config.js             字体样式表地址与版本号
src/storage.js            localStorage 与 IndexedDB 封装
src/color.js              封面像素取色、OKLCH 色板与对比度保障
src/lyrics.js            LRC 去时间轴与双语歌词分组解析
src/netease.js            网易云链接识别、LRC 解析与双语对齐
src/text.js               CJK 避头尾与孤字修复折行算法（含注音的折行）
src/ruby.js               日文注音标记解析
src/render/               Canvas 2D 绘制工具、五套模板、线性光高斯模糊（blur.js）
vendor/qrcode.js          二维码生成库（MIT）
manifest.webmanifest      PWA 清单
sw.js                     Service Worker 离线缓存
server.mjs                零依赖静态文件服务 + 网易云解析接口 /api/netease/song
tests/logic.test.mjs      取色、配色、歌词、折行、注音单元测试
tests/netease.test.mjs    网易云链接/歌词解析单元测试
tests/keep.test.mjs       「仅保留几句」渲染测试
tests/blur.test.mjs       模糊单元测试
tests/visual/             本地视觉回归页（24 张真实封面在浏览器里临时加载，不入库）
```

## 自部署说明

将静态文件部署到任意 HTTPS 站点（支持放在子路径，全部使用相对路径）：

- 分享、复制图片、离线缓存和「添加到主屏幕」需要 **HTTPS**（`localhost` 除外）。
- `.webmanifest` 需返回 `application/manifest+json`，`index.html` 与 `sw.js` 建议设置 `Cache-Control: no-cache`。
- **字体镜像配置**：`src/config.js` 中的 `FONT_CSS_URL` 默认使用 `fonts.loli.net` 镜像以便国内访问；可按需换回 Google Fonts、自建字体样式表，或改为空字符串 `''` 仅使用系统字体。

使用 `node server.mjs` 启动后，可通过 Caddy / Nginx 反代到 `8080` 端口即可上线。

「粘贴网易云链接」依赖 `server.mjs` 里的 `GET /api/netease/song`：

- 该接口只访问网易云自己的域名（歌曲页、`163cn.tv` 短链、封面 CDN），不能当成任意 URL 代理使用。
- 接口返回歌曲名、歌手、专辑、歌词、官方译文和封面（data URL），响应不缓存。
- 只用静态托管的部署没有这个接口，页面会提示「当前部署没有网易云识别接口」；也可以把 `src/config.js` 的 `NETEASE_API` 指向自己实现的代理。
- `NETEASE_API` 默认是相对页面路径 `api/netease/song`，站点放在子路径下也能用；填绝对地址（如 `https://api.example.com/netease/song`）则直接请求那个地址，留空 `''` 会隐藏导入卡片。

## 运行测试

需要 Node.js 22+：

```bash
node tests/logic.test.mjs
node tests/netease.test.mjs
node tests/keep.test.mjs
node tests/blur.test.mjs
```

视觉回归需要浏览器：本地用 `SERVE_TESTS=1 node server.mjs` 启动（PowerShell 写 `$env:SERVE_TESTS=1; node server.mjs`），再打开 `http://localhost:8080/tests/visual/`，说明见 `tests/visual/README.md`。线上部署不要设这个变量，`tests/` 默认不对外提供。

## 开源协议与致谢

本项目基于 **GNU Affero General Public License v3.0 (AGPL-3.0)** 开源，详见 [LICENSE](./LICENSE)。

简而言之：你可以自由使用、修改和自部署本项目；**但如果你修改了本项目并将其作为网络服务向公众提供，必须保留原作者版权声明并同样以 AGPL-3.0 协议公开修改后的完整源代码。**

第三方开源组件许可见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
