export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { signals = [], prices = {} } = req.body;

  const prompt = `You are an elite institutional forex analyst. Based on real live data, give a sharp market brief.

Live Signals (from real Twelve Data feed):
${signals.map(s =>
  `${s.pair} ${s.direction} @${s.entry} | RSI:${s.rsi} | MACD:${s.macd} | EMA20:${s.ema20} | EMA50:${s.ema50} | Confidence:${s.confidence}% | Outcome:${s.outcome}`
).join("\n")}

Current Live Prices:
${Object.entries(prices).map(([p, v]) => `${p}: ${v}`).join(" | ")}

Provide exactly:
1. BIAS: Overall market direction in one word + one sentence reason
2. BEST TRADE: Which signal has the cleanest setup and why (be specific about the indicators)
3. RISK: Any pairs showing warning signs or conflicting signals
4. OUTLOOK: What to watch in the next 4 hours

Be direct. Institutional tone. No fluff. Max 120 words total.`;

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 500,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "Anthropic API error");
    res.status(200).json({ text: data.content?.[0]?.text || "Analysis unavailable." });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
