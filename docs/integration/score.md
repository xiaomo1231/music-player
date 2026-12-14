# 乐谱（只读 + 模拟乐队回放）

## 做了什么

- 扫描 / 拖入时识别谱子：`.gp3 .gp4 .gp5 .gpx .gp .musicxml .mxl .capx`，以及内容是 MusicXML 的 `.xml`（`parse::classify` 返回 `score`）。
- `score.rs`：`scores` 表（`init` 建表，入库时也会兜底建表）。入库时按路径先猜标题和乐队（“乐队 - 歌名”或上一级文件夹名，“谱子”“Tabs”这类通用文件夹名不算）。
- 前端用 alphaTab 在后台解析还没读过的谱子（`src/lib/scoreparse.ts`），把标题、艺人、专辑、声部、速度、小节数通过 `score_save_meta` 写回。解析失败记为 `parsed=-1`。
- 声部识别、谱子类型、乐队名归一在 `src/lib/score.ts`（纯函数）。
- 页面 `views/Scores.svelte`（侧栏“乐谱”），阅读器 `overlays/ScoreReader.svelte`（`ui.scoreId`）。

## 已注册的命令

- `score::score_list`
- `score::score_save_meta`
- `score::score_opened`

## 依赖

- npm：`@coderline/alphatab`（MPL-2.0，未修改源码）、开发依赖 `@coderline/alphatab-vite`。
- Vite 插件在构建时把 Bravura 字体（OFL）和 Sonivox 音色（Apache-2.0，约 1 MB 的 sf3）复制到 `public/font`、`public/soundfont`，已加进 `.gitignore`。
- alphaTab 动态加载，单独成一个 chunk，不进主包。

## 自测

- `cargo test --lib`：`score::tests`、`parse::tests::music_xml_by_content`、`classify_kinds`。
- `pnpm check`、`pnpm build`。
- 浏览器里模拟 Tauri 接口，用 alphaTab 生成的三轨（吉他 / 贝斯 / 鼓）GP7 文件测过：自动识别出乐队、三个声部和“乐队总谱”，阅读器能渲染、播放、静音 / 独奏、变速、节拍器、预备拍、切换谱面；损坏的文件显示“读取失败”。

## 第二、三阶段

- MIDI（`.mid .midi`）：`src/lib/midi.ts` 自己解析 SMF（声部按通道、速度、拍号、时长），转成 alphaTab 的 `MidiFile`（加上节拍器事件）交给它的合成器播放；界面是钢琴卷帘（`components/score/MidiView.svelte`）。
- PDF / 图片谱：路径里某级文件夹名带“谱”或叫 score / sheet / tab，或文件名带“谱”时，PDF 和图片入库为乐谱（漫画路径除外）。多页图片按“歌名1 / 歌名 (2) / 歌名_p3”合成一份。PDF 用 WebView2 自带阅读器，图片支持自动滚动（`PageView.svelte`）。
- 独立节拍器：`lib/metronome.svelte.ts`（Web Audio 提前排程），面板 `MetronomePanel.svelte`，乐谱页和 PDF / 图片阅读器里都能开。
- 对照原曲：音乐库里同名（同乐队）的歌，阅读器顶栏“播放原曲”。
- 音色：乐谱设置里可下载 GeneralUser GS（GitHub，约 30 MB，存到数据目录 `soundfonts/`），或自选 .sf2 / .sf3；读取失败自动回退自带音色。
- MuseScore：`.mscz .mscx .ptb .ove .scw .bww .gtp` 入库，解析和打开时调用本机 MuseScore（`-o x.musicxml`）转成 MusicXML，缓存在数据目录 `score-cache/`。没装时 `parsed=-2`，乐谱页提示去设置；设置后自动重新解析。
- 简谱：谱面选项里的“简谱”，用 alphaTab 的数字谱显示（打击乐谱表不变）。

新增命令：`score::score_musescore_find`、`score_musescore_set`、`score_musescore_convert`、`score_soundfont_local`、`score_soundfont_download`。

## 已知问题

- GP / MusicXML 的时长暂不统计（`duration` 为 0）；MIDI 有时长。
- PDF 谱不能自动滚动（WebView2 阅读器不受控制）。
- MuseScore 第一次转换要启动 MuseScore，每份谱子几秒。
