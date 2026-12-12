const vscode = require('vscode');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');

const DEFAULTS = {
  folder: '',
  packageManager: 'npm',
  typescript: true,
  tailwind: true,
  eslint: true,
  appRouter: true,
  srcDir: true,
  install: true,
  git: true,
  openAfter: true,
  templateFolders: true,
};


// Packages every Next.js project already has — kept out of My Packages so
// they are never uninstalled by mistake.
const CORE_PACKAGES = new Set([
  'next', 'react', 'react-dom', 'typescript', 'tailwindcss',
  '@tailwindcss/postcss', 'postcss', 'autoprefixer', 'eslint',
  'eslint-config-next', '@types/node', '@types/react', '@types/react-dom',
]);

const RUNNERS = {
  npm: { cmd: 'npx --yes create-next-app@latest', flag: '--use-npm' },
  pnpm: { cmd: 'pnpm dlx create-next-app@latest', flag: '--use-pnpm' },
  yarn: { cmd: 'yarn dlx create-next-app@latest', flag: '--use-yarn' },
  bun: { cmd: 'bunx create-next-app@latest', flag: '--use-bun' },
};

function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
}


const PACKAGE_NAME_RE = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

function readInstalled(projectDir) {
  const deps = readDeps(projectDir);
  if (!deps) return null;
  return Object.keys(deps).filter((name) =>
    fs.existsSync(path.join(projectDir, 'node_modules', name, 'package.json')));
}

function readDeps(projectDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
    return { ...pkg.dependencies, ...pkg.devDependencies };
  } catch {
    return null;
  }
}

function readPkgDeps(projectDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
    return { deps: pkg.dependencies || {}, devDeps: pkg.devDependencies || {} };
  } catch {
    return null;
  }
}

