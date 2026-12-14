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

## 已知问题 / 后续

- 时长暂不统计（`duration` 恒为 0）。
- MIDI、PDF / 图片谱、独立节拍器、关联原曲播放放在第二阶段。
