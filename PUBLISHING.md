# Publish / Update Guide (একবার setup, তারপর শুধু tag push)

লক্ষ্য: তুমি code বদলাবে → GitHub-এ tag push করবে → Marketplace-এ নতুন
version যাবে → যাদের VS Code-এ extension install আছে, তারা auto-update পাবে।

## একবারের setup

### 1. GitHub repo
- GitHub-এ নতুন repo বানাও, যেমন `nextjs-project-creator`
- এই folder-এর সব file push করো (`.github/workflows/publish.yml` সহ)

### 2. Marketplace publisher
- https://marketplace.visualstudio.com/manage -এ Microsoft account দিয়ে login
- **Create publisher** → একটা **ID** দাও (এটা পরে আর বদলানো যায় না,
  যেমন `naimur-rahman`) আর **Name** দাও (যেমন `MD Naimur Rahman`)
- `package.json`-এর `"publisher": "coder"` বদলে তোমার আসল ID বসাও, push করো

### 3. Trusted Publishing (token ছাড়াই publish)
- Publisher page-এ তোমার publisher খোলো → **Trusted Publishing** → **Create**
  - Policy name: `Release workflow`
  - Repository owner: তোমার GitHub username
  - Repository: `nextjs-project-creator`
  - Workflow: `publish.yml`
  - Environment: খালি রাখো
- **Create** চাপো। কোনো token/secret GitHub-এ রাখতে হবে না।

## প্রতিবার update দেওয়ার নিয়ম

1. Code বদলাও। Test করতে folder-টা VS Code-এ খুলে **F5** চাপো —
   আলাদা window-তে extension চলবে, বদল দেখতে ওই window reload করলেই হবে।
2. `package.json`-এ **version বাড়াও** (0.1.1 → 0.1.2)। Version না বাড়ালে
   Marketplace update নেবে না।
3. `CHANGELOG.md`-তে এক লাইন যোগ করো কী বদলালে।
4. Commit + push, তারপর tag push:
   ```bash
   git add .
   git commit -m "feat: ..."
   git push
   git tag v0.1.2
   git push origin v0.1.2
   ```
5. GitHub Actions নিজে থেকে Marketplace-এ publish করবে।
   User-দের VS Code কিছুক্ষণের মধ্যে auto-update নিয়ে নেবে।

## খেয়াল রাখো

- প্রথম publish-এর পর Marketplace-এ আসতে কয়েক মিনিট লাগতে পারে।
- Repo private হলে Trusted Publishing policy বানানোর ৪৮ ঘণ্টার মধ্যে
  একবার workflow চালাতে হবে, নাহলে policy active হবে না।
- Next.js নাম/logo Vercel-এর trademark — Marketplace আপত্তি করলে নাম বা
  icon বদলাতে হতে পারে। README-তে "unofficial, not affiliated" লাইনটা
  সেই কারণেই দেওয়া আছে।