function detectPackageManager(projectDir) {
  if (fs.existsSync(path.join(projectDir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(projectDir, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(projectDir, 'bun.lockb')) || fs.existsSync(path.join(projectDir, 'bun.lock'))) return 'bun';
  return 'npm';
}

function installCommand(pm, names, dev) {
  const list = Array.isArray(names) ? names.join(' ') : names;
  if (pm === 'pnpm') return `pnpm add ${dev ? '-D ' : ''}${list}`;
  if (pm === 'yarn') return `yarn add ${dev ? '-D ' : ''}${list}`;
  if (pm === 'bun') return `bun add ${dev ? '-d ' : ''}${list}`;
  return `npm install ${dev ? '--save-dev ' : ''}${list}`;
}

function uninstallCommand(pm, names) {
  const list = Array.isArray(names) ? names.join(' ') : names;
  if (pm === 'pnpm') return `pnpm remove ${list}`;
  if (pm === 'yarn') return `yarn remove ${list}`;
  if (pm === 'bun') return `bun remove ${list}`;
  return `npm uninstall ${list}`;
}

function searchNpm(query) {
  return new Promise((resolve, reject) => {
    const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=15`;
    https.get(url, { headers: { accept: 'application/json' } }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          resolve((data.objects || []).map((o) => ({
            name: o.package.name,
            version: o.package.version,
            description: o.package.description || '',
          })));
        } catch (err) { reject(err); }
      });
    }).on('error', reject);
  });
}

function makeTemplateFolders(target, srcDir) {
  const base = srcDir ? path.join(target, 'src') : target;
  fs.mkdirSync(path.join(base, 'components'), { recursive: true });
  fs.mkdirSync(path.join(base, 'lib'), { recursive: true });
  const envFile = path.join(target, '.env.local');
  if (!fs.existsSync(envFile)) fs.writeFileSync(envFile, '');
}

class CreatorViewProvider {
  constructor(context) {
    this.context = context;
    this.view = null;
    this.child = null;
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = getHtml(view.webview);
    view.webview.onDidReceiveMessage((msg) => this.onMessage(msg));
    view.onDidDispose(() => {
      this.view = null;
    });
  }

  post(msg) {
    if (this.view) this.view.webview.postMessage(msg);
  }

  currentProject() {
    const ws = vscode.workspace.workspaceFolders;
    if (ws && ws.length) {
      const withPkg = ws.find((f) => fs.existsSync(path.join(f.uri.fsPath, 'package.json')));
      if (withPkg) return withPkg.uri.fsPath;
    }
    const last = this.context.globalState.get('nextjsCreator.lastProject', '');
    if (last && fs.existsSync(path.join(last, 'package.json'))) return last;
    return ws && ws.length ? ws[0].uri.fsPath : (last || '');
  }

  settings() {
    const saved = this.context.globalState.get('nextjsCreator.settings', {});
    const merged = { ...DEFAULTS, ...saved };
    if (!merged.folder || !fs.existsSync(merged.folder)) {
      const ws = vscode.workspace.workspaceFolders;
      merged.folder = ws && ws.length ? path.dirname(ws[0].uri.fsPath) : os.homedir();
    }
    return merged;
  }

  async onMessage(msg) {
    if (msg.type === 'ready') {
      this.post({ type: 'init', settings: this.settings(), lastProject: this.currentProject() });
    } else if (msg.type === 'browse') {
      const picked = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        openLabel: 'Create project here',
        defaultUri: vscode.Uri.file(this.settings().folder),
      });
      if (picked && picked.length) {
        this.post({ type: 'folder', folder: picked[0].fsPath });
      }
    } else if (msg.type === 'browseProject') {
      const picked = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        openLabel: 'Use this project',
      });
      if (picked && picked.length) {
        this.post({ type: 'projectFolder', folder: picked[0].fsPath });
      }
    } else if (msg.type === 'searchPackages') {
      await this.searchPackages(msg.query, msg.project, msg.seq);
    } else if (msg.type === 'installPackage') {
      await this.installPackage(msg.project, msg.names || msg.name, msg.dev, msg.items);
    } else if (msg.type === 'uninstallPackage') {
      await this.uninstallPackage(msg.project, msg.name);
    } else if (msg.type === 'getMyPackages') {
      await this.syncMyPackages(msg.project);
    } else if (msg.type === 'removeMyPackage') {
      await this.removeMyPackage(msg.name, msg.project);
    } else if (msg.type === 'create') {
      await this.create(msg.options);
    } else if (msg.type === 'cancel') {
      this.cancel();
    }
  }

  cancel() {
    if (!this.child) return;
    const pid = this.child.pid;
    if (process.platform === 'win32' && pid) {
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => {});
    } else {
      this.child.kill('SIGTERM');
    }
    this.post({ type: 'log', text: '\nCancelled.\n' });
    this.post({ type: 'pkgLog', text: '\nCancelled.\n' });
  }


  async searchPackages(query, project, seq) {
    const q = String(query || '').trim();
    if (q.length < 2) {
      this.post({ type: 'packageResults', seq, results: [] });
      return;
    }
    try {
      const results = await searchNpm(q);
      const installed = project ? readInstalled(String(project)) : null;
      for (const r of results) r.installed = !!(installed && installed.includes(r.name));
      this.post({ type: 'packageResults', seq, results });
    } catch {
      this.post({ type: 'packageResults', seq, results: [], error: 'Search failed — check your internet connection.' });
    }
  }

  async installPackage(project, name, dev, items) {
    if (this.child) {
      this.post({ type: 'pkgError', text: 'Something is already running. Wait for it to finish.' });
      return;
    }
    const projectDir = String(project || '').trim();
    const names = (Array.isArray(name) ? name : [name]).map((n) => String(n || '').trim()).filter(Boolean);
    const pkgName = names.join(', ');
    if (!names.length || names.some((n) => !PACKAGE_NAME_RE.test(n))) {
      this.post({ type: 'pkgError', text: 'Invalid package name.' });
      return;
    }
    if (!projectDir || !readDeps(projectDir)) {
      this.post({ type: 'pkgError', text: 'Pick a project folder that contains a package.json.' });
      return;
    }
    const pm = detectPackageManager(projectDir);
    let command = installCommand(pm, names, !!dev);
    let remember = names.map((n) => ({ name: n, dev: !!dev }));
    if (Array.isArray(items) && items.length) {
      const clean = items.filter((i) => i && PACKAGE_NAME_RE.test(String(i.name || '')));
      if (clean.length) {
        const normal = clean.filter((i) => !i.dev).map((i) => i.name);
        const devs = clean.filter((i) => i.dev).map((i) => i.name);
        command = [
          normal.length ? installCommand(pm, normal, false) : '',
          devs.length ? installCommand(pm, devs, true) : '',
        ].filter(Boolean).join(' && ');
        remember = clean.map((i) => ({ name: i.name, dev: !!i.dev }));
      }
    }
    await this.context.globalState.update('nextjsCreator.lastProject', projectDir);
    this.post({ type: 'pkgStarted', name: pkgName, text: `> ${command}\n(in ${projectDir})\n\n` });

    const child = spawn(command, {
      cwd: projectDir,
      shell: true,
      env: { ...process.env, CI: 'true', FORCE_COLOR: '0' },
    });
    this.child = child;
    const onData = (data) => this.post({ type: 'pkgLog', text: stripAnsi(data.toString()) });
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => {
      this.child = null;
      this.post({ type: 'pkgError', text: `Could not start: ${err.message}` });
    });
    child.on('close', (code) => {
      this.child = null;
      if (code === 0) {
        this.rememberPackages(remember);
        this.post({ type: 'pkgDone', name: pkgName, text: `\nInstalled ${pkgName}.\n` });
      } else {
        this.post({ type: 'pkgError', text: `Install failed (exit code ${code}). Check the log above.` });
      }
    });
  }

  async uninstallPackage(project, name) {
    if (this.child) {
      this.post({ type: 'pkgError', text: 'Something is already running. Wait for it to finish.' });
      return;
    }
    const projectDir = String(project || '').trim();
    const pkgName = String(name || '').trim();
    if (!PACKAGE_NAME_RE.test(pkgName)) {
      this.post({ type: 'pkgError', text: 'Invalid package name.' });
      return;
    }
    const installed = projectDir ? readInstalled(projectDir) : null;
    if (!installed || !installed.includes(pkgName)) {
      this.post({ type: 'pkgError', text: `${pkgName} is not installed in this project.` });
      return;
    }
    const choice = await vscode.window.showWarningMessage(
      `Uninstall ${pkgName} from this project?`,
      { modal: true },
      'Uninstall'
    );
    if (choice !== 'Uninstall') return;
    const pm = detectPackageManager(projectDir);
    const command = uninstallCommand(pm, [pkgName]);
    this.post({ type: 'pkgStarted', name: pkgName, action: 'uninstall', text: `> ${command}\n(in ${projectDir})\n\n` });
    const child = spawn(command, {
      cwd: projectDir,
      shell: true,
      env: { ...process.env, CI: 'true', FORCE_COLOR: '0' },
    });
    this.child = child;
    const onData = (data) => this.post({ type: 'pkgLog', text: stripAnsi(data.toString()) });
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => {
      this.child = null;
      this.post({ type: 'pkgError', text: `Could not start: ${err.message}` });
    });
    child.on('close', (code) => {
      this.child = null;
      if (code === 0) {
        this.post({ type: 'pkgDone', name: pkgName, action: 'uninstall', text: `\nUninstalled ${pkgName}.\n` });
      } else {
        this.post({ type: 'pkgError', text: `Uninstall failed (exit code ${code}). Check the log above.` });
      }
    });
  }

  savedMyPackages() {
    const list = this.context.globalState.get('nextjsCreator.myPackages', []);
    return Array.isArray(list) ? list.filter((i) => i && i.name) : [];
  }

  async rememberPackages(items) {
    const list = this.savedMyPackages();
    const removed = new Set(this.context.globalState.get('nextjsCreator.myPackagesRemoved', []));
    for (const item of items) {
      if (CORE_PACKAGES.has(item.name)) continue;
      removed.delete(item.name);
      const found = list.find((i) => i.name === item.name);
      if (found) found.dev = !!item.dev;
      else list.push({ name: item.name, dev: !!item.dev });
    }
    await this.context.globalState.update('nextjsCreator.myPackages', list);
    await this.context.globalState.update('nextjsCreator.myPackagesRemoved', [...removed]);
  }

  async syncMyPackages(project) {
    const projectDir = String(project || '').trim();
    const pkg = projectDir ? readPkgDeps(projectDir) : null;
    if (pkg) {
      const removed = new Set(this.context.globalState.get('nextjsCreator.myPackagesRemoved', []));
      const fromProject = [
        ...Object.keys(pkg.deps).map((name) => ({ name, dev: false })),
        ...Object.keys(pkg.devDeps).map((name) => ({ name, dev: true })),
      ].filter((i) => !CORE_PACKAGES.has(i.name) && !removed.has(i.name));
      if (fromProject.length) await this.rememberPackages(fromProject);
    }
    const installed = projectDir ? readInstalled(projectDir) : null;
    const packages = this.savedMyPackages()
      .map((i) => ({ name: i.name, dev: !!i.dev, installed: !!(installed && installed.includes(i.name)) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    this.post({ type: 'myPackages', packages });
  }

  async removeMyPackage(name, project) {
    const pkgName = String(name || '').trim();
    if (!pkgName) return;
    const list = this.savedMyPackages().filter((i) => i.name !== pkgName);
    const removed = new Set(this.context.globalState.get('nextjsCreator.myPackagesRemoved', []));
    removed.add(pkgName);
    await this.context.globalState.update('nextjsCreator.myPackages', list);
    await this.context.globalState.update('nextjsCreator.myPackagesRemoved', [...removed]);
    await this.syncMyPackages(project);
  }

  async create(options) {
    if (this.child) {
      this.post({ type: 'error', busy: true, text: 'A project is already being created. Wait for it to finish.' });
      return;
    }

    const name = String(options.name || '').trim().toLowerCase();
    const folder = String(options.folder || '').trim();
    const pm = RUNNERS[options.packageManager] ? options.packageManager : 'npm';

    if (!/^[a-z0-9][a-z0-9-_]*$/.test(name)) {
      this.post({ type: 'error', text: 'Project name: use lowercase letters, numbers, "-" or "_" only.' });
      return;
    }
    if (!folder || !fs.existsSync(folder)) {
      this.post({ type: 'error', text: 'Pick a folder that exists.' });
      return;
    }
    const target = path.join(folder, name);
    if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
      this.post({ type: 'error', text: `"${name}" already exists in that folder and is not empty.` });
      return;
    }

    const flags = [
      options.typescript ? '--typescript' : '--javascript',
      options.tailwind ? '--tailwind' : '--no-tailwind',
      options.eslint ? '--eslint' : '--no-eslint',
      options.appRouter ? '--app' : '--no-app',
      options.srcDir ? '--src-dir' : '--no-src-dir',
      '--import-alias "@/*"',
      RUNNERS[pm].flag,
      options.install ? '' : '--skip-install',
      options.git ? '' : '--disable-git',
      '--yes',
    ].filter(Boolean);

    const command = `${RUNNERS[pm].cmd} ${name} ${flags.join(' ')}`;

    await this.context.globalState.update('nextjsCreator.settings', {
      folder,
      packageManager: pm,
      typescript: !!options.typescript,
      tailwind: !!options.tailwind,
      eslint: !!options.eslint,
      appRouter: !!options.appRouter,
      srcDir: !!options.srcDir,
      install: !!options.install,
      git: !!options.git,
      openAfter: !!options.openAfter,
      templateFolders: !!options.templateFolders,
    });

    this.post({ type: 'started', text: `> ${command}\n(in ${folder})\n\n` });

    let sawSuccess = false;
    const child = spawn(command, {
      cwd: folder,
      shell: true,
      env: { ...process.env, CI: 'true', FORCE_COLOR: '0' },
    });
    this.child = child;

    const onData = (data) => {
      const text = stripAnsi(data.toString());
      if (text.includes('Success! Created')) sawSuccess = true;
      this.post({ type: 'log', text });
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);

    child.on('error', (err) => {
      this.child = null;
      this.post({ type: 'error', text: `Could not start: ${err.message}. Is Node.js installed and in PATH?` });
    });

    child.on('close', async (code) => {
      this.child = null;
      const created = fs.existsSync(path.join(target, 'package.json'));
      if (created && (code === 0 || sawSuccess)) {
        if (options.templateFolders) {
          try {
            makeTemplateFolders(target, !!options.srcDir);
            this.post({ type: 'log', text: `Template folders ready: ${options.srcDir ? 'src/components, src/lib' : 'components, lib'} and .env.local\n` });
          } catch (err) {
            this.post({ type: 'log', text: `Could not create template folders: ${err.message}\n` });
          }
        }
        await this.context.globalState.update('nextjsCreator.lastProject', target);
        this.post({ type: 'done', text: `\nDone — "${name}" is ready at ${target}\n`, project: target });
        if (options.openAfter) {
          await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target), {
            forceNewWindow: true,
          });
        }
      } else {
        this.post({
          type: 'error',
          text: `Failed (exit code ${code}). Check the log above — common causes: no internet, or the package manager (${pm}) is not installed.`,
        });
      }
    });
  }
}

function getHtml(webview) {
  const nonce = Math.random().toString(36).slice(2);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  * { box-sizing: border-box; }
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 12px; }
  h2 { font-size: 14px; margin: 0 0 2px; }
  .sub { color: var(--vscode-descriptionForeground); font-size: 11px; margin-bottom: 14px; }
  label.field { display: block; font-size: 11px; font-weight: 600; margin: 12px 0 4px; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); }
  input[type="text"], select {
    width: 100%; padding: 6px 8px; border: 1px solid var(--vscode-input-border, transparent);
    background: var(--vscode-input-background); color: var(--vscode-input-foreground); border-radius: 4px; outline: none;
  }
  input[type="text"]:focus, select:focus { border-color: var(--vscode-focusBorder); }
  .row { display: flex; gap: 6px; }
  .row input { flex: 1; min-width: 0; }
  button {
    border: none; border-radius: 4px; padding: 6px 12px; cursor: pointer;
    background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground);
  }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .presets { display: flex; gap: 6px; }
  .presets button { flex: 1; padding: 6px 2px; font-size: 11px; }
  .presets button.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .toggles { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; margin-top: 4px; }
  .toggles label { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
  #create {
    width: 100%; margin-top: 16px; padding: 9px; font-size: 13px; font-weight: 600;
    background: var(--vscode-button-background); color: var(--vscode-button-foreground);
  }
  #create:hover { background: var(--vscode-button-hoverBackground); }
  #create:disabled { opacity: .5; cursor: default; }
  #cancel { width: 100%; margin-top: 6px; display: none; }
  #status { margin-top: 10px; font-size: 12px; min-height: 16px; }
  #status.error { color: var(--vscode-errorForeground); }
  #status.ok { color: var(--vscode-testing-iconPassed, #3fb950); }
  .tabs { display: flex; gap: 6px; margin-bottom: 12px; }
  .tabs button { flex: 1; padding: 7px 2px; font-size: 12px; font-weight: 600; }
  .tabs button.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .pkg { display: flex; gap: 8px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--vscode-panel-border, rgba(127,127,127,.25)); }
  .pkg .info { flex: 1; min-width: 0; }
  .pkg .pname { font-weight: 600; font-size: 12px; word-break: break-all; }
  .pkg .pver { color: var(--vscode-descriptionForeground); font-weight: 400; }
  .pkg .pdesc { color: var(--vscode-descriptionForeground); font-size: 11px; margin-top: 2px; }
  .pkg button { flex-shrink: 0; font-size: 11px; padding: 4px 10px; }
  .pkg button:disabled { opacity: .55; cursor: default; }
  #pkgStatus { margin-top: 10px; font-size: 12px; min-height: 16px; }
  #pkgStatus.error { color: var(--vscode-errorForeground); }
  #pkgStatus.ok { color: var(--vscode-testing-iconPassed, #3fb950); }
  #pkgLog {
    margin-top: 8px; padding: 8px; height: 150px; overflow-y: auto; white-space: pre-wrap; word-break: break-all;
    font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; line-height: 1.45;
    background: var(--vscode-textCodeBlock-background, rgba(127,127,127,.12)); border-radius: 4px; display: none;
  }
  #pkgCancel { width: 100%; margin-top: 6px; display: none; }
  #installSelected { width: 100%; margin-top: 10px; padding: 9px; font-size: 13px; font-weight: 600; background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  #installSelected:disabled { opacity: .5; cursor: default; }
  .divider { text-align: center; color: var(--vscode-descriptionForeground); font-size: 11px; margin: 16px 0 4px; }
  .pkg input[type="checkbox"] { margin-top: 3px; flex-shrink: 0; }
  .pkg .removeBtn { padding: 4px 7px; font-size: 12px; opacity: .7; }
  .pkg .removeBtn:hover { opacity: 1; }
  .pkgSection { width: 100%; text-align: left; margin-top: 8px; padding: 7px 8px; font-size: 12px; font-weight: 600; }
  #log {
    margin-top: 8px; padding: 8px; height: 180px; overflow-y: auto; white-space: pre-wrap; word-break: break-all;
    font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; line-height: 1.45;
    background: var(--vscode-textCodeBlock-background, rgba(127,127,127,.12)); border-radius: 4px; display: none;
  }
</style>
</head>
<body>
  <div class="tabs">
    <button type="button" id="tabCreate" class="active">Create</button>
    <button type="button" id="tabPackages">Packages</button>
  </div>

  <div id="sectionCreate">
  <h2>New Next.js Project</h2>
  <div class="sub">Pick options, click Create — no terminal questions.</div>

  <label class="field" for="name">Project name</label>
  <input type="text" id="name" placeholder="my-app" spellcheck="false">

  <label class="field" for="folder">Location</label>
  <div class="row">
    <input type="text" id="folder" spellcheck="false">
    <button id="browse" type="button">Browse</button>
  </div>

  <label class="field">Preset</label>
  <div class="presets">
    <button type="button" data-preset="default" class="active">My Default</button>
    <button type="button" data-preset="minimal">Minimal</button>
    <button type="button" data-preset="javascript">JavaScript</button>
  </div>

  <label class="field">Options</label>
  <div class="toggles">
    <label><input type="checkbox" id="typescript"> TypeScript</label>
    <label><input type="checkbox" id="tailwind"> Tailwind CSS</label>
    <label><input type="checkbox" id="eslint"> ESLint</label>
    <label><input type="checkbox" id="appRouter"> App Router</label>
    <label><input type="checkbox" id="srcDir"> src/ folder</label>
    <label><input type="checkbox" id="install"> Install packages</label>
    <label><input type="checkbox" id="git"> Git init</label>
    <label><input type="checkbox" id="openAfter"> Open after create</label>
    <label><input type="checkbox" id="templateFolders"> Template folders</label>
  </div>

  <label class="field" for="packageManager">Package manager</label>
  <select id="packageManager">
    <option value="npm">npm</option>
    <option value="pnpm">pnpm</option>
    <option value="yarn">yarn</option>
    <option value="bun">bun</option>
  </select>

  <button id="create" type="button">Create Project</button>
  <button id="cancel" type="button">Cancel</button>
  <div id="status"></div>
  <div id="log"></div>
  </div>

  <div id="sectionPackages" style="display:none">
  <h2>Install Packages</h2>
  <div class="sub">Packages you install are saved here — next project, one click to install again.</div>

  <label class="field" for="project">Project</label>
  <div class="row">
    <input type="text" id="project" spellcheck="false" placeholder="Project folder">
    <button id="browseProject" type="button">Browse</button>
  </div>

  <label class="field">My Packages</label>
  <div id="myPackages"></div>

  <div class="divider">or search npm</div>
  <label class="field" for="pkgSearch">Search npm</label>
  <input type="text" id="pkgSearch" placeholder="lucide-react" spellcheck="false">
  <div class="toggles" style="grid-template-columns:1fr">
    <label><input type="checkbox" id="devDep"> Install as devDependency</label>
  </div>

  <div id="pkgResults"></div>
  <div id="pkgStatus"></div>
  <button id="pkgCancel" type="button">Cancel</button>
  <div id="pkgLog"></div>
  </div>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  const toggles = ['typescript','tailwind','eslint','appRouter','srcDir','install','git','openAfter','templateFolders'];
  const presets = {
    default:    { typescript:true,  tailwind:true,  eslint:true,  appRouter:true, srcDir:true },
    minimal:    { typescript:true,  tailwind:false, eslint:false, appRouter:true, srcDir:false },
    javascript: { typescript:false, tailwind:true,  eslint:true,  appRouter:true, srcDir:true },
  };

  function setPreset(name) {
    document.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('active', b.dataset.preset === name));
    const p = presets[name];
    if (p) Object.keys(p).forEach(k => { $(k).checked = p[k]; });
  }
  document.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => setPreset(b.dataset.preset)));
  toggles.forEach(id => $(id).addEventListener('change', () =>
    document.querySelectorAll('[data-preset]').forEach(b => b.classList.remove('active'))));

  $('browse').addEventListener('click', () => vscode.postMessage({ type: 'browse' }));
  $('cancel').addEventListener('click', () => vscode.postMessage({ type: 'cancel' }));
  $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('create').click(); });

  $('create').addEventListener('click', () => {
    if ($('create').disabled) return;
    setBusy(true);
    const options = { name: $('name').value, folder: $('folder').value, packageManager: $('packageManager').value };
    toggles.forEach(id => { options[id] = $(id).checked; });
    vscode.postMessage({ type: 'create', options });
  });

  function setBusy(busy) {
    $('create').disabled = busy;
    $('create').textContent = busy ? 'Creating...' : 'Create Project';
    $('cancel').style.display = busy ? 'block' : 'none';
  }
  function setStatus(text, cls) { $('status').textContent = text; $('status').className = cls || ''; }

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.type === 'init') {
      const s = msg.settings;
      $('folder').value = s.folder || '';
      $('packageManager').value = s.packageManager || 'npm';
      toggles.forEach(id => { $(id).checked = !!s[id]; });
      if (msg.lastProject) $('project').value = msg.lastProject;
      refreshMyPackages();
      $('name').focus();
    } else if (msg.type === 'folder') {
      $('folder').value = msg.folder;
    } else if (msg.type === 'started') {
      setBusy(true); setStatus('Creating project...', '');
      $('log').style.display = 'block'; $('log').textContent = msg.text;
    } else if (msg.type === 'log') {
      $('log').textContent += msg.text; $('log').scrollTop = $('log').scrollHeight;
    } else if (msg.type === 'projectFolder') {
      $('project').value = msg.folder;
      refreshMyPackages();
      runSearch();
    } else if (msg.type === 'myPackages') {
      myPackages = msg.packages || [];
      renderMyPackages();
    } else if (msg.type === 'packageResults') {
      if (msg.seq !== searchSeq) return;
      if (msg.error) setPkgStatus(msg.error, 'error');
      renderResults(msg.results || []);
    } else if (msg.type === 'pkgStarted') {
      installing = msg.name;
      setPkgStatus((msg.action === 'uninstall' ? 'Uninstalling ' : 'Installing ') + msg.name + '...', '');
      $('pkgCancel').style.display = 'block';
      $('pkgLog').style.display = 'block';
      $('pkgLog').textContent = msg.text;
      renderMyPackages();
      runSearch();
    } else if (msg.type === 'pkgLog') {
      $('pkgLog').textContent += msg.text;
      $('pkgLog').scrollTop = $('pkgLog').scrollHeight;
    } else if (msg.type === 'pkgDone') {
      installing = null;
      $('pkgCancel').style.display = 'none';
      setPkgStatus(msg.name + (msg.action === 'uninstall' ? ' uninstalled.' : ' installed.'), 'ok');
      $('pkgLog').textContent += msg.text;
      $('pkgLog').scrollTop = $('pkgLog').scrollHeight;
      refreshMyPackages();
      runSearch();
    } else if (msg.type === 'pkgError') {
      installing = null;
      $('pkgCancel').style.display = 'none';
      setPkgStatus(msg.text, 'error');
      renderMyPackages();
      refreshMyPackages();
      runSearch();
    } else if (msg.type === 'done') {
      setBusy(false); setStatus('Project created.', 'ok');
      if (msg.project) $('project').value = msg.project;
      $('log').textContent += msg.text; $('log').scrollTop = $('log').scrollHeight;
    } else if (msg.type === 'error') {
      if (!msg.busy) setBusy(false);
      setStatus(msg.text, 'error');
    }
  });


  // Tabs
  function showTab(which) {
    $('tabCreate').classList.toggle('active', which === 'create');
    $('tabPackages').classList.toggle('active', which === 'packages');
    $('sectionCreate').style.display = which === 'create' ? 'block' : 'none';
    $('sectionPackages').style.display = which === 'packages' ? 'block' : 'none';
    if (which === 'packages') $('pkgSearch').focus();
  }
  $('tabCreate').addEventListener('click', () => showTab('create'));
  $('tabPackages').addEventListener('click', () => showTab('packages'));

  // Packages
  let searchSeq = 0;
  let searchTimer = null;
  let installing = null;

  function runSearch() {
    const q = $('pkgSearch').value.trim();
    if (q.length < 2) { $('pkgResults').textContent = ''; return; }
    searchSeq += 1;
    vscode.postMessage({ type: 'searchPackages', query: q, project: $('project').value, seq: searchSeq });
  }
  $('pkgSearch').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 400);
  });
  $('browseProject').addEventListener('click', () => vscode.postMessage({ type: 'browseProject' }));
  $('project').addEventListener('change', () => { refreshMyPackages(); runSearch(); });
  $('pkgCancel').addEventListener('click', () => vscode.postMessage({ type: 'cancel' }));

  function setPkgStatus(text, cls) { $('pkgStatus').textContent = text; $('pkgStatus').className = cls || ''; }

  function renderResults(results) {
    const box = $('pkgResults');
    box.textContent = '';
    if (!results.length) {
      const empty = document.createElement('div');
      empty.className = 'sub';
      empty.textContent = 'No packages found.';
      box.appendChild(empty);
      return;
    }
    results.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'pkg';
      const info = document.createElement('div');
      info.className = 'info';
      const nameLine = document.createElement('div');
      nameLine.className = 'pname';
      nameLine.textContent = r.name + ' ';
      const ver = document.createElement('span');
      ver.className = 'pver';
      ver.textContent = 'v' + r.version;
      nameLine.appendChild(ver);
      const desc = document.createElement('div');
      desc.className = 'pdesc';
      desc.textContent = r.description || '';
      info.appendChild(nameLine);
      info.appendChild(desc);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.pkg = r.name;
      if (r.installed) {
        btn.textContent = installing === r.name ? 'Uninstalling...' : 'Uninstall';
        btn.disabled = !!installing;
        btn.addEventListener('click', () => {
          vscode.postMessage({ type: 'uninstallPackage', project: $('project').value, name: r.name });
        });
      } else if (installing === r.name) {
        btn.textContent = 'Installing...';
        btn.disabled = true;
      } else {
        btn.textContent = 'Install';
        btn.disabled = !!installing;
        btn.addEventListener('click', () => {
          vscode.postMessage({ type: 'installPackage', project: $('project').value, name: r.name, dev: $('devDep').checked });
        });
      }
      row.appendChild(info);
      row.appendChild(btn);
      box.appendChild(row);
    });
  }


  // My Packages: everything the user has installed before, saved in
  // VS Code and merged with the current project's package.json.
  let myPackages = [];
  const selected = new Set();
  const sectionOpen = { deps: true, devDeps: false };

  function refreshMyPackages() {
    vscode.postMessage({ type: 'getMyPackages', project: $('project').value });
  }
  function renderMyPackages() {
    const box = $('myPackages');
    box.textContent = '';
    if (!myPackages.length) {
      const empty = document.createElement('div');
      empty.className = 'sub';
      empty.textContent = 'Nothing saved yet. Search below and install a package — it will be saved here for your next project.';
      box.appendChild(empty);
      return;
    }
    const renderRow = (p) => {
      const row = document.createElement('div');
      row.className = 'pkg';
      const info = document.createElement('div');
      info.className = 'info';
      const nameLine = document.createElement('div');
      nameLine.className = 'pname';
      nameLine.textContent = p.name;
      info.appendChild(nameLine);
      const btn = document.createElement('button');
      btn.type = 'button';
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'removeBtn';
      removeBtn.textContent = '\u00d7';
      removeBtn.title = 'Remove from My Packages';
      removeBtn.disabled = !!installing;
      removeBtn.addEventListener('click', () => {
        selected.delete(p.name);
        vscode.postMessage({ type: 'removeMyPackage', name: p.name, project: $('project').value });
      });
      if (p.installed) {
        selected.delete(p.name);
        btn.textContent = installing === p.name ? 'Uninstalling...' : 'Uninstall';
        btn.disabled = !!installing;
        btn.addEventListener('click', () => {
          vscode.postMessage({ type: 'uninstallPackage', project: $('project').value, name: p.name });
        });
        row.appendChild(info);
        row.appendChild(btn);
        row.appendChild(removeBtn);
      } else {
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = selected.has(p.name);
        check.disabled = !!installing;
        check.addEventListener('change', () => {
          if (check.checked) selected.add(p.name); else selected.delete(p.name);
          renderMyPackages();
        });
        btn.textContent = installing && installing.includes(p.name) ? 'Installing...' : 'Install';
        btn.disabled = !!installing;
        btn.addEventListener('click', () => {
          vscode.postMessage({ type: 'installPackage', project: $('project').value, names: [p.name], dev: !!p.dev });
        });
        row.appendChild(check);
        row.appendChild(info);
        row.appendChild(btn);
        row.appendChild(removeBtn);
      }
      box.appendChild(row);
    };
    const sections = [
      { key: 'deps', title: 'Dependencies', items: myPackages.filter((p) => !p.dev) },
      { key: 'devDeps', title: 'DevDependencies', items: myPackages.filter((p) => p.dev) },
    ];
    sections.forEach((section) => {
      const header = document.createElement('button');
      header.type = 'button';
      header.className = 'pkgSection';
      header.textContent = (sectionOpen[section.key] ? '\u25be ' : '\u25b8 ') + section.title + ' (' + section.items.length + ')';
      header.addEventListener('click', () => {
        sectionOpen[section.key] = !sectionOpen[section.key];
        renderMyPackages();
      });
      box.appendChild(header);
      if (sectionOpen[section.key]) section.items.forEach(renderRow);
    });
    const selBtn = document.createElement('button');
    selBtn.type = 'button';
    selBtn.id = 'installSelected';
    selBtn.textContent = 'Install Selected (' + selected.size + ')';
    selBtn.disabled = !selected.size || !!installing;
    selBtn.addEventListener('click', () => {
      const items = myPackages.filter((p) => selected.has(p.name)).map((p) => ({ name: p.name, dev: !!p.dev }));
      vscode.postMessage({ type: 'installPackage', project: $('project').value, names: items.map((i) => i.name), items });
      selected.clear();
    });
    box.appendChild(selBtn);
  }

  vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
}

function activate(context) {
  const provider = new CreatorViewProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('nextjsCreator.create', provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('nextjsCreator.open', () =>
      vscode.commands.executeCommand('workbench.view.extension.nextjsCreator')
    ),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      provider.post({ type: 'projectFolder', folder: provider.currentProject() });
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
