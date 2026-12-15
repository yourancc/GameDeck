---
name: gamedeck
description: 管理本机游戏库的工具与 CLI。当用户要求添加/登记一个游戏、批量收录目录、给游戏改分类或封面、从库里移除游戏、查看本机游戏清单与占用、启动某个游戏时使用。数据与 GameDeck 图形界面共用同一份 library.json，CLI 改完界面刷新即可看到。
---

# GameDeck

本机游戏库管理器。图形界面是网易云音乐风格的封面墙，CLI 用来让 agent（或脚本）增删改查同一份数据。

- 项目根：`C:\Users\Administrator\DoubaoWork\chats\2026-12-14\new-chat-2\GameDeck`
- 库文件：`<项目根>\data\library.json`（可用环境变量 `GAMEDECK_HOME` 覆盖目录）
- 封面目录：`<项目根>\data\covers\<id>.<ext>`
- CLI：`node "<项目根>\cli\gamedeck.cjs" <命令> [参数]`，或直接 `"<项目根>\cli\gamedeck.cmd" <命令>`

> 在 Windows PowerShell 里调用时，命令路径要加引号；带中文/空格的参数一律用双引号包住。

## 何时用哪个通道

| 场景 | 做法 |
| --- | --- |
| 用户说「把这个游戏加进来」，且能给出 exe 或目录 | `add` |
| 用户只给了桌面快捷方式 / `.lnk` | `add --lnk "路径.lnk"`（自动读目标 exe 与「起始位置」，名字默认取快捷方式名） |
| 用户给的是 Steam 链接：`steam://rungameid/2949580`、`.url` 快捷方式、商店页链接或纯 appid | `add --steam 2949580` 或 `steam 2949580`（名字/简介/类型/竖版封面都从 Steam 商店接口取；库里已有同一款会自动挂上 appid 而不是重复入库） |
| 用户说「扫一下 D 盘还有哪些没收录」 | `scan` 预览，确认后 `scan --import` |
| 用户说「把 D:\game、E 盘那个库都加进扫描范围」 | `roots --add "D:\game"`，再用 `scan --import` |
| 用户说「给这几个游戏打个标签 / 改分类」 | `tag` |
| 用户说「看看我库里有什么 / 一共多大」 | `list` / `stats` / `doctor` |
| 用户说「删掉某个游戏」 | 默认走卸载：`remove "名字" --uninstall`（见下方「删除的三种方式」） |
| 用户说「启动 XX」 | `launch` |
| 用户说「给这些游戏补简介 / 补封面」 | `meta "名字"` 或 `meta --all`（RAWG → Bangumi → VNDB，自动缓存） |

## 资料与封面从哪来

- 默认链路：**RAWG（rawg.io，需 `rawgKey` 或环境变量 `RAWG_API_KEY`）→ Bangumi（bgm.tv，免 key、中文最全）→ VNDB（免 key，仅视觉小说）**。
- 命中结果缓存到 `data/meta/<id>.json`（7 天），封面图落到 `data/covers/<id>.jpg`。
- 抓回来的字段：原名、简介、类型、标签、平台、开发商、发行商、发售日、RAWG 评分与评分人数、Metacritic、平均时长、商店、分级、收录人数、官网 / Metacritic / Reddit 链接。图形界面详情页的「资料卡」会全部铺出来。
- **类型会转成中文并合并进游戏 `tags`**（Action→动作、Indie→独立、RPG→角色扮演…），也就是侧边栏分类。CLI 的 `meta` 走同一条链路，跑完 `list --tag 动作` 就能看到新分类。
- 中文简介优先：RAWG 的英文简介不覆盖已有中文稿，只存在 `meta.descRaw` 里。
- 中文名搜不到时，往 `data/aliases.json` 加一条「中文名 → 英文/日文名」即可，不必改代码。
- 冷门游戏全网没有正经封面时，用 `python scripts/gen-placeholder.py <名单.json>` 画统一风格的占位封面，不要塞广告图/游戏截图。

## Steam 游戏

- 认这几种输入：`steam://rungameid/<appid>`、`steam://store/<appid>`、`https://store.steampowered.com/app/<appid>/...`、`<appid>` 纯数字、桌面上的 `.url`（`URL=steam://...`）。
- 数据源是 **Steam 官方商店接口** `store.steampowered.com/api/appdetails?appids=<id>&l=schinese&cc=cn`（SteamDB 的数据同样来自这里；`steamdb.info` 本机被 Cloudflare 挡，不要直接抓）。缓存 7 天，落在 `data/steam/<appid>.json`。
- 封面用官方竖版 `cdn.cloudflare.steamstatic.com/steam/apps/<appid>/library_600x900.jpg`，正好 2:3，和封面墙一致；失败依次退 `_2x` → shared CDN → `header.jpg` → `capsule_616x353.jpg`。
- 启动走 `steam://rungameid/<appid>`，卸载走 `steam://uninstall/<appid>`（在 Steam 里弹自带卸载窗）；`bin`（扔回收站）对 Steam 游戏会被拒绝，文件归 Steam 管。
- 安装目录从注册表 `HKCU\Software\Valve\Steam\SteamPath` + `libraryfolders.vdf` + `appmanifest_<appid>.acf` 的 `installdir` 推出来，用来「打开目录」和补占用。
- 库里已有同一款（按 appid / 安装目录 / 名字任一命中）时不会新增条目，只给原条目补 `steam` 字段；原来那种 `LIUYIN_JJ`、`METAGHOST` 目录码名会被 Steam 的中文名替换，旧名留在 `prevName`。

