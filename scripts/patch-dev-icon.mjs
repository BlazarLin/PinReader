#!/usr/bin/env node
/**
 * Optional Windows dev-mode PE icon & metadata patcher for PinReader.
 *
 * Why this exists:
 * Windows Task Manager reads the embedded MAINICON and VersionInfo from the running `.exe`.
 * Packaged installs (`PinReader.exe`) automatically embed `build/icon.ico` via electron-builder,
 * whereas `npm run dev` executes `node_modules/electron/dist/electron.exe` with the default
 * Electron icon. Running `npm run patch:dev-icon` safely patches that local dev binary.
 *
 * Never exits non-zero on missing tools or locked files so it can never break `npm install`.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = resolve(__dirname, '..');

const PRODUCT_NAME = 'PinReader';
const FILE_DESCRIPTION = 'PinReader';
const ELECTRON_EXE = join(projectRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const ICON_PATH = join(projectRoot, 'build', 'icon.ico');

function logInfo(msg) {
  console.log(`[patch:dev-icon] ${msg}`);
}

function logWarn(msg) {
  console.warn(`[patch:dev-icon] ${msg}`);
}

function validateIco(iconBuf) {
  if (iconBuf.length < 22) {
    throw new Error('ICO buffer too small');
  }
  const reserved = iconBuf.readUInt16LE(0);
  const type = iconBuf.readUInt16LE(2);
  const count = iconBuf.readUInt16LE(4);
  if (reserved !== 0 || type !== 1 || count < 1) {
    throw new Error(`Invalid ICO header (reserved=${reserved}, type=${type}, count=${count})`);
  }
  return count;
}

async function checkFileWritable(filePath) {
  let handle;
  try {
    handle = await open(filePath, 'r+');
    return { ok: true };
  } catch (err) {
    return { ok: false, code: err?.code, message: err?.message ?? String(err) };
  } finally {
    if (handle) {
      await handle.close();
    }
  }
}

function tryPatchWithResedit(exePath, iconPath) {
  const require = createRequire(import.meta.url);
  let resedit;
  try {
    resedit = require('resedit');
  } catch {
    return { attempted: false };
  }

  const exeBuf = readFileSync(exePath);
  const iconBuf = readFileSync(iconPath);
  const frameCount = validateIco(iconBuf);

  const executable = resedit.NtExecutable.from(exeBuf, { ignoreCert: true });
  const res = resedit.NtExecutableResource.from(executable);

  // Update VersionInfo (ProductName / FileDescription)
  const viList = resedit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = viList.length > 0 ? viList[0] : resedit.Resource.VersionInfo.createEmpty();
  const languages = vi.getAllLanguagesForStringValues();
  const lang = languages.length > 0 ? languages[0] : { lang: 0x0409, codepage: 1200 };

  vi.setStringValues(lang, {
    ProductName: PRODUCT_NAME,
    FileDescription: FILE_DESCRIPTION,
    InternalName: PRODUCT_NAME,
    OriginalFilename: `${PRODUCT_NAME}.exe`
  });
  vi.outputToResourceEntries(res.entries);

  // Replace MAINICON group with build/icon.ico
  const existingGroups = resedit.Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = existingGroups.length > 0 ? existingGroups[0].id : 1;
  const groupLang = existingGroups.length > 0 ? existingGroups[0].lang : lang.lang;

  const iconFile = resedit.Data.IconFile.from(iconBuf);
  resedit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    groupId,
    groupLang,
    iconFile.icons.map((icon) => icon.data)
  );

  res.outputResource(executable);
  writeFileSync(exePath, Buffer.from(executable.generate()));

  return { attempted: true, tool: 'resedit', frameCount };
}

function findRceditBinary() {
  const candidates = [
    join(projectRoot, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe'),
    join(projectRoot, 'node_modules', 'rcedit', 'bin', 'rcedit.exe')
  ];

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const winCodeSignDir = join(localAppData, 'electron-builder', 'Cache', 'winCodeSign');
    if (existsSync(winCodeSignDir)) {
      try {
        for (const entry of readdirSync(winCodeSignDir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          candidates.push(join(winCodeSignDir, entry.name, 'rcedit-x64.exe'));
          candidates.push(join(winCodeSignDir, entry.name, 'rcedit.exe'));
        }
      } catch {
        // Ignore unreadable cache dirs
      }
    }
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function tryPatchWithRcedit(exePath, iconPath) {
  const rceditBin = findRceditBinary();
  if (!rceditBin) {
    return { attempted: false };
  }

  const iconBuf = readFileSync(iconPath);
  const frameCount = validateIco(iconBuf);

  execFileSync(
    rceditBin,
    [
      exePath,
      '--set-icon',
      iconPath,
      '--set-version-string',
      'ProductName',
      PRODUCT_NAME,
      '--set-version-string',
      'FileDescription',
      FILE_DESCRIPTION
    ],
    { stdio: 'pipe' }
  );

  return { attempted: true, tool: rceditBin, frameCount };
}

async function main() {
  if (process.platform !== 'win32') {
    logInfo('Non-Windows platform detected; skipping Windows dev icon patch.');
    return;
  }

  if (!existsSync(ICON_PATH)) {
    logWarn(`Icon not found at ${ICON_PATH}; skipping.`);
    return;
  }

  if (!existsSync(ELECTRON_EXE)) {
    logWarn(`Dev Electron executable not found at ${ELECTRON_EXE}; run "npm install" first.`);
    return;
  }

  const writable = await checkFileWritable(ELECTRON_EXE);
  if (!writable.ok) {
    if (writable.code === 'EBUSY' || writable.code === 'EPERM' || writable.code === 'EACCES') {
      logWarn(
        'node_modules/electron/dist/electron.exe 当前正在被占用（可能仍有 PinReader 开发窗口在运行）。'
      );
      logWarn(
        '请先关闭正在运行的 Electron 开发窗口后再重新执行 `npm run patch:dev-icon`，或直接安装使用打包后的 `PinReader.exe`。'
      );
      return;
    }
    logWarn(`无法打开 electron.exe 进行写入 (${writable.message})；已安全跳过。`);
    return;
  }

  try {
    let result = tryPatchWithResedit(ELECTRON_EXE, ICON_PATH);
    if (!result.attempted) {
      result = tryPatchWithRcedit(ELECTRON_EXE, ICON_PATH);
    }

    if (!result.attempted) {
      logWarn(
        '未找到可用的 PE 资源编辑工具（resedit / rcedit）；已安全跳过。打包版 `npm run package:win` 会自动嵌入 PinReader 图标。'
      );
      return;
    }

    logInfo(
      `已使用 ${result.tool} 将 build/icon.ico（${result.frameCount} 帧）与 ProductName/FileDescription="${PRODUCT_NAME}" 写入开发态 electron.exe。`
    );
    logInfo('下次运行 `npm run dev` 时，Windows 任务管理器将显示 PinReader 图标与名称。');
  } catch (err) {
    const code = err?.code;
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      logWarn(
        '写入 electron.exe 时文件被占用，请先关闭正在运行的 Electron 开发窗口后重试，或直接使用打包后的 PinReader.exe。'
      );
      return;
    }
    logWarn(`修补开发态图标时出现异常（已忽略，不影响安装与开发）：${err?.message ?? err}`);
  }
}

await main();
