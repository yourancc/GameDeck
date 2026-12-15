/**
 * 界面国际化（无构建步骤，浏览器直接跑）
 *
 * 用法：
 *   1) 静态文案：模板里照常写中文，运行时按词典整句替换（见 apply()），
 *      所以 index.html 不需要满屏 {{ t('key') }}；
 *   2) 动态文案：模板 / JS 里用 t('key', { n: 3 }) 包一层；
 *   3) 切换语言：GDI18N.setLang('en-US')，立即生效并记到 localStorage（主进程再写进 config）。
 *
 * 加一门语言 = 往 DICT 里加一份 { '中文原文': '译文' }，再把 code 加进 LOCALES。
 */
(function () {
  const LOCALES = [
    { code: 'zh-CN', label: '简体中文', short: '简' },
    { code: 'en-US', label: 'English', short: 'EN' },
  ];

  const EN = {
    /* 侧栏 / 导航 */
    '封面墙': 'Wall',
    '我的游戏库': 'Library',
    '全部列表': 'All',
    '我的分类': 'Categories',
    '最近在玩': 'Recently played',
    '目录管理': 'Folders',
    '磁盘体检': 'Health check',
    '工具': 'Tools',
    '扫描新游戏': 'Scan for games',
    '游戏': 'Games',
    '分类': 'Categories',
    '设置': 'Settings',

    /* 排序 / 列表 */
    '按名称': 'Name',
    '按占用大小': 'Size',
    '按累计时长': 'Playtime',
    '按最近游玩': 'Last played',
    '按添加时间': 'Added',
    '列表': 'List',
    '名称': 'Name',
    '启动': 'Launch',
    '累计': 'Total',
    '最近': 'Last',
    '最近游玩': 'Last played',
    '占用': 'Size',
    '标签': 'Tags',
    '查看': 'Open',
    '运行中': 'Running',
    '已选中': 'Selected',

    /* 顶部 / 搜索 */
    '搜索游戏、分类或路径': 'Search games, categories or paths',
    '前进': 'Forward',
    '后退': 'Back',
    '最小化': 'Minimize',
    '关闭到托盘': 'Close to tray',
    '＋ 添加游戏': '＋ Add game',
    '扫描': 'Scan',
    '未选中游戏': 'Nothing selected',
    '点一张封面开始': 'Pick a cover to start',

    /* 详情页 */
    '详情': 'Details',
    '未分类': 'Uncategorized',
    '暂无简介，可在「编辑信息」里补一句。': 'No description yet — add one in “Edit”.',
    '简介原文（抓取源语言）': 'Original description (source language)',
    '收起 ↑': 'Collapse ↑',
    '展开 ↓': 'Expand ↓',
    '资料源': 'Data source',
    '启动文件': 'Launch file',
    '（未设置）': '(not set)',
    '累计游玩': 'Playtime',
    '启动次数': 'Launches',
    '按累计时长排序': 'Sort by playtime',
    '编辑信息': 'Edit',
    '收藏': 'Favorite',
    '加入收藏': 'Add to favorites',
    '取消收藏': 'Remove from favorites',
    '同类游戏': 'Similar games',
    '还没资料': 'No data yet',
    '点上面「补全资料」，会按 RAWG → Bangumi → VNDB 的顺序抓简介、分类、封面。':
      'Hit “Fill data” above — it pulls description, genres and cover from RAWG → Bangumi → VNDB.',
    '补全资料': 'Fill data',
    '换封面': 'Change cover',
    '搜封面': 'Search cover',
    '自动搜一张': 'Auto search',
    '选择本地图片': 'Pick local image',
    '可以从资料源 / 百度图片批量抓，抓不到保留渐变占位':
      'Fetched from data sources / Baidu images; a gradient placeholder is kept if nothing is found',
    '目录': 'Folder',
    '定位': 'Show in folder',
    '打开目录': 'Open folder',
    '链接': 'Links',

    /* 资料卡字段 */
    '资料卡': 'Info',
    '原名': 'Original title',
    '开发商': 'Developer',
    '发行商': 'Publisher',
    '平台': 'Platform',
    '发售': 'Released',
    '类型': 'Genres',
    '分级': 'Rating',
    '价格': 'Price',
    '商店': 'Store',
    '商店页': 'Store page',
    '官网': 'Website',
    '平均时长': 'Avg. playtime',
    '收录人数': 'Owners',
    '把类型导入标签': 'Import genres as tags',
    'RAWG 评分': 'RAWG score',
    'Metacritic 折算': 'Metacritic mapped',
    'Metacritic 页面': 'Metacritic page',
    'Steam 评测': 'Steam reviews',
    'Steam 商店': 'Steam store',
    'RAWG 页面': 'RAWG page',
    'Bilibili 攻略': 'Bilibili guides',
    '百度搜索': 'Baidu search',

    /* 添加 / 编辑弹窗 */
    '添加游戏': 'Add game',
    '编辑游戏信息': 'Edit game',
    '游戏名称': 'Game name',
    '例如：逸剑风云决': 'e.g. Wandering Sword',
    '支持 exe、桌面快捷方式（.lnk）和整个游戏目录': 'Accepts exe, .lnk shortcuts and whole game folders',
    '也可以把 exe / 桌面快捷方式 / 游戏目录 / steam:// 链接直接拖进窗口，一步入库。':
      'You can also drag exe / shortcuts / game folders / steam:// links straight into the window.',
    'Steam 链接 / AppID（选填）': 'Steam link / AppID (optional)',
    'steam://rungameid/2949580 或 2949580': 'steam://rungameid/2949580 or 2949580',
    '分类（逗号或斜杠分隔）': 'Categories (comma or slash separated)',
    '动作, Roguelike, 国产': 'Action, Roguelike, Indie',
    '简介': 'Description',
    '一句话说明这游戏是干嘛的': 'One line about what the game is',
    '封面': 'Cover',
    '浏览…': 'Browse…',
    '保存': 'Save',
    '取消': 'Cancel',
    '手动添加': 'Add manually',
    '目录（留空自动从启动文件推断）': 'Folder (leave empty to infer from launch file)',

    /* 删除弹窗 */
    '① 运行卸载程序': '① Run the uninstaller',
    '② 整个目录移入回收站': '② Move the whole folder to Recycle Bin',
    '③ 只从库里移除': '③ Remove from library only',
    '在目录里找到卸载程序，确认后启动它；卸载完成会自动从库里移除。':
      'Finds the uninstaller in the folder and runs it; the entry is removed when it finishes.',
    '这个目录里没有卸载程序 —— 确认后会打开安装目录，你自己删完再回来刷新库。':
      'No uninstaller found — we will open the install folder so you can delete it manually.',
    '不跑卸载程序，直接把游戏目录扔进回收站，清空回收站后不可恢复。':
      'Skips the uninstaller and sends the game folder to the Recycle Bin. Unrecoverable once emptied.',
    '磁盘文件完全不动，之后还能重新加回来。': 'Nothing on disk is touched; you can add it back later.',
    '正在检查目录里的卸载程序…': 'Checking for an uninstaller…',
    '移除': 'Remove',
    '清空': 'Clear',

    /* 目录管理页 */
    '游戏装在哪些目录，扫描就只看这里': 'Only these folders are scanned for games',
    '＋ 添加目录': '＋ Add folder',
    '扫描这些目录': 'Scan these folders',
    '扫描已配置目录': 'Scan configured folders',
    '扫描中…': 'Scanning…',
    '数据目录': 'Data folder',
    '库文件、封面、资料缓存都存这里；默认在程序同级 data 目录，可以换成别的盘':
      'Library, covers and caches live here; defaults to a data folder next to the app',
    '打开': 'Open',
    '更改…': 'Change…',
    '恢复默认': 'Reset',
    '默认': 'Default',
    '自定义': 'Custom',
    '点「更改…」会把现有库、封面、缓存一起搬到新目录，并自动重启生效。程序本体不携带数据，换电脑时拷 exe + data 目录即可。':
      '“Change…” moves library, covers and caches to the new folder and restarts. The exe carries no data — copy exe + data folder to move machines.',
    '扫描目录': 'Scan folders',
    '取消勾选就跳过；目录不存在会标灰。改动自动保存':
      'Uncheck to skip; missing folders are greyed out. Changes save automatically.',
    '目录不存在': 'Folder missing',
    '还没有配置目录。点右上「＋ 添加目录」，选中你的游戏根目录（比如 D:\\game）。':
      'No folders yet. Click “＋ Add folder” and pick your games root (e.g. D:\\game).',
    '扫描深度': 'Scan depth',
    '从每个目录往下钻几层去找 exe，太深会变慢': 'How deep to look for exe files; deeper is slower',
    '1 层 · 只看直接子目录': '1 level · direct subfolders only',
    '2 层': '2 levels',
    '3 层 · 推荐': '3 levels · recommended',
    '4 层 · 较慢': '4 levels · slower',
    '5 层 · 很慢': '5 levels · very slow',
    '资料源': 'Data sources',
    '默认先查 RAWG（rawg.io，需 key）；没 key 或没命中则用 Bangumi 中文条目、再退 VNDB。结果缓存到 data\\meta，7 天内不重复请求':
      'Queries RAWG (rawg.io, needs a key) first, then Bangumi, then VNDB. Cached in data\\meta for 7 days.',
    'RAWG API key（rawg.io/apidocs 免费申请，可留空）': 'RAWG API key (free at rawg.io/apidocs, optional)',
    '一键补全资料（简介 + 封面）': 'Fill all data (description + cover)',
    '强制重抓': 'Force refetch',
    '补全中': 'Filling',
    '扫描结果': 'Scan results',
    '已收录的不会重复出现，勾选后批量入库': 'Already imported games are hidden. Tick items to import.',
    '清空结果': 'Clear results',
    '导入': 'Import',
    '项': 'items',
    '还没有游戏': 'No games yet',
    '用「＋ 添加游戏」或「扫描新游戏」把它填满': 'Use “＋ Add game” or “Scan for games” to fill it',
    '临时挑选目录': 'Pick a temp folder',
    '一键': 'One click',

    /* 体检页 */
    '只读诊断，动手前都需你确认': 'Read-only diagnosis — nothing changes without your confirmation',
    '启动文件失效': 'Broken launch file',
    '疑似重复安装': 'Possible duplicates',
    '目录不可达': 'Folder unreachable',
    '未配封面': 'No cover',
    '路径不存在，或 exe 已被删除': 'Path missing or exe deleted',
    '名称去掉括号后相同，可能占了两份空间': 'Same name without brackets — may take double space',
    '没有问题，路径都正常。': 'All good — every path resolves.',
    '没有发现重复。': 'No duplicates found.',
    '残骸目录': 'Leftover folders',
    '清单里记录的无 exe / 空壳目录': 'Entries in the list with no exe / empty folders',
    '没有残骸记录。': 'No leftovers.',
    '重新体检': 'Re-check',
    '重新统计大小': 'Re-measure sizes',

    /* 底部 / 状态 */
    '当前': 'Now',
    '开始游戏': 'Play',
    '正在运行': 'Running',
    '总时长': 'Total time',
    '款': 'games',
    '款游戏': 'games',
    '全部游戏': 'All games',
    '从未': 'Never',
    '这里还没有游戏': 'No games here yet',
    '配置已保存': 'Settings saved',
    '个': '',
    '分': 'pts',
    '小时': 'h',
    '人评分': 'ratings',
    '暂无': '—',
    '下拉松手加入游戏库': 'Drop to add to library',
    '松手加入游戏库': 'Drop to add to library',
    '一次可以拖多个，重复的会自动跳过': 'Drop several at once; duplicates are skipped',
    '正在入库': 'Adding',
    '松手加入': 'Drop to add',
    '语言': 'Language',
    '界面语言': 'Interface language',
    '改完立即生效，只影响界面文案，不影响游戏数据': 'Applies instantly; UI text only, game data untouched',
    '正在入库 {n} 个…': 'Adding {n} item(s)…',
    '松手加入 {n} 个': 'Drop to add {n}',
    '本次': 'This run',
    '未选中游戏': 'Nothing selected',
    '{n} 款': '{n} games',
    '{n} 款游戏': '{n} games',
    '{n} 项': '{n} items',
    'N 款': 'games',
  };

  const DICT = { 'en-US': EN };

  let lang = 'zh-CN';
  let applying = false;
  let textCache = new WeakMap();   // textNode -> { orig, out }
  let attrCache = new WeakMap();   // element -> { attr -> { orig, out } }

  const isZh = (s) => /[\u4e00-\u9fa5]/.test(s);

  function fmt(tpl, vars) {
    if (!vars) return tpl;
    return tpl.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
  }

  /** 动态文案：t('N 款游戏', { n: 12 }) */
  function t(key, vars) {
    const d = DICT[lang];
    const s = (d && d[key]) || key;
    return fmt(s, vars);
  }

  /* 带变量的整句（体检结论、盘符等），只在 en-US 下生效 */
  const RULES = {
    'en-US': [
      [/^([A-Z]) 盘$/, (m) => `Disk ${m[1]}`],
      [/^只剩 (\d+) 个 0 字节残留文件，游戏本体已被删$/, (m) => `Only ${m[1]} zero-byte leftovers — the game is gone`],
      [/^(\d+) 个文件但无 exe，是素材／表情包目录，不是可玩游戏$/, (m) => `${m[1]} files, no exe — an asset folder, not a game`],
    ],
  };

  function tr(text) {
    const d = DICT[lang];
    if (!d) return text;
    const key = text.trim();
    if (!key || !Object.prototype.hasOwnProperty.call(d, key)) {
      // 兜底：Vue 会把「数字 + 中文单位」合成一个文本节点，如「61 款游戏」
      const m = key.match(/^([\d][\d.,]*)\s*(.+)$/);
      if (m && Object.prototype.hasOwnProperty.call(d, '{n} ' + m[2])) {
        const head = text.match(/^\s*/)[0];
        const tail = text.match(/\s*$/)[0];
        return head + fmt(d['{n} ' + m[2]], { n: m[1] }) + tail;
      }
      for (const [re, fn] of RULES[lang] || []) {
        if (re.test(key)) {
          const head = text.match(/^\s*/)[0];
          const tail = text.match(/\s*$/)[0];
          return head + fn(key.match(re)) + tail;
        }
      }
      return text;
    }
    const head = text.match(/^\s*/)[0];
    const tail = text.match(/\s*$/)[0];
    return head + d[key] + tail;
  }

  function handleTextNode(node) {
    const rec = textCache.get(node);
    const cur = node.nodeValue;
    if (rec && cur === rec.out) return;                 // 上游没动过，保持现状
    const orig = rec && cur === rec.orig ? rec.orig : cur;
    const next = tr(orig);
    if (next !== cur) node.nodeValue = next;
    textCache.set(node, { orig, out: next });
  }

  const ATTRS = ['placeholder', 'title', 'aria-label'];
  function handleAttrs(el) {
    let rec = attrCache.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute || !el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a);
      const prev = rec && rec[a];
      if (prev && cur === prev.out) continue;
      const orig = prev && cur === prev.orig ? prev.orig : cur;
      const next = tr(orig);
      if (next !== cur) el.setAttribute(a, next);
      rec = rec || {};
      rec[a] = { orig, out: next };
    }
    if (rec) attrCache.set(el, rec);
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { handleTextNode(root); return; }
    if (root.nodeType !== 1) return;
    if (root.tagName === 'SCRIPT' || root.tagName === 'STYLE') return;
    handleAttrs(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n = tw.currentNode;
    while ((n = tw.nextNode())) {
      if (n.nodeType === 3) handleTextNode(n);
      else if (n.nodeType === 1) {
        if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE') continue;
        handleAttrs(n);
      }
    }
  }

  function apply(root) {
    if (applying) return;
    applying = true;
    try { walk(root || document.body); } finally { applying = false; }
  }

  let queued = false;
  function scheduleApply() {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; apply(document.body); }, 0);
  }

  function setLang(code, opts = {}) {
    lang = LOCALES.some((l) => l.code === code) ? code : 'zh-CN';
    document.documentElement.setAttribute('lang', lang);
    // 换语言必须先丢掉「已翻译」缓存，否则同一文本节点会被判定为没变化而跳过
    textCache = new WeakMap();
    attrCache = new WeakMap();
    if (opts.persist !== false) {
      try { localStorage.setItem('gd.lang', lang); } catch { /* 隐身模式 */ }
    }
    apply(document.body);
    try {
      window.dispatchEvent(new CustomEvent('gd:lang', { detail: lang }));
    } catch { /* 老环境 */ }
    return lang;
  }

  function init(initial) {
    let code = initial;
    if (!code) {
      try { code = localStorage.getItem('gd.lang') || ''; } catch { code = ''; }
    }
    if (!code) {
      const nav = String(navigator.language || 'zh-CN');
      code = /^zh-(TW|HK|MO)/i.test(nav) ? 'zh-CN' : (/^zh/i.test(nav) ? 'zh-CN' : 'en-US');
    }
    setLang(code, { persist: false });
    if (document.body) {
      const mo = new MutationObserver(scheduleApply);
      mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    }
  }

  window.GDI18N = { t, tr, apply, setLang, init, getLang: () => lang, locales: LOCALES, dict: DICT };
})();