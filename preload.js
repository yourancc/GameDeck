const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (ch, payload) => ipcRenderer.invoke(ch, payload);
const on = (ch, cb) => {
  const h = (_e, data) => cb(data);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('gamedeck', {
  lib: {
    get: () => invoke('lib:get'),
    add: (input) => invoke('game:add', input),
    update: (id, patch) => invoke('game:update', { id, patch }),
    // mode: 'uninstall'（优先跑卸载程序）| 'bin'（整目录进回收站）| 'lib'（只移出库）
    remove: (id, mode) => invoke('game:remove', { id, mode, deleteFiles: mode === 'bin' }),
  },
  game: {
    launch: (id) => invoke('game:launch', { id }),
    openFolder: (id) => invoke('game:openFolder', { id }),
    measure: (id) => invoke('game:measure', { id }),
    uninstaller: (id) => invoke('game:uninstaller', { id }),
    // 拖拽进来的 exe / 快捷方式 / 目录 / steam:// 链接，一次性入库
    dropPaths: (paths, urls) => invoke('game:drop', { paths, urls }),
    // Steam 链接单独入库（添加弹窗里手填 appid / 链接时用）
    dropUrls: (urls) => invoke('game:drop', { paths: [], urls }),
  },
  config: {
    get: () => invoke('config:get'),
    save: (cfg) => invoke('config:save', cfg),
    pickRoot: () => invoke('config:pickRoot'),
  },
  data: {
    info: () => invoke('data:info'),
    pick: () => invoke('data:pick'),
    move: (target) => invoke('data:move', target),
    reset: () => invoke('data:reset'),
    restart: () => invoke('data:restart'),
    open: () => invoke('data:open'),
  },
  meta: {
    fetch: (id, force) => invoke('meta:fetch', { id, force }),
    apply: (id, kind) => invoke('meta:apply', { id, kind }),
  },
  cover: {
    pick: (id) => invoke('cover:pick', { id }),
    fetch: (id) => invoke('cover:fetch', { id }),
    pickPath: (id, src) => invoke('cover:setPath', { id, src }),
  },
  file: {
    pickExe: () => invoke('file:pickExe'),
    pickImage: () => invoke('file:pickImage'),
    // Electron 32+ 起 File.path 被移除，拖拽文件要这么拿真实路径
    pathFor: (file) => {
      try { return webUtils.getPathForFile(file) || ''; } catch { return ''; }
    },
  },
  scan: {
    auto: () => invoke('scan:auto'),
    roots: () => invoke('scan:roots'),
    pick: () => invoke('scan:pick'),
    import: (items) => invoke('scan:import', { items }),
  },
  app: {
    openPath: (target) => invoke('app:openPath', { target }),
    notify: (title, body) => invoke('app:notify', { title, body }),
    quit: () => invoke('app:quit'),
  },
  win: {
    minimize: () => invoke('win:minimize'),
    maximize: () => invoke('win:maximize'),
    close: () => invoke('win:close'),
    hide: () => invoke('win:hide'),
  },
  onPlayStart: (cb) => on('play:start', cb),
  onPlayEnd: (cb) => on('play:end', cb),
  onPlayTick: (cb) => on('play:tick', cb),
  onLibChanged: (cb) => on('lib:changed', cb),
  onFocusSearch: (cb) => on('app:focus-search', cb),
  onWinState: (cb) => on('win:state', cb),
  platform: process.platform,
});