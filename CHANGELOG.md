# Changelog

## 0.3.0

- Packages tab now has **My Packages** instead of category cards: every
  package you install (by npm search here, or in the terminal — picked up
  from the project's package.json) is saved in VS Code and listed here.
  In a new project, click Install (or tick several and use Install
  Selected) to add them again without searching. Installed packages show
  an Uninstall button (with confirmation); the x removes a package from
  the list only. Core packages (next, react, typescript, tailwindcss...)
  are kept out of the list. Installed check looks at node_modules, so a
  cloned project shows packages as installed only after they are really
  downloaded.
- Packages tab auto-selects the project folder currently open in VS Code
  instead of the last used one.
- My Packages is split into Dependencies / DevDependencies dropdowns
  (Dependencies open, DevDependencies closed by default).
- Icon: black rounded square with an N cutout.
- Includes the 0.2.1 double-click Create button fix.

## 0.2.1

- Fix: double-clicking Create no longer re-enables the Create button while
  a project is still being created; it stays disabled until creation ends.

## 0.2.0

- Template folders toggle (on by default): after creating a project, adds
  `components` and `lib` folders (inside `src/` when enabled) and an empty
  `.env.local`.
- New Packages tab: search npm live and install any package into the last
  created project (or any project you browse to), with a devDependency
  toggle, installed check, live log and cancel. The package manager is
  detected from the project's lock file.

## 0.1.1

- Use the Next.js logo as the extension and Activity Bar icon.

## 0.1.0

- First release: sidebar UI with presets (My Default / Minimal / JavaScript),
  toggles for TypeScript, Tailwind, ESLint, App Router, src folder, package
  install, git init and open-after-create; npm / pnpm / yarn / bun support;
  live log and cancel while creating.
