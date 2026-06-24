export default async function handler(req, res) {
  const { pair } = req.query;
  if (!pair) return res.status(400).json({ error: "pair required" });

  const sym = encodeURIComponent(pair);
  const key = process.env.TWELVE_API_KEY;
  const base = "https://api.twelvedata.com";

  try {
    const [rsiData, macdData, ema20Data, ema50Data] = await Promise.all([
      fetch(`${base}/rsi?symbol=${sym}&interval=1h&time_period=14&apikey=${key}`).then(r => r.json()),
      fetch(`${base}/macd?symbol=${sym}&interval=1h&fast_period=12&slow_period=26&signal_period=9&apikey=${key}`).then(r => r.json()),
      fetch(`${base}/ema?symbol=${sym}&interval=1h&time_period=20&apikey=${key}`).then(r => r.json()),
      fetch(`${base}/ema?symbol=${sym}&interval=1h&time_period=50&apikey=${key}`).then(r => r.json()),
    ]);

    res.status(200).json({
      rsi:   rsiData.values?.[0]?.rsi          ? parseFloat(rsiData.values[0].rsi)              : null,
      macd:  macdData.values?.[0]?.macd         ? parseFloat(macdData.values[0].macd)            : null,
      macdS: macdData.values?.[0]?.macd_signal  ? parseFloat(macdData.values[0].macd_signal)     : null,
      macdH: macdData.values?.[0]?.macd_hist    ? parseFloat(macdData.values[0].macd_hist)       : null,
      ema20: ema20Data.values?.[0]?.ema         ? parseFloat(ema20Data.values[0].ema)            : null,
      ema50: ema50Data.values?.[0]?.ema         ? parseFloat(ema50Data.values[0].ema)            : null,
    });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
