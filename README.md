# GameDeck · 本机游戏库

**简体中文** · [English](README.en.md)

网易云音乐风格的桌面游戏管理器：封面墙、一键启动、分类筛选、一键删除、CLI/SKILL 添加。界面支持简体中文 / English（设置 → 语言，立即生效）。

![GameDeck 操作演示：一次拖入 3 个快捷方式入库 → 封面墙 → 分类筛选 → 游戏详情 → 列表视图 → 中英切换](docs/demo.gif)

<sub>动图是本机真实录制的操作流（开头即批量拖拽入库：3 个快捷方式一次进库，61 → 64 款），不是示意图。重新录制：`GAMEDECK_SHOT=1 GAMEDECK_SHOT_MODE=demo` 加可选 `GAMEDECK_DEMO_DROP="路径1;路径2"`（指定要"拖"进窗口的文件），跑 `electron.exe .` 得到帧序列，再 `node scripts/make-demo-gif.cjs --w 700 --fps 6` 合成。</sub>

## 仓库

代码托管：<https://github.com/yourancc/GameDeck>（私有仓库，默认分支 `master`）

```powershell
git clone https://github.com/yourancc/GameDeck.git
cd GameDeck
npm install          # 第一次需要；Electron 二进制走 npmmirror 镜像更快
npm start
```

仓库里**只有代码**：`data/`（游戏库、封面缓存、RAWG key）、`node_modules/`、`dist/` 都在 `.gitignore` 里，不会上传。换机器后从零开始扫目录即可重建游戏库。

## 快速开始

```powershell
npm start            # 开发运行
npm run pack:win     # 打包单文件 exe（产物在 dist/）
```

关窗是缩到托盘，托盘右键可退出。首次运行游戏库为空，到「目录管理」加扫描目录、点扫描即可批量导入。

## 功能

