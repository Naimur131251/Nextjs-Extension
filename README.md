# Next.js Project Creator

A small VS Code extension to create a Next.js project fast, from a simple
sidebar UI — no terminal prompts.

## How to use

1. Click the Next.js icon in the Activity Bar (left side).
2. Type a project name and pick a folder (the last folder is remembered).
3. Pick a preset or flip the toggles:
   - **My Default** — TypeScript + Tailwind + ESLint + App Router + `src/` folder
   - **Minimal** — TypeScript + App Router, nothing extra
   - **JavaScript** — JavaScript + Tailwind + ESLint + App Router + `src/` folder
4. Choose a package manager (npm / pnpm / yarn / bun).
5. Click **Create Project**. Progress shows in the panel, and the new project
   opens in a new VS Code window when it is done. With **Template folders**
   on (default), `components` and `lib` folders plus an empty `.env.local`
   are created for you.

## Installing packages

Open the **Packages** tab, search npm (for example `lucide-react`), and
click **Install** — the package is installed into your last created project,
or any project folder you browse to. Packages that are already installed are
marked, and there is a devDependency toggle for `@types/...` style packages.

Under the hood it runs the official `create-next-app@latest` with all options
passed as flags, so nothing ever asks a question in the terminal.

## Install (from .vsix)

1. Open VS Code → Extensions panel.
2. Click the `...` menu at the top of the Extensions panel.
3. Choose **Install from VSIX...** and pick `nextjs-fast-creator-0.1.1.vsix`.

## Develop

Open this folder in VS Code and press `F5` to launch an Extension Development
Host with the extension loaded. To rebuild the `.vsix`:

```bash
npm run package
```

> Unofficial tool. Not affiliated with Vercel or the Next.js team. It simply runs the official `create-next-app` for you.
