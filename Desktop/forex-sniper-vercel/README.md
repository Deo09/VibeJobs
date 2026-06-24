# 🎯 Forex Sniper Bot — Vercel Deployment

## Project Structure

```
forex-sniper-bot/
├── api/                  ← Vercel Serverless Functions (backend)
│   ├── price.js          GET  /api/price?pair=EUR/USD
│   ├── candles.js        GET  /api/candles?pair=EUR/USD
│   ├── indicators.js     GET  /api/indicators?pair=EUR/USD
│   └── ai.js             POST /api/ai
├── src/                  ← React frontend
│   ├── App.jsx
│   ├── index.js
│   └── public/
│       └── index.html
├── package.json
├── vercel.json
└── .env.example
```

---

## Deploy to Vercel (3 steps)

### 1. Push to GitHub

```bash
git init
git add .
git commit -m "Forex Sniper Bot"
git remote add origin https://github.com/YOUR_USERNAME/forex-sniper-bot.git
git push -u origin main
```

### 2. Import on Vercel

1. Go to [vercel.com/new](https://vercel.com/new)
2. Click **Import Git Repository** → select your repo
3. Vercel auto-detects Create React App — no framework settings needed

### 3. Add Environment Variables

In the Vercel import screen (or later under **Project → Settings → Environment Variables**), add:

| Name | Value |
|------|-------|
| `TWELVE_API_KEY` | your Twelve Data key |
| `ANTHROPIC_API_KEY` | your Anthropic key |

Click **Deploy**. That's it — you'll get a live URL in ~60 seconds.

---

## Get your API keys

- **Twelve Data** (free tier): https://twelvedata.com/account
- **Anthropic**: https://console.anthropic.com

---

## Local Development

```bash
npm install
npm install -g vercel

# Add keys to a local .env file
cp .env.example .env.local
# Edit .env.local with your real keys

# Run locally with Vercel dev (runs both frontend + API functions)
vercel dev
```

> `vercel dev` is the recommended way to test locally — it replicates the exact Vercel environment including the `/api` serverless functions.

---

⚠️ *For informational and educational purposes only. Always use a stop loss.*