| 功能 | 位置 | 说明 |
| --- | --- | --- |
| 封面墙 | 左侧「封面墙」 | 网格/列表双视图；悬停出现红色启动键，双击卡片也能启动 |
| 一键启动 | 卡片 ▶ / 底部红色圆键 / 双击 | 优先走 `.lnk`（保留工作目录），否则直接起 exe |
| 游玩时长 | 底部条右侧 | 后台每 5 秒对全库轮询一次进程，退出后写入累计时长、启动次数、最近游玩；运行中底部条实时显示「本次」 |
| 多语言 | 左侧「目录管理」顶部 | 简体中文 / English 一键切换，界面文字与时间格式即时更新（游戏名、分类名不动）；语言记在 `config.json` 的 `ui.lang` |
| 游戏分类 | 左侧「我的分类」 | 标签即分类；详情页点标签可交叉筛选，编辑里可改 |
| 一键删除 | 详情页/底部条「移除」 | 三选一：① 运行目录里的卸载程序（默认，找不到就打开安装目录让你手动删）② 整个目录进回收站 ③ 只移出库 |
| 目录管理 | 左侧「目录管理」 | 可加多个扫描根目录、勾选启用、调扫描深度（1–5 层），点一下「扫描这些目录」批量发现新游戏 |
| 磁盘体检 | 左侧「磁盘体检」 | 启动文件失效、疑似重复安装、残骸目录、未配封面 |
| 添加游戏 | 顶部「＋ 添加游戏」、扫描、CLI | 三种入口共用同一份数据 |
| 拖拽入库 | 把文件拖进窗口任意位置 | 支持 **exe / 桌面快捷方式(.lnk) / 游戏目录 / Steam 链接(steam://、.url、商店页)**；右键选中一把图标一起拖也行，遮罩上会显示「松手加入 N 个」；判重只看 exe / 快捷方式 / appid（不看安装目录，避免桌面上一堆快捷方式互相误判），入完后台补封面和简介 |
| Steam 游戏 | 拖 steam:// 链接，或「＋ 添加游戏」里填 appid | 名字/简介/类型/竖版封面取自 Steam 商店接口；启动走 `steam://rungameid`，卸载走 Steam 自带卸载；库里已有同一款会直接挂上 appid，不重复建条目 |
| 封面 | 详情页「换封面 / 搜封面」 | 「搜封面」按 RAWG → Bangumi → VNDB → 百度 取竖版图；也可手选本地图片 |
| 资料卡 | 详情页中部 | 展示 RAWG 抓回来的全部字段（原名/类型/开发商/发行商/平台/发售/评分/Metacritic/时长/商店/分级/标签/官网链接），可一键把类型并入分类 |
| 托盘 / 热键 | — | `Alt+Space` 呼出并聚焦搜索（被系统占用时退回 `Ctrl+Alt+G`） |

快捷键：`Ctrl+F` 搜索、`Esc` 关弹窗/清空搜索、`F5` 刷新库、`Alt+←` 后退。

## 游玩时长怎么算

`scripts/playtime.cjs` 是独立模块（可脱离 Electron 单测）：`node scripts/test-playtime-real.cjs`。

1. **候选进程名**：把游戏安装目录里所有「像样的 exe」都算作特征（最多 16 个、向下 2 层），启动器（`Launcher.exe` / `开始游戏.exe`）和 Unity 改名 exe 都能命中；卸载器、`setup/update/crash/vcredist` 之类排除。
2. **通用运行时不参与判定**：`msedgewebview2` / `chrome` / `python` / `dotnet` 这类到处都在跑的运行时会被忽略，否则 WebView2 壳游戏会一直显示「正在玩」。
3. **同名 exe 消歧**：多个游戏共用 `Project.exe` 这种名字时，再查一次进程的真实路径，按安装目录前缀归属，不会一次开游戏给两款各记时长。
4. **轮询与结算**：每 5 秒 `tasklist` 一次覆盖全库（一次调用，约 150 ms / 250+ 进程）；连续 2 次没看到进程视为退出并落盘；退出程序时 `flush()` 强制结算，不丢会话。
5. **手动/外部启动也认**：从桌面、Steam 客户端点开始也算，因为只比对进程而不是只认「由 GameDeck 启动」。

## 数据

```
data/
├─ library.json        # 游戏库（GUI 与 CLI 共用）
├─ config.json         # 扫描目录配置 + RAWG key
├─ covers/             # 封面缓存 <id>.jpg
├─ thumbs/             # 封面缩略图 <id>.jpg（360px 宽，首屏只加载它，缺了会自动补）
├─ meta/               # 抓回来的资料缓存 <id>.json（7 天）
├─ aliases.json        # 中文名 → 英文/日文别名
└─ icon.png            # 运行时生成的托盘图标
```

`config.json`：

```json
{
  "version": 1,
  "depth": 3,
  "ui": { "lang": "zh-CN" },
  "scanRoots": [
    { "path": "D:\\game", "enabled": true },
    { "path": "E:\\game", "enabled": false }
  ]
}
```

`library.json` 单条记录的主要字段：

```json
{
  "id": "g_60cd5c0bb6",
  "name": "双影奇境",
  "tags": ["双人合作", "动作冒险", "3A"],
  "group": "D 盘",
  "dir": "D:\\steam\\steamapps\\common\\Split Fiction",
  "exe": "D:\\steam\\...\\SplitFiction.exe",
  "lnk": "D:\\游戏快捷方式\\双影奇境.lnk",
  "sizeBytes": 94122729472,
  "desc": "Hazelight 双人合作动作冒险",
  "playCount": 0, "playSeconds": 0, "lastPlayedAt": null,
  "favorite": false, "source": "md"
}
```

## CLI

```powershell
node cli\gamedeck.cjs list --sort size --limit 10
node cli\gamedeck.cjs add --name "空洞骑士" --exe "D:\game\Hollow\Hollow.exe" --tags "动作,独立"
node cli\gamedeck.cjs add --lnk "%USERPROFILE%\Desktop\空洞骑士.lnk"   # 直接吃桌面快捷方式，名字自动取
node cli\gamedeck.cjs stats --json
node cli\gamedeck.cjs roots --add "F:\games" --depth 3
node cli\gamedeck.cjs scan --import          # 扫 config.json 里配的目录
node cli\gamedeck.cjs remove "空洞骑士" --uninstall
```

删除的三种方式（与界面一致）：

| 命令 | 行为 |
| --- | --- |
| `remove "名字" --uninstall` | 在游戏目录（含 2 层子目录）找 `unins000.exe` / `uninstall*.exe` / `*卸载*.exe`，按名称+体积打分挑一个并启动；找不到只打印/打开安装目录（退出码 5） |
| `remove "名字" --files` | 整个目录移入回收站，可还原 |
| `remove "名字"` | 只移出库 |

完整命令与 agent 调用约定见 `SKILL.md`。

## 结构

```
main.js               Electron 主进程：窗口/库/启动/计时/删除/抓封面/扫描/托盘
preload.js            contextBridge 白名单 API
src/index.html        Vue 模板（无构建步骤，Vue 全局构建直接跑）
src/styles.css        云音乐风格样式
src/app.js            渲染进程逻辑
src/i18n.js           多语言：zh-CN / en-US 词典 + 运行时整句替换
cli/gamedeck.cjs      CLI
scripts/store.cjs     数据层（GUI 与 CLI 共用）
scripts/playtime.cjs  游玩时长跟踪（纯 Node，可单测）
scripts/lnk.cjs       读 Windows 快捷方式（CLI 用）
scripts/steam.cjs     Steam 支持：链接解析 / 商店接口 / 官方封面 / 安装目录定位
scripts/import-md.js  从 游戏清单.md 导入
scripts/png.cjs       运行时生成 PNG 图标
SKILL.md              agent 调用说明
```

## 游戏资料与封面（结果会缓存）

界面「目录管理」页有一块 **资料源**：填 RAWG key（已填好）后点「一键补全资料」，全库会按下面的顺序跑一遍。

| 顺序 | 源 | 说明 |
| --- | --- | --- |
| 1 | **RAWG**（rawg.io） | 用户指定的默认源。`api.rawg.io` 必须带 key，key 免费申请（rawg.io/apidocs），填在界面里或环境变量 `RAWG_API_KEY`。命中后写简介、评分、收录人数、发售日、**类型 / 标签 / 平台 / 开发商 / 发行商 / 商店 / 分级 / Metacritic / 平均时长 / 官网 / Reddit** |
| 2 | **Bangumi**（bgm.tv） | 免 key、中文条目最全，国产与日系游戏命中率高。中文官方简介会**覆盖**旧简介，封面（`lain.bgm.tv` 竖版图）直接下载存档 |
| 3 | **VNDB**（api.vndb.org） | 免 key，只补视觉小说。只有英文简介，所以**只在没有简介时**才写入，不覆盖中文 |

### 抓取与覆盖规则

- **源优先 × 候选名**：一个游戏先拿 RAWG 把所有候选名（本名 + `data/aliases.json` 里的别名）试完，再交给 Bangumi，最后 VNDB。否则中文名在 RAWG 搜不到时会直接掉到 Bangumi，别名永远轮不到 RAWG。
- **中文简介优先**：RAWG 的简介基本是英文，抓到后只在「本地还没有中文简介」时才当正文；英文稿存进 `meta.descRaw`，详情页可展开对照。Bangumi 的中文稿始终覆盖。
- **类型 → 分类**：RAWG 的 `genres` 会转成中文（Action→动作、Indie→独立、RPG→角色扮演…）并合并进游戏的 `tags`，侧边栏分类计数随之变化；详情页资料卡还有「把类型导入标签」手动补一次（已导入则是幂等空操作）。
- **RAWG 的图不顶掉已有封面**：`background_image` 经常是游戏内截图，只有在本来没有封面时才用。

### 详情页「资料卡」

游戏详情页中间那块资料卡展示抓回来的全部可导入字段：原名、类型、开发商、发行商、平台、发售、RAWG 评分与评分人数、Metacritic、平均时长、商店、分级、收录人数、标签、官网/Metacritic/Reddit 链接。右上角两个按钮：`把类型导入标签`、`重新抓取`。

### 封面

- 优先级：RAWG / Bangumi / VNDB 官方竖版图 → 百度图片（按竖版比例、尺寸、来源站点打分）→ 本地游戏目录里自带的 `cover.*` / `封面.*`（`node scripts/covers-from-dir.cjs`） → 自绘占位。
- 冷门/测试版（如「模拟老爹」「还不错的修仙搜打撤」这类只有测试包的）全网没有正经封面。这类不硬塞广告图/截图，改用 `scripts/gen-placeholder.py` 画一张深色渐变 + 竖排标题的占位封面，视觉上成体系；拿到真封面后点「换封面」覆盖即可。
- 卡片封面按 2:3 竖版裁切，喜欢更大/更小可改 `src/styles.css` 里 `.grid` 的 `minmax(216px, 1fr)`。

```powershell
node scripts/enrich-meta.cjs --all [--force] [--covers-only]   # 批量抓资料
node scripts/cover-search.cjs                                  # 单款搜封面（GUI 的「搜封面」同源）
node scripts/repair-desc.cjs                                   # 用 游戏清单.md 的中文简介回填
node scripts/covers-from-dir.cjs [--apply]                     # 从游戏目录里捞自带封面
python scripts/gen-placeholder.py data/ph-list.json            # 给名单里的游戏画占位封面
```

Steam 相关：本机实测 `store.steampowered.com/api/appdetails` 与 `cdn.cloudflare.steamstatic.com` 都通，`steamdb.info` 被 Cloudflare 403。所以 Steam 游戏（`steam://rungameid/<appid>`、`.url`、商店页链接、纯 appid）直接走官方商店接口 + 官方竖版封面 `library_600x900.jpg`（正好 2:3）；非 Steam 游戏仍走 RAWG / Bangumi / VNDB / 百度。

## 打包成单个 exe（绿色版）

```powershell
npm i                       # 装 electron + electron-builder
npm run pack:win            # 产物：dist\GameDeck-1.0.0-portable.exe
```

- 单文件、免安装，双击即用；程序本体（约 105 MB）里**不含**任何游戏数据和封面。
- 数据目录默认是 **exe 同级的 `data`**（库 `library.json`、封面 `covers\`、缓存 `meta\` `steam\`）。所以把 exe 丢进本项目的 `GameDeck` 目录，就沿用现有的 61 款库；拿到别的机器上，拷 `exe + data` 两个东西即可整体迁移。
- 数据目录可在「目录管理 → 数据目录」里换到任意盘：会把现有库和封面整体搬过去，然后自动重启；也可以点「恢复默认」回到 exe 同级 `data`。自定义路径记在 exe 旁边的 `data-path.txt`。
- 也可以用环境变量强制指定：`set GAMEDECK_HOME=D:\GameDeckData` 后再启动。
- 首次构建若卡在下载，设镜像：`$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'; $env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'`。

### 启动速度：优先用解压目录版

| 形态 | 启动到窗口 | 原因 |
| --- | --- | --- |
| 便携单 exe | **6.9 s** | NSIS 每次启动把 105 MB 解压成 358 MB 到 `%TEMP%\GameDeck`，退出才清 |
| 解压目录版（`dist\win-unpacked`，或 `dist\GameDeck-1.0.0-win-x64.zip` 解压后） | **0.45 s** | 就地运行，无解压 |

日常用建议解压 zip，把 `GameDeck.exe` 放到数据目录旁边（或首次启动后在「目录管理 → 数据目录」指过去），要发给别人再给单 exe。

### 首屏封面

`data\thumbs\` 里存 360 px 宽的 JPEG 缩略图（61 张共 2 MB，原图 43.5 MB），封面墙只加载缩略图并开启 `loading="lazy"`；缺缩略图时启动 1.5 s 后自动分批补齐，不阻塞窗口。需要重建：

```powershell
.\node_modules\electron\dist\electron.exe scripts\gen-thumbs.cjs          # 只补缺失/过期的
.\node_modules\electron\dist\electron.exe scripts\gen-thumbs.cjs --force  # 全量重建
```

## 已知取舍

- 未配封面的游戏用「自绘深色占位图」（渐变 + 竖排标题 + 分类角标），保证 56 款一起铺开时不空。
- 封面按 RAWG → Bangumi → VNDB → 百度图片 的顺序取；冷门/测试版作品（如「模拟老爹」「还不错的修仙搜打撤」这类只有测试包的）全网都没有正经封面，此时用自绘占位，比放广告图/游戏截图干净。
- 卡片封面按 2:3 竖版裁切（库里 23 张原图正好是这个比例），少数横版截图会被裁掉两侧；详情页可手动换图。
- 时长统计的判定规则见上一节「游玩时长怎么算」：靠安装目录里的 exe 名单匹配进程名，**不是**只认 `game.exe`；但完全靠代理/云端串流、本机没有对应 exe 的特殊启动方式仍只能记启动次数。
- 「运行卸载程序」依赖游戏自带卸载器：本机 56 款里 9 款能找到（英雄联盟、燕云十六声、黑色沙漠、RPG Maker 系等）；找不到的（Steam 直装、Battle.net 系、纯绿色版）会打开安装目录，改由你手动删除，或改用「移入回收站」。
- 卸载完成后靠每 5 秒轮询目录判断是否已删干净（目录消失或连续 3 次扫不到 exe），最多盯 20 分钟；期间手动按 `F5` 也能刷新。
- 扫描只按目录名+exe 推断，同名不同版本会各自入库；已收录目录内部的子目录会被跳过，避免同一游戏重复出现。