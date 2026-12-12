<div align="center">

<img src="media/icon.png" alt="Next.js Project Creator" width="110" />

# Next.js Project Creator

**Create a Next.js project in seconds — from a simple sidebar UI, with zero terminal questions.**

[![Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/naimur-rahman.nextjs-fast-creator?label=Marketplace&color=000000)](https://marketplace.visualstudio.com/items?itemName=naimur-rahman.nextjs-fast-creator)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/naimur-rahman.nextjs-fast-creator?label=Installs&color=000000)](https://marketplace.visualstudio.com/items?itemName=naimur-rahman.nextjs-fast-creator)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-Nextjs--Extension-black?logo=github)](https://github.com/Naimur131251/Nextjs-Extension)

[Install from Marketplace](https://marketplace.visualstudio.com/items?itemName=naimur-rahman.nextjs-fast-creator) · [Report an issue](https://github.com/Naimur131251/Nextjs-Extension/issues) · [Changelog](CHANGELOG.md)

</div>

---

## Why?

Every new Next.js project starts the same way: open a terminal, run
`create-next-app`, answer the same questions, then install the same packages
you always install. This extension turns all of that into a few clicks —
and remembers your packages for the next project.

## Features

### Create projects fast

- **One-click scaffolding** — name, folder, preset, done. No terminal prompts.
- **Presets** for common setups, plus individual toggles for TypeScript,
  Tailwind CSS, ESLint, App Router and the `src/` folder.
- **Template folders** (on by default) — `components`, `lib` and an empty
  `.env.local` are created for you.
- **Your package manager** — npm, pnpm, yarn or bun.
- **Remembers your choices** — last folder and settings are kept for next time.
- **Live log with Cancel** — watch the creation progress inside the panel.
- The new project **opens in a new VS Code window** when it is ready.

### My Packages — your packages, remembered

- Every package you install is **saved automatically** under **My Packages** —
  whether you installed it from this extension or from the terminal
  (picked up from the project's `package.json`).
- In a **new project**, your saved packages are already listed — click
  **Install**, or tick several and use **Install Selected**. No searching again.
- Split into **Dependencies** and **DevDependencies** dropdowns, so the list
  stays clean.
- **Uninstall** button on installed packages, with a confirmation first.
- **Live npm search** for anything new, with a devDependency toggle.
- Works across **all your projects** — the list lives in VS Code, and each
  project shows Install or Uninstall depending on what it already has.

## How to use

### Create a project

1. Click the **N icon** in the Activity Bar (left side of VS Code).
2. Type a project name and pick a location folder.
3. Pick a preset — or flip the toggles yourself:

   | Preset | TypeScript | Tailwind | ESLint | App Router | `src/` |
   | --- | :---: | :---: | :---: | :---: | :---: |
   | **My Default** | ✅ | ✅ | ✅ | ✅ | ✅ |
   | **Minimal** | ✅ | — | — | ✅ | — |
   | **JavaScript** | — | ✅ | ✅ | ✅ | ✅ |

4. Choose your package manager and click **Create Project**.

### Install packages

1. Open the **Packages** tab. The project open in VS Code is selected
   automatically (or browse to any project folder).
2. Your saved packages are under **My Packages** — install them in one click.
3. Need something new? Search npm (for example `lucide-react`) and click
   **Install**. It is saved to My Packages for next time.

## Requirements

- [Node.js](https://nodejs.org) installed (for `create-next-app` and package installs).
- VS Code `1.85` or newer.

Under the hood, the extension runs the official `create-next-app@latest`
with all options passed as flags, so nothing ever asks a question in the
terminal.

## Install

**From the Marketplace** — search for **Next.js Project Creator** in the
Extensions panel, or install it directly:

[marketplace.visualstudio.com/items?itemName=naimur-rahman.nextjs-fast-creator](https://marketplace.visualstudio.com/items?itemName=naimur-rahman.nextjs-fast-creator)

**From a `.vsix` file** — Extensions panel → `...` menu →
**Install from VSIX...** → pick the file.

## Develop

```bash
git clone https://github.com/Naimur131251/Nextjs-Extension.git
cd Nextjs-Extension
```

Open the folder in VS Code and press `F5` to launch an Extension Development
Host with the extension loaded. To rebuild the `.vsix`:

```bash
npm run package
```

## License

[MIT](LICENSE) © MD Naimur Rahman

---

<div align="center">

Made by **[MD Naimur Rahman](https://github.com/Naimur131251)**

<sub>Unofficial tool. Not affiliated with Vercel or the Next.js team — it simply runs the official `create-next-app` for you.</sub>

</div>