## 删除的三种方式

| 方式 | 命令 | 行为 |
| --- | --- | --- |
| 卸载程序（默认，最推荐） | `remove "名字" --uninstall` | 在游戏目录（含 2 层子目录）找卸载程序：`unins000.exe` / `uninstall*.exe` / `*卸载*.exe` 等，按名称与体积打分挑最像的一个并启动它。找不到则不删任何东西，只打印安装目录并打开资源管理器，让用户自己删（退出码 5）。 |
| 整个目录进回收站 | `remove "名字" --files` | 直接把游戏目录扔进回收站，可还原；目录过浅或与其他游戏目录重叠会拒绝执行。 |
| 只移出库 | `remove "名字"` | 磁盘完全不动。 |

图形界面里点「移除」也是同样的三选一，默认选中「运行卸载程序」；如果检测到卸载程序，选项上会直接显示它的文件名。

## 命令一览

```powershell
# 查询
node cli\gamedeck.cjs list [--json] [--tag 动作] [--q 关键词] [--sort name|size|recent|time] [--limit 10]
node cli\gamedeck.cjs stats [--json]
node cli\gamedeck.cjs doctor [--json]      # 失效路径 / 重复安装 / 残骸

# 新增与维护
node cli\gamedeck.cjs add --name "游戏名" --exe "D:\path\game.exe" `
    [--dir "D:\path"] [--tags "动作,Roguelike"] [--desc "一句话简介"] `
    [--cover "D:\cover.jpg"] [--favorite] [--json]
node cli\gamedeck.cjs add --lnk "%USERPROFILE%\Desktop\游戏.lnk" [--tags "动作"]   # 快捷方式直接入库
node cli\gamedeck.cjs add --steam 2949580 [--tags "动作"] [--json]                # Steam 游戏（也能给 steam:// 或商店链接）
node cli\gamedeck.cjs steam 2949580                                               # 同上，短命令
node cli\gamedeck.cjs update "游戏名" [--name ...] [--tags ...] [--desc ...] [--exe ...] [--cover ...]
node cli\gamedeck.cjs tag "游戏名" --add "武侠,国风" --remove "独立"

# 删除
node cli\gamedeck.cjs remove "游戏名" --uninstall  # 优先跑目录里的卸载程序；找不到就打开安装目录让你手动删
node cli\gamedeck.cjs remove "游戏名" --files      # 连同游戏目录移入回收站（可还原）
node cli\gamedeck.cjs remove "游戏名"              # 只移出库，磁盘文件保留

# 扫描目录配置（和界面「目录管理」共享同一份 data\config.json）
node cli\gamedeck.cjs roots                                  # 列出目录、启用状态、是否存在
node cli\gamedeck.cjs roots --add "F:\games"                 # 添加一个扫描目录
node cli\gamedeck.cjs roots --remove "D:\soft"               # 删除
node cli\gamedeck.cjs roots --disable "E:\game"              # 临时跳过
node cli\gamedeck.cjs roots --depth 4                        # 扫描深度 1~5

# 资料补全（RAWG → Bangumi → VNDB，结果缓存 7 天）
node cli\gamedeck.cjs meta "逸剑风云决"          # 单款
node cli\gamedeck.cjs meta --all [--force]        # 整库；--force 忽略缓存
node cli\gamedeck.cjs meta --all --covers-only    # 只补封面，不动简介

# 启动 / 其它
node cli\gamedeck.cjs launch "游戏名"
node cli\gamedeck.cjs scan [目录…] [--import]   # 不传目录就用 roots 里配置的目录
node cli\gamedeck.cjs path        # 打印库文件路径
```

目标既可用游戏全名，也可用 id，或名称里的一段唯一子串。

## 添加游戏的推荐流程

1. 先确定启动文件（exe）。用户给的是目录时，在目录里挑体积最大的非安装类 exe：
   `*.exe` 中排除 `unins/setup/install/crash/report/dxsetup/vcredist/卸载/修复`。
2. `add` 时不传 `--dir` 也可以，工具会自动从 exe 向上回溯，跳过 `bin / bin64 / Win64 / Binaries / x64` 这类子目录，落到游戏根目录。
3. 分类标签尽量复用库里已有的（先 `stats --json` 看现有标签分布），避免「修仙」「修仙题材」并存。
4. 加完用 `list --q "名字" --json` 复核 `exe`、`dir`、`exists` 三个字段；`exists=false` 说明路径错了。
5. 封面：`meta "名字"` 会顺带抓官方竖版封面；图形界面里「搜封面」可单款重试，也可以手选本地图片。
6. 批量收录时，先 `roots` 把用户的游戏根目录都配进去，再 `scan --import`；扫描会自动跳过已收录条目、以及已收录游戏目录内部的子目录。

## 安全边界

- `remove --uninstall` 会启动第三方卸载程序，装什么界面、删多少由那个程序决定，执行前必须复述「将运行哪个卸载程序」并得到同意。
- `remove --files` 会把整个目录移入回收站。执行前必须向用户复述「将删除哪个目录、多大」，得到明确同意再执行。
- 目录过浅（如 `D:\`）或与其他游戏目录互相包含时，CLI 会直接拒绝，不要绕过。
- 不要批量删除用户没点名的游戏；`scan --import` 只做新增，不会动已有条目。
- 修改库前先 `path` 拿到路径，必要时备份一份 `library.json`。

## 输出约定

所有命令加 `--json` 都会输出单个 JSON 对象（或数组），字段稳定，适合 agent 解析：`ok / id / name / exe / dir / tags / exists / sizeText / playSeconds / playCount`。