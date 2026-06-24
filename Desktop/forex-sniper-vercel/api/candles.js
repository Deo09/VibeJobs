export default async function handler(req, res) {
  const { pair, interval = "1h", outputsize = 60 } = req.query;
  if (!pair) return res.status(400).json({ error: "pair required" });

  try {
    const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(pair)}&interval=${interval}&outputsize=${outputsize}&apikey=${process.env.TWELVE_API_KEY}`;
    const r = await fetch(url);
    const data = await r.json();
    res.status(200).json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
