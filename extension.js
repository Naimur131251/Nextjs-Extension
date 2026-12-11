const vscode = require('vscode');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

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
};

const RUNNERS = {
  npm: { cmd: 'npx --yes create-next-app@latest', flag: '--use-npm' },
  pnpm: { cmd: 'pnpm dlx create-next-app@latest', flag: '--use-pnpm' },
  yarn: { cmd: 'yarn dlx create-next-app@latest', flag: '--use-yarn' },
  bun: { cmd: 'bunx create-next-app@latest', flag: '--use-bun' },
};

function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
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
      this.post({ type: 'init', settings: this.settings() });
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
  }

  async create(options) {
    if (this.child) {
      this.post({ type: 'error', text: 'A project is already being created. Wait for it to finish.' });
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
        this.post({ type: 'done', text: `\nDone — "${name}" is ready at ${target}\n` });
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
  #log {
    margin-top: 8px; padding: 8px; height: 180px; overflow-y: auto; white-space: pre-wrap; word-break: break-all;
    font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; line-height: 1.45;
    background: var(--vscode-textCodeBlock-background, rgba(127,127,127,.12)); border-radius: 4px; display: none;
  }
</style>
</head>
<body>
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

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  const toggles = ['typescript','tailwind','eslint','appRouter','srcDir','install','git','openAfter'];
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
      $('name').focus();
    } else if (msg.type === 'folder') {
      $('folder').value = msg.folder;
    } else if (msg.type === 'started') {
      setBusy(true); setStatus('Creating project...', '');
      $('log').style.display = 'block'; $('log').textContent = msg.text;
    } else if (msg.type === 'log') {
      $('log').textContent += msg.text; $('log').scrollTop = $('log').scrollHeight;
    } else if (msg.type === 'done') {
      setBusy(false); setStatus('Project created.', 'ok');
      $('log').textContent += msg.text; $('log').scrollTop = $('log').scrollHeight;
    } else if (msg.type === 'error') {
      setBusy(false); setStatus(msg.text, 'error');
    }
  });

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
    )
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
