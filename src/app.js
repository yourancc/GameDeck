const { createApp } = Vue;
const api = window.gamedeck;

const GRADIENTS = [
  ['#ff6b6b', '#d63447'], ['#4facfe', '#2a5bd7'], ['#43e97b', '#2a9d5c'],
  ['#f7971e', '#d96b0f'], ['#a18cd1', '#6c4fd0'], ['#f67280', '#a8324f'],
  ['#30cfd0', '#2b6cb0'], ['#ffb199', '#c94b4b'], ['#8fd3f4', '#5f7fd4'],
  ['#c471f5', '#7a38c9'], ['#0ba360', '#0a6b46'], ['#e96443', '#8f2d1f'],
];

function hash(s) {
  let h = 0;
  for (let i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) | 0;
  return Math.abs(h);
}

const app = createApp({
  data() {
    return {
      games: [], broken: [],
      stats: { count: 0, totalBytes: 0, totalText: '—', tags: [], missing: 0, totalSeconds: 0 },
      view: 'wall',
      activeTag: '',
      _layout: 'grid',
      query: '',
      sort: 'recent',
      selectedId: null,
      history: [{ view: 'wall', tag: '', id: null }],
      historyIndex: 0,
      modal: null,
      editingId: null,
      form: { name: '', exe: '', dir: '', steamLink: '', tagsText: '', desc: '', coverPreview: '' },
      pendingRemove: null,
      removeMode: 'uninstall',
      uninstallerName: null, uninstallerChecked: false, removing: false,
      scanFound: [], scanning: false, scanMsg: '',
      configRoots: [], scanDepth: 3, configLoaded: false, configTimer: null,
      dataDir: '', dataDefault: '', dataCustom: false,
      rawgKey: '', metaBusy: false, metaDone: 0, metaTotal: 0, metaMsg: '', showRaw: false,
      fetching: false,
      toast: '', toastTimer: null,
      dragging: false, dropBusy: false, dragDepth: 0, dropCount: 0,
      searchFocused: false, maximized: false,
      lang: (window.GDI18N && window.GDI18N.getLang()) || 'zh-CN',
      locales: (window.GDI18N && window.GDI18N.locales) || [{ code: 'zh-CN', label: '简体中文', short: '简' }],
      liveSeconds: null,
      ready: false,
    };
  },

  computed: {
    layout: {
      get() { return this.view === 'list' ? 'list' : this._layout; },
      set(v) {
        if (v === 'list') this.view = 'list';
        else { this._layout = v; if (this.view === 'list') this.view = 'wall'; }
      },
    },
    isWall() { return ['wall', 'recent', 'favorite', 'tag', 'list'].includes(this.view); },
    current() { return this.games.find((g) => g.id === this.selectedId) || null; },
    pageTitle() {
      if (this.view === 'recent') return this.t('最近在玩');
      if (this.view === 'favorite') return this.t('收藏');
      if (this.view === 'tag') return this.activeTag;
      return this.t('全部游戏');
    },
    topTags() { return (this.stats.tags || []).slice(0, 8); },
    baseList() {
      let list = this.games.slice();
      if (this.view === 'recent') list = list.filter((g) => g.lastPlayedAt);
      else if (this.view === 'favorite') list = list.filter((g) => g.favorite);
      else if (this.view === 'tag') list = list.filter((g) => (g.tags || []).includes(this.activeTag));
      return list;
    },
    filtered() {
      const q = this.query.trim().toLowerCase();
      let list = this.baseList;
      if (q) {
        list = list.filter((g) =>
          g.name.toLowerCase().includes(q) ||
          (g.tags || []).join(' ').toLowerCase().includes(q) ||
          (g.desc || '').toLowerCase().includes(q) ||
          (g.dir || '').toLowerCase().includes(q));
      }
      const by = this.sort;
      const t = (s) => (s ? new Date(s).getTime() : 0);
      list.sort((a, b) => {
        if (by === 'name') return a.name.localeCompare(b.name, 'zh-CN');
        if (by === 'size') return (b.sizeBytes || 0) - (a.sizeBytes || 0);
        if (by === 'time') return (b.playSeconds || 0) - (a.playSeconds || 0);
        if (by === 'added') return t(b.addedAt) - t(a.addedAt);
        return t(b.lastPlayedAt) - t(a.lastPlayedAt) || (b.playCount || 0) - (a.playCount || 0);
      });
      return list;
    },
    deadGames() { return this.games.filter((g) => !g.exists); },
    dupGroups() {
      const map = new Map();
      for (const g of this.games) {
        const key = g.name.replace(/[（(].*?[)）]/g, '').replace(/\s+/g, '').toLowerCase();
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(g);
      }
      return [...map.values()].filter((arr) => arr.length > 1);
    },
    brokenList() { return this.broken || []; },
    noCover() { return this.games.filter((g) => !g.coverUrl); },
    noCoverNames() { return this.noCover.slice(0, 8).map((g) => g.name).join('、') + (this.noCover.length > 8 ? ' …' : ''); },
    sameTag() {
      const g = this.current;
      if (!g || !g.tags || !g.tags[0]) return [];
      return this.games.filter((x) => x.id !== g.id && (x.tags || []).includes(g.tags[0])).slice(0, 8);
    },
    canBack() { return this.historyIndex > 0; },
    canForward() { return this.historyIndex < this.history.length - 1; },
    removeBtnText() {
      if (this.removeMode === 'bin') return '确认移入回收站';
      if (this.removeMode === 'lib') return '确认移除';
      return this.uninstallerName ? '运行卸载程序' : '打开安装目录';
    },
  },

  methods: {
    /* ------------- 数据 ------------- */
    async load() {
      const data = await api.lib.get();
      this.applyLib(data);
      this.ready = true;
      if (!this.selectedId && this.filtered.length) {
        this.selectedId = this.filtered[0].id;
      }
    },
    applyLib(data) {
      if (!data) return;
      this.games = data.games || [];
      this.broken = data.broken || [];
      this.stats = data.stats || this.stats;
      if (this.selectedId && !this.games.some((g) => g.id === this.selectedId)) this.selectedId = null;
    },
    patchGame(patch) {
      const g = this.games.find((x) => x.id === (patch.id || this.selectedId));
      if (g) Object.assign(g, patch);
    },

    /* ------------- 导航 ------------- */
    pushState(next) {
      const snap = { view: next.view ?? this.view, tag: next.tag ?? this.activeTag, id: next.id ?? this.selectedId };
      if (this.historyIndex < this.history.length - 1) this.history = this.history.slice(0, this.historyIndex + 1);
      this.history.push(snap);
      this.historyIndex = this.history.length - 1;
      this.applyState(snap);
    },
    applyState(snap) {
      this.view = snap.view;
      this.activeTag = snap.tag || '';
      if (snap.id) this.selectedId = snap.id;
      if (this.$refs.mainEl) this.$refs.mainEl.scrollTop = 0;
    },
    goBack() { if (this.canBack) { this.historyIndex--; this.applyState(this.history[this.historyIndex]); } },
    goForward() { if (this.canForward) { this.historyIndex++; this.applyState(this.history[this.historyIndex]); } },
    setView(v) {
      if (v === 'doctor') this.runDoctor();
      if (v === 'settings') { this.loadConfig(); this.loadDataInfo(); }
      if (v === 'list') this._layout = 'list';
      this.pushState({ view: v, tag: '' });
      if (this.filtered.length && !this.filtered.some((g) => g.id === this.selectedId)) {
        this.selectedId = this.filtered[0].id;
      }
    },
    pickTag(tag) { this.pushState({ view: 'tag', tag }); },
    select(g) {
      this.selectedId = g.id;
      this.showRaw = false;
      if (this.view !== 'detail') this.pushState({ view: 'detail', id: g.id });
    },

    /* ------------- 启动 / 目录 ------------- */
    async launch(g) {
      if (!g) return;
      const r = await api.game.launch(g.id);
      if (!r.ok) return this.showToast('启动失败：' + r.error);
      this.patchGame({ id: g.id, playing: true });
      this.showToast('正在启动 ' + g.name);
    },
    async openFolder(g) {
      if (!g) return;
      const r = await api.game.openFolder(g.id);
      if (!r.ok) this.showToast(r.error || '打不开目录');
    },
    async openPath(p) { await api.app.openPath(p); },

    /* ------------- 封面 ------------- */
    async pickCover(g) {
      if (!g) return;
      const r = await api.cover.pick(g.id);
      if (r.ok) { this.patchGame({ id: g.id, coverUrl: r.coverUrl }); this.showToast('封面已更新'); }
    },
    async fetchCover(g) {
      if (!g) return;
      this.showToast('正在找封面（Bangumi/VNDB → 百度图片）…');
      const r = await api.cover.fetch(g.id);
      if (r.ok) { this.patchGame({ id: g.id, coverUrl: r.coverUrl }); this.showToast(`封面已更新${r.from ? '（' + this.srcName(r.from) + '）' : ''}`); }
      else this.showToast('抓取失败：' + r.error);
    },
    async fetchAllCovers() {
      this.fetching = true;
      let ok = 0;
      for (const g of this.noCover.slice(0, 30)) {
        const r = await api.cover.fetch(g.id).catch(() => ({ ok: false }));
        if (r.ok) { this.patchGame({ id: g.id, coverUrl: r.coverUrl }); ok++; }
      }
      this.fetching = false;
      this.showToast(`抓到 ${ok} 张封面`);
    },
    async measure(g) {
      this.showToast('统计中…');
      const r = await api.game.measure(g.id);
      if (r.ok) { this.patchGame({ id: g.id, sizeBytes: r.sizeBytes, sizeText: r.sizeText }); this.showToast('占用 ' + r.sizeText); }
      else this.showToast(r.error);
    },
    async toggleFav(g) {
      const v = !g.favorite;
      const r = await api.lib.update(g.id, { favorite: v });
      if (r.ok) { this.applyLib(r.data); this.showToast(v ? '已收藏' : '已取消收藏'); }
    },

    /* ------------- 添加 / 编辑 ------------- */
    openAdd(g) {
      if (g) {
        this.editingId = g.id;
        this.form = {
          name: g.name, exe: g.exe || '', dir: g.dir || '', steamLink: g.steam ? 'steam://rungameid/' + g.steam : '',
          tagsText: (g.tags || []).join(', '), desc: g.desc || '', coverPreview: g.coverUrl || '',
        };
      } else {
        this.editingId = null;
        this.form = { name: '', exe: '', dir: '', steamLink: '', tagsText: '', desc: '', coverPreview: '' };
      }
      this.modal = 'add';
    },
    async pickExe() {
      const r = await api.file.pickExe().catch(() => ({ ok: false }));
      if (r && r.ok) { this.form.exe = r.path; if (!this.form.dir) this.form.dir = r.dir; }
    },
    async pickCoverForm() {
      const r = await api.file.pickImage().catch(() => ({ ok: false }));
      if (r && r.ok) this.form.coverPreview = r.path;
    },
    async fetchCoverForm() {
      if (!this.editingId) return this.showToast('先保存一次，再来抓封面');
      const r = await api.cover.fetch(this.editingId);
      if (r.ok) { this.form.coverPreview = r.coverUrl; this.patchGame({ id: this.editingId, coverUrl: r.coverUrl }); this.showToast('封面已抓取'); }
      else this.showToast('抓取失败：' + r.error);
    },
    async submitForm() {
      // 只填了 Steam 链接/AppID：走 Steam 入库，名字和封面自动从商店拿
      const link = (this.form.steamLink || '').trim();
      if (link && !this.editingId && !this.form.exe.trim()) {
        const r = await api.game.dropUrls([link]).catch((err) => ({ ok: false, error: String(err) }));
        if (!r || !r.ok) return this.showToast((r && r.error) || 'Steam 入库失败');
        const added = (r.added || [])[0];
        const skipped = (r.skipped || [])[0];
        const linked = (r.linked || [])[0];
        this.applyLib(r.data || (await api.lib.get()));
        this.closeModal();
        if (added) {
          this.selectedId = added.id;
          this.showToast('已从 Steam 加入：' + added.name + '，正在抓简介和封面');
        } else if (linked) {
          this.selectedId = linked.id;
          this.showToast('库里已有「' + linked.name + '」，已关联 Steam（appid ' + linked.steam + '）');
        } else if (skipped) {
          this.selectedId = skipped.id;
          this.showToast('已经在库里了：' + skipped.name);
        } else {
          this.showToast('没能识别这个 Steam 链接');
        }
        return;
      }

      if (!this.form.name.trim()) return this.showToast('先填游戏名称');
      const payload = {
        name: this.form.name.trim(),
        exe: this.form.exe.trim(),
        dir: this.form.dir.trim(),
        tags: this.form.tagsText,
        desc: this.form.desc.trim(),
      };
      let r;
      if (this.editingId) {
        r = await api.lib.update(this.editingId, payload);
      } else {
        r = await api.lib.add(payload);
        if (r.ok && this.form.coverPreview) {
          // 封面在新增后单独设置
          const c = await api.cover.pickPath(r.id, this.form.coverPreview).catch(() => null);
          if (c && c.ok) r.data = (await api.lib.get());
        }
      }
      if (!r.ok) return this.showToast(r.error || '保存失败');
      this.applyLib(r.data || (await api.lib.get()));
      this.closeModal();
      this.showToast(this.editingId ? '已保存' : '已添加 ' + payload.name);
      if (!this.editingId) this.selectedId = r.id;
    },

    /* ------------- 拖拽入库 ------------- */
    hasFiles(e) {
      const t = e.dataTransfer;
      if (!t) return false;
      const types = Array.from(t.types || []);
      if (types.indexOf('Files') >= 0) return true;
      // 从浏览器直接拖一条链接进来（只认 uri-list，避免拖普通文字就弹遮罩）
      return types.indexOf('text/uri-list') >= 0;
    },
    /** 拖拽内容里夹带的 Steam 链接 */
    readDropLinks(e) {
      const dt = e.dataTransfer;
      if (!dt) return [];
      const raw = [dt.getData('text/uri-list'), dt.getData('text/plain')].filter(Boolean).join('\n');
      const out = [];
      for (const line of raw.split(/\r?\n/)) {
        const s = line.trim();
        if (!s || s.startsWith('#')) continue;
        if (/^steam:\/\//i.test(s) || /store\.steampowered\.com\/app\/\d+/i.test(s)) {
          if (!out.includes(s)) out.push(s);
        }
      }
      return out;
    },
    onDragEnter(e) {
      if (!this.hasFiles(e)) return;
      this.dragDepth++;
      this.dragging = true;
    },
    onDragOver(e) {
      if (!this.hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (!this.dragging) this.dragging = true;
      const n = e.dataTransfer && e.dataTransfer.items ? e.dataTransfer.items.length : 0;
      if (n) this.dropCount = n;
    },
    onDragLeave() {
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (!this.dragDepth) { this.dragging = false; this.dropCount = 0; }
    },
    onDragEnd() {
      this.dragDepth = 0;
      this.dragging = false;
      this.dropCount = 0;
    },
    async onDrop(e) {
      e.preventDefault();
      this.dragDepth = 0;
      this.dragging = false;
      if (this.dropBusy) return;

      const dt = e.dataTransfer;
      let files = Array.from((dt && dt.files) || []);
      // 少数情况下 files 是空的，退回到 items 里逐个取
      if (!files.length && dt && dt.items) {
        files = Array.from(dt.items)
          .map((it) => (it.kind === 'file' && it.getAsFile ? it.getAsFile() : null))
          .filter(Boolean);
      }
      // 从浏览器拖进来的只是一段链接文本，没有文件
      const urls = this.readDropLinks(e);
      if (!files.length && !urls.length) return;

      const paths = [];
      for (const f of files) {
        const p = f.path || (api.file && api.file.pathFor ? api.file.pathFor(f) : '');
        if (p) paths.push(p);
      }
      if (!paths.length && !urls.length) return this.showToast('没拿到文件路径，试试把快捷方式直接拖到窗口中间');

      this.dropCount = paths.length + urls.length;
      this.dropBusy = true;
      let r;
      try { r = await api.game.dropPaths(paths, urls); }
      catch (err) { r = { ok: false, error: String(err) }; }
      this.dropBusy = false;
      this.dropCount = 0;
      if (!r || !r.ok) return this.showToast((r && r.error) || '入库失败');

      if (r.data) this.applyLib(r.data);
      const added = r.added || [], skipped = r.skipped || [], failed = r.failed || [], linked = r.linked || [];

      if (added.length) {
        this.selectedId = added[0].id;
        if (this.view !== 'detail') this.pushState({ view: 'detail', id: added[0].id });
        const names = added.slice(0, 3).map((a) => a.name).join('、') + (added.length > 3 ? ` 等 ${added.length} 款` : '');
        const rest = [
          linked.length ? `关联 ${linked.length} 款已有的` : '',
          skipped.length ? `跳过 ${skipped.length} 个重复` : '',
          failed.length ? `${failed.length} 个没认出来` : '',
        ].filter(Boolean).join('，');
        this.showToast(`已入库 ${added.length} 款：${names}${rest ? '（' + rest + '）' : ''}，后台正在抓封面`);
      } else if (linked.length) {
        this.selectedId = linked[0].id;
        if (this.view !== 'detail') this.pushState({ view: 'detail', id: linked[0].id });
        this.showToast(`库里已经有「${linked[0].name}」，已给它挂上 Steam（appid ${linked[0].steam}），正在补官方封面`);
      } else if (skipped.length) {
        const names = skipped.slice(0, 3).map((s) => s.name).join('、') + (skipped.length > 3 ? ` 等 ${skipped.length} 款` : '');
        this.showToast(`已经在库里了：${names}`);
      } else if (failed.length) {
        this.showToast(`没能添加 ${failed.length} 个：${failed[0].error}`);
      }
    },

    /* ------------- 移除 / 卸载 ------------- */
    async askRemove(g) {
      this.pendingRemove = g;
      this.removeMode = 'uninstall';
      this.uninstallerName = null;
      this.uninstallerChecked = false;
      this.removing = false;
      this.modal = 'remove';
      const r = await api.game.uninstaller(g.id).catch(() => ({ ok: false }));
      if (!this.pendingRemove || this.pendingRemove.id !== g.id) return;
      this.uninstallerChecked = true;
      this.uninstallerName = r && r.ok ? r.uninstallerName : null;
    },

    async confirmRemove() {
      const g = this.pendingRemove;
      if (!g || this.removing) return;
      this.removing = true;
      const r = await api.lib.remove(g.id, this.removeMode).catch((e) => ({ ok: false, error: String(e) }));
      this.removing = false;

      if (!r.ok) {
        if (r.reason === 'no-uninstaller') {
          this.closeModal();
          this.showToast('这个目录里没有卸载程序，已打开安装目录，删完按 F5 刷新');
          return;
        }
        return this.showToast(r.error || '操作失败');
      }

      if (r.mode === 'uninstall') {
        this.closeModal();
        this.showToast(`已启动 ${r.uninstallerName}，卸载完成会自动从库里移除`);
        return;
      }
      this.applyLib(r.data);
      this.closeModal();
      this.showToast(r.mode === 'bin' ? '已移入回收站' : '已从库里移除');
    },

    /* ------------- 目录配置 ------------- */
    /* ------------- 多语言 ------------- */
    /** 模板里用它取文案；顺手续一下 this.lang，让语言切换能触发重渲染 */
    t(key, vars) {
      void this.lang;
      const g = window.GDI18N;
      return g ? g.t(key, vars) : key;
    },
    changeLang(code) {
      this.lang = code;
      if (window.GDI18N) window.GDI18N.setLang(code);
      // Vue 重渲染后再跑一遍整页替换，保证新文案也是目标语言
      this.$nextTick(() => { if (window.GDI18N) window.GDI18N.apply(document.body); });
      this.saveConfig();
    },
    async loadConfig() {
      const r = await api.config.get().catch(() => null);
      if (!r || !r.ok) return;
      this.configRoots = (r.roots || []).map((x) => ({ path: x.path, enabled: x.enabled !== false, exists: x.exists }));
      this.scanDepth = r.config.depth || 3;
      this.rawgKey = r.config.rawgKey || '';
      // 语言：配置文件优先，其次 localStorage
      const saved = (r.config.ui && r.config.ui.lang) || '';
      if (saved && window.GDI18N && saved !== this.lang) {
        this.lang = saved;
        window.GDI18N.setLang(saved, { persist: false });
      }
      this.$nextTick(() => { this.configLoaded = true; });
    },
    queueSaveConfig() {
      if (!this.configLoaded) return;
      clearTimeout(this.configTimer);
      this.configTimer = setTimeout(() => this.saveConfig(), 400);
    },
    async saveConfig() {
      const cfg = {
        scanRoots: this.configRoots.map((r) => ({ path: r.path, enabled: r.enabled !== false })),
        depth: this.scanDepth,
        rawgKey: this.rawgKey,
        ui: { lang: this.lang },
      };
      const r = await api.config.save(cfg).catch(() => null);
      if (r && r.ok) { this.scanMsg = '配置已保存'; setTimeout(() => { if (this.scanMsg === '配置已保存') this.scanMsg = ''; }, 1600); }
    },
    async addRoot() {
      const r = await api.config.pickRoot().catch(() => null);
      if (!r || !r.ok) return;
      if (this.configRoots.some((x) => x.path.toLowerCase() === r.path.toLowerCase())) {
        return this.showToast('这个目录已经在列表里了');
      }
      this.configRoots.push({ path: r.path, enabled: true, exists: true });
      await this.saveConfig();
      this.showToast('已添加 ' + r.path);
    },
    removeRoot(i) {
      const r = this.configRoots[i];
      this.configRoots.splice(i, 1);
      this.saveConfig();
      this.showToast('已移除 ' + (r ? r.path : ''));
    },
    openRoot(r) { api.app.openPath(r.path); },

    /* ------------- 数据目录 ------------- */
    async loadDataInfo() {
      const r = await api.data.info().catch(() => null);
      if (!r || !r.ok) return;
      this.dataDir = r.dir;
      this.dataDefault = r.defaultDir;
      this.dataCustom = !!r.custom;
    },
    openDataDir() { api.data.open(); },
    async changeDataDir() {
      const p = await api.data.pick().catch(() => null);
      if (!p || !p.ok) return;
      const r = await api.data.move(p.path).catch(() => null);
      if (!r || !r.ok) return this.showToast('搬家失败：' + ((r && r.error) || '未知错误'));
      this.showToast(`已搬到 ${r.target}（${r.copied} 个文件），正在重启…`);
      setTimeout(() => api.data.restart(), 900);
    },
    async restoreDataDir() {
      await api.data.reset().catch(() => null);
      this.showToast('已恢复默认数据目录，正在重启…');
      setTimeout(() => api.data.restart(), 900);
    },

    /* ------------- 扫描 ------------- */
    openScan() { this.scanFound = []; this.scanMsg = ''; this.modal = 'scan'; },
    async scanRoots() {
      this.scanning = true;
      this.scanMsg = '正在扫描已配置目录…';
      const r = await api.scan.roots().catch(() => null);
      this.scanning = false;
      if (!r || !r.ok) { this.scanMsg = '扫描失败'; return; }
      this.scanFound = (r.found || []).map((f) => ({ ...f, _sel: true }));
      this.scanMsg = `扫了 ${(r.roots || []).length} 个目录，发现 ${this.scanFound.length} 个候选`;
      if (this.view === 'settings' && !this.scanFound.length) this.showToast('这些目录里没发现新游戏');
    },
    async scanAuto() { return this.scanRoots(); },
    async scanPick() {
      this.scanning = true; this.scanMsg = '选择目录…';
      const r = await api.scan.pick();
      this.scanning = false;
      if (r.canceled) { this.scanMsg = '已取消'; return; }
      this.scanFound = (r.found || []).map((f) => ({ ...f, _sel: true }));
      this.scanMsg = `发现 ${this.scanFound.length} 个候选`;
    },
    async importScan() {
      const items = this.scanFound.filter((f) => f._sel).map(({ _sel, ...rest }) => rest);
      if (!items.length) return;
      const r = await api.scan.import(items);
      this.applyLib(r.data);
      this.closeModal();
      this.showToast(`导入 ${r.imported} 项`);
    },

    /* ------------- 资料补全（RAWG / VNDB） ------------- */
    srcName(s) { return ({ rawg: 'RAWG', bangumi: 'Bangumi', vndb: 'VNDB', baidu: '百度图片', steam: 'Steam 商店' })[s] || s || '—'; },
    /* 资料卡用：取 meta.fields 里的任意字段，统一返回数组 */
    mf(g, key) {
      const f = g && g.meta && g.meta.fields;
      const v = f ? f[key] : null;
      if (v === undefined || v === null || v === '') return [];
      return Array.isArray(v) ? v.filter((x) => x !== '' && x !== null) : [v];
    },
    ratingText(g) {
      const r = g && g.meta && g.meta.rating;
      const n = typeof r === 'number' ? r : parseFloat(r);
      if (!Number.isFinite(n)) return '—';
      return n.toFixed(1) + ' / 5';
    },
    metaGenres(g) {
      const m = g && g.meta;
      if (!m) return [];
      const raw = (m.genres && m.genres.length ? m.genres : (m.fields && m.fields.genres) || []);
      const map = { Action: '动作', Indie: '独立', RPG: '角色扮演', Adventure: '冒险', Strategy: '策略', Shooter: '射击', Simulation: '模拟', Casual: '休闲', Puzzle: '解谜', Platformer: '平台跳跃', Racing: '竞速', Sports: '体育', Fighting: '格斗', Arcade: '街机', 'Massively Multiplayer': '网游', Family: '家庭', Card: '卡牌', 'Board Games': '桌游', Educational: '教育' };
      return raw.map((x) => map[x] || x);
    },
    async importGenres(g) {
      const r = await api.meta.apply(g.id, 'genres').catch(() => null);
      if (!r || !r.ok) return this.showToast('导入失败');
      this.applyLib(r.data);
      const fresh = this.games.find((x) => x.id === g.id);
      if (fresh) this.current = fresh;
      this.showToast(r.added ? `已把 ${r.added} 个类型加进标签` : '这些类型已经在标签里了');
    },
    openExternal(url) { if (url) api.app.openPath(url); },
    openSteamStore(g) {
      if (!g || !g.steam) return;
      this.openExternal('https://store.steampowered.com/app/' + g.steam + '/');
    },
    async enrichOne(g, force) {
      const r = await api.meta.fetch(g.id, !!force).catch(() => null);
      if (r && r.ok && r.data) { this.applyLib(r.data); return r; }
      return r || { ok: false, error: '请求失败' };
    },
    async enrichDetail(g) {
      this.metaBusy = true; this.metaMsg = '正在查资料…';
      const r = await this.enrichOne(g, true);
      this.metaBusy = false;
      if (r && r.ok) {
        this.metaMsg = '';
        this.showToast(`${r.cached ? '缓存' : this.srcName(r.source)} 命中：${r.title || g.name}`);
        const fresh = this.games.find((x) => x.id === g.id);
        if (fresh) this.current = fresh;
      } else {
        this.metaMsg = ''; this.showToast('没搜到资料：' + ((r && r.error) || '未知原因'));
      }
    },
    async enrichAll(force) {
      if (this.metaBusy) return;
      await this.saveConfig();
      const list = this.games.filter((g) => force || !g.desc || !g.coverUrl || !g.meta);
      if (!list.length) return this.showToast('没有需要补全的游戏');
      this.metaBusy = true; this.metaTotal = list.length; this.metaDone = 0;
      let ok = 0, miss = 0;
      for (const g of list) {
        this.metaMsg = `正在查「${g.name}」`;
        const r = await this.enrichOne(g, force);
        if (r && r.ok) ok++; else miss++;
        this.metaDone++;
        this.metaMsg = `已完成 ${this.metaDone}/${this.metaTotal} · 命中 ${ok} · 未命中 ${miss}`;
      }
      this.metaBusy = false;
      this.metaMsg = `补全完成：命中 ${ok}，未命中 ${miss}（可在详情页单个重试）`;
      this.showToast(`资料补全完成 · 命中 ${ok}`);
    },

    /* ------------- 体检 ------------- */
    runDoctor() { if (this.view !== 'doctor') this.view = 'doctor'; },
    cleanText(s) { return String(s || '').replace(/`/g, ''); },

    /* ------------- 窗口 ------------- */
    minimize() { api.win.minimize(); },
    maximize() { api.win.maximize().then((v) => { this.maximized = v; }); },
    closeWin() { api.win.close(); },

    closeModal() { this.modal = null; this.pendingRemove = null; this.editingId = null; },

    /* ------------- 展示工具 ------------- */
    coverStyle(g) {
      if (g && g.coverUrl) return { background: '#e9e9ec' };
      const [a, b] = GRADIENTS[hash(g ? g.name : 'x') % GRADIENTS.length];
      return { background: `linear-gradient(135deg, ${a}, ${b})` };
    },
    tagColor(name) { return `hsl(${hash(name) % 360}, 62%, 58%)`; },
    fmtDur(sec) {
      sec = Math.max(0, Math.round(sec || 0));
      if (!sec) return '—';
      if (sec < 60) return sec + ' 秒';
      const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
      if (!h) return m + ' 分钟';
      return h + ' 小时' + (m ? ' ' + m + ' 分' : '');
    },
    relTime(iso) {
      if (!iso) return '从未';
      const d = new Date(iso), now = Date.now(), diff = now - d.getTime();
      const day = 86400000;
      if (diff < 60000) return '刚刚';
      if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
      if (diff < day) return Math.floor(diff / 3600000) + ' 小时前';
      if (diff < day * 2) return '昨天';
      if (diff < day * 7) return Math.floor(diff / day) + ' 天前';
      return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
    },
    showToast(msg) {
      this.toast = msg;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { this.toast = ''; }, 2600);
    },
  },

  watch: {
    scanDepth() { this.queueSaveConfig(); },
    configRoots: { deep: true, handler() { this.queueSaveConfig(); } },
  },

  async mounted() {
    if (window.GDI18N) {
      window.GDI18N.init(this.lang);
      this.lang = window.GDI18N.getLang();
    }
    await this.load();
    this.loadConfig();
    this.loadDataInfo();

    api.onLibChanged && api.onLibChanged(() => { this.load(); });

    api.onPlayStart(({ id }) => this.patchGame({ id, playing: true }));
    // 每 5 秒推一次正在玩的游戏，底部条显示「本次 xx:xx」
    api.onPlayTick && api.onPlayTick(({ items }) => {
      const cur = this.games.find((g) => g.id === (this.current && this.current.id));
      const hit = (items || []).find((x) => cur && x.id === cur.id);
      this.liveSeconds = hit ? hit.seconds : null;
    });
    api.onPlayEnd(({ id, playSeconds, playCount, seconds }) => {
      this.patchGame({ id, playing: false, playSeconds, playCount, lastPlayedAt: new Date().toISOString() });
      this.liveSeconds = null;
      const g = this.games.find((x) => x.id === id);
      if (g) this.showToast(`${g.name} · ${this.fmtDur(seconds)}`);
    });
    api.onFocusSearch(() => { this.$refs.searchInput && this.$refs.searchInput.focus(); });
    api.onWinState(({ maximized }) => { this.maximized = maximized; });

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); this.$refs.searchInput && this.$refs.searchInput.focus(); }
      if (e.key === 'Escape') { if (this.modal) this.closeModal(); else if (this.query) this.query = ''; }
      if (e.key === 'F5') { e.preventDefault(); this.load(); }
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'BrowserBack')) this.goBack();
    });

    // 拖 exe / 快捷方式 / 目录进窗口 = 直接入库
    window.addEventListener('dragenter', this.onDragEnter);
    window.addEventListener('dragover', this.onDragOver);
    window.addEventListener('dragleave', this.onDragLeave);
    window.addEventListener('dragend', this.onDragEnd);
    window.addEventListener('drop', this.onDrop);
    // 拖到窗口外松手时，别让浏览器把文件打开
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
  },
});

const vm = app.mount('#app');
// 便于 CLI / 调试脚本驱动界面（DevTools 与控制台可直接用 window.__gd）
window.__gd = vm;