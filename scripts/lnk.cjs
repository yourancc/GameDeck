/**
 * 读 Windows 快捷方式（.lnk）的真实目标。
 * 主进程里用 Electron 的 shell.readShortcutLink；CLI 跑在纯 Node 下，走 PowerShell 的 WScript.Shell。
 */
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

function readShortcut(lnk) {
  if (!lnk || !fs.existsSync(lnk)) throw new Error('快捷方式不存在：' + lnk);
  const safe = String(lnk).replace(/'/g, "''");
  const ps = [
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
    "$ErrorActionPreference='Stop'",
    `$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${safe}')`,
    'Write-Output $s.TargetPath',
    'Write-Output $s.WorkingDirectory',
    'Write-Output $s.Arguments',
  ].join('; ');
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8', windowsHide: true,
  });
  const [target = '', cwd = '', args = ''] = out.split(/\r?\n/);
  return { target: target.trim(), cwd: cwd.trim(), args: args.trim() };
}

/** 从 lnk 文件名推游戏名：去掉 .lnk 和「- 快捷方式」尾巴 */
function nameFromLnk(lnk) {
  let base = path.basename(lnk).replace(/\.lnk$/i, '');
  base = base.replace(/\s*[-—_]\s*快捷方式$/i, '').replace(/\s*快捷方式$/i, '').trim();
  return base || path.basename(lnk, '.lnk');
}

module.exports = { readShortcut, nameFromLnk };