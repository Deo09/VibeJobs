import { useState, useEffect, useCallback, useRef } from "react";

// ─── CONFIG ───────────────────────────────────────────────────────────────────
// API keys are now managed server-side. The frontend talks to our own backend.
const API_BASE = process.env.REACT_APP_API_URL || "";

const PAIRS = ["EUR/USD", "GBP/USD", "USD/JPY", "USD/CHF", "AUD/USD", "USD/CAD"];
const SESSIONS = [
  { label: "London",    open: 7,  close: 16 },
  { label: "New York",  open: 12, close: 21 },
  { label: "Tokyo",     open: 0,  close: 9  },
  { label: "Sydney",    open: 21, close: 6  },
];

// ─── BACKEND API FETCHERS ─────────────────────────────────────────────────────
async function fetchLivePrice(pair) {
  try {
    const res = await fetch(`${API_BASE}/api/price?pair=${encodeURIComponent(pair)}`);
    const data = await res.json();
    if (data.price) return parseFloat(data.price);
    return null;
  } catch { return null; }
}

async function fetchCandles(pair, interval = "1h", outputsize = 60) {
  try {
    const res = await fetch(
      `${API_BASE}/api/candles?pair=${encodeURIComponent(pair)}&interval=${interval}&outputsize=${outputsize}`
    );
    const data = await res.json();
    if (data.values && data.values.length > 0) {
      return data.values.map(v => ({
        time:  v.datetime,
        open:  parseFloat(v.open),
        high:  parseFloat(v.high),
        low:   parseFloat(v.low),
        close: parseFloat(v.close),
      })).reverse();
    }
    return null;
  } catch { return null; }
}

async function fetchIndicators(pair) {
  try {
    const res = await fetch(`${API_BASE}/api/indicators?pair=${encodeURIComponent(pair)}`);
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

// ─── SIGNAL ENGINE ────────────────────────────────────────────────────────────
function analyseSignal(pair, price, indicators) {
  if (!indicators || !price) return null;
  const { rsi, macd, macdS, macdH, ema20, ema50 } = indicators;
  if (!rsi || !macd || !ema20 || !ema50) return null;

  const isJPY  = pair.includes("JPY");
  const pip    = isJPY ? 0.01 : 0.0001;
  let score    = 0;
  let reasons  = [];

  // EMA trend
  const emaTrend = ema20 > ema50 ? "BUY" : "SELL";
  score += 25;
  reasons.push(`EMA20${emaTrend === "BUY" ? ">" : "<"}EMA50`);

  // RSI
  let rsiSignal = null;
  if (rsi < 35)      { rsiSignal = "BUY";  score += 25; reasons.push(`RSI oversold(${rsi.toFixed(0)})`); }
  else if (rsi > 65) { rsiSignal = "SELL"; score += 25; reasons.push(`RSI overbought(${rsi.toFixed(0)})`); }
  else if (rsi >= 45 && rsi <= 55) { score += 10; reasons.push(`RSI neutral(${rsi.toFixed(0)})`); }
  else { score += 15; }

  // MACD
  let macdSignal = null;
  if (macd > macdS && macdH > 0) { macdSignal = "BUY";  score += 25; reasons.push("MACD bullish cross"); }
  if (macd < macdS && macdH < 0) { macdSignal = "SELL"; score += 25; reasons.push("MACD bearish cross"); }

  // Price vs EMA20
  if (price > ema20) { score += 15; reasons.push("Price>EMA20"); }
  else               { score += 10; reasons.push("Price<EMA20"); }

  // Confluence direction vote
  const votes = [emaTrend, rsiSignal, macdSignal].filter(Boolean);
  const buyVotes  = votes.filter(v => v === "BUY").length;
  const sellVotes = votes.filter(v => v === "SELL").length;

  let direction;
  if (buyVotes > sellVotes)       direction = "BUY";
  else if (sellVotes > buyVotes)  direction = "SELL";
  else return null; // No confluence — no signal

  // If RSI and MACD disagree with EMA — reduce confidence
  if (rsiSignal && rsiSignal !== direction) score -= 15;
  if (macdSignal && macdSignal !== direction) score -= 15;

  // Normalize confidence 0-100
  const confidence = Math.min(100, Math.max(0, score));
  if (confidence < 75) return null; // Sniper threshold

  // SL / TP based on ATR approximation via pip multiples
  const mult   = direction === "BUY" ? 1 : -1;
  const slPips  = isJPY ? 30 : 30;
  const tp1Pips = isJPY ? 40 : 40;
  const tp2Pips = isJPY ? 70 : 70;

  return {
    id:        `${pair.replace("/","")}_${Date.now()}`,
    pair,
    direction,
    entry:     price,
    sl:        +(price - mult * slPips  * pip).toFixed(isJPY ? 3 : 5),
    tp1:       +(price + mult * tp1Pips * pip).toFixed(isJPY ? 3 : 5),
    tp2:       +(price + mult * tp2Pips * pip).toFixed(isJPY ? 3 : 5),
    rsi:       +rsi.toFixed(2),
    macd:      +macd.toFixed(5),
    macdS:     macdS ? +macdS.toFixed(5) : null,
    macdH:     macdH ? +macdH.toFixed(5) : null,
    ema20:     +ema20.toFixed(isJPY ? 3 : 5),
    ema50:     +ema50.toFixed(isJPY ? 3 : 5),
    confidence,
    reasons,
    outcome:   "PENDING",
    currentPrice: price,
    timestamp: new Date(),
    timeLabel: new Date().toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" }),
  };
}

function evaluateOutcome(sig, currentPrice) {
  if (!currentPrice) return sig.outcome;
  const mult = sig.direction === "BUY" ? 1 : -1;
  const moved = (currentPrice - sig.entry) * mult;
  const pip   = sig.pair.includes("JPY") ? 0.01 : 0.0001;
  const tp1d  = (sig.tp1 - sig.entry) * mult;
  const sld   = (sig.sl  - sig.entry) * mult; // negative

  if (moved >= tp1d)       return "WIN";
  if (moved <= sld)        return "LOSS";
  return "PENDING";
}

// ─── AI ANALYSIS ─────────────────────────────────────────────────────────────────
async function fetchAIAnalysis(signals, prices) {
  try {
    const res = await fetch(`${API_BASE}/api/ai`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signals, prices }),
    });
    const data = await res.json();
    return data.text || "Analysis unavailable.";
  } catch { return "AI analysis offline."; }
}
// ─── MINI SPARKLINE ──────────────────────────────────────────────────────────
function Sparkline({ history, color }) {
  if (!history || history.length < 2) return null;
  const w = 80, h = 28;
  const vals = history.slice(-20);
  const min  = Math.min(...vals);
  const max  = Math.max(...vals);
  const range = max - min || 0.0001;
  const pts = vals.map((v, i) => {
    const x = (i / (vals.length - 1)) * w;
    const y = h - ((v - min) / range) * h;
    return `${x},${y}`;
  }).join(" ");
  return (
    <svg width={w} height={h} style={{ display: "block" }}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

// ─── BADGE COMPONENTS ─────────────────────────────────────────────────────────
function OutcomeBadge({ outcome }) {
  const map = {
    WIN:     { bg:"#00ff9d15", border:"#00ff9d60", text:"#00ff9d", label:"WIN ✓" },
    LOSS:    { bg:"#ff4d6d15", border:"#ff4d6d60", text:"#ff4d6d", label:"LOSS ✗" },
    PENDING: { bg:"#fbbf2415", border:"#fbbf2460", text:"#fbbf24", label:"LIVE ◉" },
  };
  const s = map[outcome] || map.PENDING;
  return (
    <span style={{
      background:s.bg, border:`1px solid ${s.border}`, color:s.text,
      padding:"2px 10px", borderRadius:20, fontSize:10, fontWeight:800,
      letterSpacing:1.5, fontFamily:"monospace",
    }}>{s.label}</span>
  );
}

function DirBadge({ dir }) {
  const buy = dir === "BUY";
  return (
    <span style={{
      background: buy?"#00ff9d12":"#ff4d6d12",
      border:`1px solid ${buy?"#00ff9d50":"#ff4d6d50"}`,
      color: buy?"#00ff9d":"#ff4d6d",
      padding:"3px 12px", borderRadius:4, fontSize:11, fontWeight:900,
      letterSpacing:2, fontFamily:"'IBM Plex Mono',monospace",
    }}>{buy?"▲ BUY":"▼ SELL"}</span>
  );
}

function ConfBar({ conf }) {
  const color = conf>=90?"#00ff9d":conf>=80?"#34d399":conf>=75?"#fbbf24":"#f87171";
  return (
    <div style={{display:"flex",alignItems:"center",gap:8}}>
      <div style={{flex:1,height:3,background:"#1a2235",borderRadius:2}}>
        <div style={{
          width:`${conf}%`,height:"100%",borderRadius:2,
          background:`linear-gradient(90deg,${color}66,${color})`,
          boxShadow:`0 0 6px ${color}44`,
          transition:"width 1s cubic-bezier(.22,1,.36,1)",
        }}/>
      </div>
      <span style={{color,fontSize:11,fontWeight:800,fontFamily:"monospace",minWidth:40}}>{conf}%</span>
    </div>
  );
}

// ─── SIGNAL CARD ─────────────────────────────────────────────────────────────
function SignalCard({ sig, livePrice, idx }) {
  const [open, setOpen] = useState(false);
  const pip = sig.pair.includes("JPY") ? 0.01 : 0.0001;
  const mult = sig.direction==="BUY"?1:-1;
  const price = livePrice || sig.entry;
  const pnl = +((price - sig.entry)*mult/pip).toFixed(1);
  const pnlColor = pnl>0?"#00ff9d":pnl<0?"#ff4d6d":"#64748b";
  const outcome = evaluateOutcome(sig, livePrice);

  return (
    <div onClick={()=>setOpen(o=>!o)} style={{
      background:"linear-gradient(160deg,#0c1220 0%,#0f1729 100%)",
      border:`1px solid ${sig.direction==="BUY"?"#00ff9d20":"#ff4d6d20"}`,
      borderLeft:`3px solid ${sig.direction==="BUY"?"#00ff9d":"#ff4d6d"}`,
      borderRadius:10,padding:"14px 16px",cursor:"pointer",marginBottom:8,
      animation:`fadeUp 0.35s ease ${idx*0.06}s both`,
      transition:"border-color 0.2s",
    }}
    onMouseEnter={e=>e.currentTarget.style.borderColor=sig.direction==="BUY"?"#00ff9d50":"#ff4d6d50"}
    onMouseLeave={e=>e.currentTarget.style.borderColor=sig.direction==="BUY"?"#00ff9d20":"#ff4d6d20"}
    >
      {/* Header row */}
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontFamily:"'IBM Plex Mono',monospace",fontWeight:700,fontSize:16,color:"#f1f5f9",letterSpacing:1}}>{sig.pair}</span>
          <DirBadge dir={sig.direction}/>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center"}}>
          <span style={{color:"#334155",fontSize:10,fontFamily:"monospace"}}>{sig.timeLabel}</span>
          <OutcomeBadge outcome={outcome}/>
        </div>
      </div>

      {/* Price grid */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:6,marginBottom:10}}>
        {[
          {label:"ENTRY", val:sig.entry,   color:"#94a3b8"},
          {label:"SL",    val:sig.sl,      color:"#ff4d6d"},
          {label:"TP1",   val:sig.tp1,     color:"#34d399"},
          {label:"TP2",   val:sig.tp2,     color:"#38bdf8"},
        ].map(({label,val,color})=>(
          <div key={label} style={{background:"#080d18",borderRadius:6,padding:"7px 8px"}}>
            <div style={{color:"#334155",fontSize:9,letterSpacing:1.5,marginBottom:2}}>{label}</div>
            <div style={{color,fontFamily:"monospace",fontSize:12,fontWeight:700}}>{val}</div>
          </div>
        ))}
      </div>

      {/* Live price + PnL */}
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
        <div style={{display:"flex",gap:16}}>
          <div>
            <span style={{color:"#334155",fontSize:9,letterSpacing:1}}>LIVE </span>
            <span style={{color:"#f1f5f9",fontFamily:"monospace",fontSize:13,fontWeight:700}}>{price}</span>
          </div>
          <div>
            <span style={{color:"#334155",fontSize:9,letterSpacing:1}}>P&L </span>
            <span style={{color:pnlColor,fontFamily:"monospace",fontSize:13,fontWeight:700}}>{pnl>0?"+":""}{pnl} pips</span>
          </div>
        </div>
        <span style={{color:"#1e293b",fontSize:11}}>{open?"▲ less":"▼ more"}</span>
      </div>

      <ConfBar conf={sig.confidence}/>

      {/* Expanded */}
      {open && (
        <div style={{marginTop:12,paddingTop:12,borderTop:"1px solid #1a2235"}}>
          <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,marginBottom:10}}>
            {[
              {label:"RSI",     val:sig.rsi},
              {label:"MACD",    val:sig.macd},
              {label:"MACD Sig",val:sig.macdS},
              {label:"MACD His",val:sig.macdH},
              {label:"EMA 20",  val:sig.ema20},
              {label:"EMA 50",  val:sig.ema50},
            ].map(({label,val})=>(
              <div key={label} style={{background:"#080d18",borderRadius:6,padding:"6px 8px"}}>
                <div style={{color:"#334155",fontSize:9,letterSpacing:1}}>{label}</div>
                <div style={{color:"#94a3b8",fontFamily:"monospace",fontSize:11,fontWeight:600}}>{val ?? "—"}</div>
              </div>
            ))}
          </div>
          <div style={{background:"#080d18",borderRadius:6,padding:"8px 10px"}}>
            <div style={{color:"#334155",fontSize:9,letterSpacing:1,marginBottom:4}}>CONFLUENCE REASONS</div>
            <div style={{display:"flex",flexWrap:"wrap",gap:4}}>
              {sig.reasons.map(r=>(
                <span key={r} style={{
                  background:"#0f1729",border:"1px solid #1e293b",
                  color:"#64748b",fontSize:10,padding:"2px 8px",borderRadius:20,fontFamily:"monospace"
                }}>{r}</span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── STAT CARD ────────────────────────────────────────────────────────────────
function Stat({label,value,sub,accent,icon}) {
  return (
    <div style={{
      background:"linear-gradient(160deg,#0c1220,#0f1729)",
      border:`1px solid ${accent}22`,borderTop:`2px solid ${accent}`,
      borderRadius:10,padding:"16px 18px",flex:1,minWidth:130,
    }}>
      <div style={{color:"#334155",fontSize:9,letterSpacing:2,marginBottom:8,textTransform:"uppercase"}}>{icon} {label}</div>
      <div style={{color:accent,fontSize:26,fontWeight:900,fontFamily:"'IBM Plex Mono',monospace",lineHeight:1}}>{value}</div>
      {sub&&<div style={{color:"#475569",fontSize:11,marginTop:5}}>{sub}</div>}
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function ForexSniperBot() {
  const [signals,    setSignals]    = useState([]);
  const [livePrices, setLivePrices] = useState({});
  const [priceHist,  setPriceHist]  = useState({});
  const [scanning,   setScanning]   = useState(false);
  const [priceLoad,  setPriceLoad]  = useState(false);
  const [aiText,     setAiText]     = useState("");
  const [aiLoad,     setAiLoad]     = useState(false);
  const [tab,        setTab]        = useState("signals");
  const [filter,     setFilter]     = useState("ALL");
  const [clock,      setClock]      = useState(new Date());
  const [lastScan,   setLastScan]   = useState(null);
  const [toast,      setToast]      = useState(null);
  const [scanLog,    setScanLog]    = useState([]);
  const timerRef = useRef(null);

  const notify = (msg, type="ok") => {
    setToast({msg,type});
    setTimeout(()=>setToast(null),3500);
  };

  // Live clock
  useEffect(()=>{
    const t = setInterval(()=>setClock(new Date()),1000);
    return ()=>clearInterval(t);
  },[]);

  // ── Refresh live prices every 30s ──
  const refreshPrices = useCallback(async ()=>{
    setPriceLoad(true);
    const results = {};
    for (const pair of PAIRS) {
      const p = await fetchLivePrice(pair);
      if (p) results[pair] = p;
      await new Promise(r=>setTimeout(r,300)); // rate limit spacing
    }
    setLivePrices(results);
    setPriceHist(prev=>{
      const next = {...prev};
      for (const [pair,price] of Object.entries(results)) {
        next[pair] = [...(prev[pair]||[]),price].slice(-30);
      }
      return next;
    });
    setPriceLoad(false);
  },[]);

  // ── Full signal scan ──
  const runScan = useCallback(async ()=>{
    if (scanning) return;
    setScanning(true);
    setScanLog([]);
    const log = [];

    const newSignals = [];
    for (const pair of PAIRS) {
      log.push(`Fetching ${pair}...`);
      setScanLog([...log]);

      const price = await fetchLivePrice(pair);
      if (!price) { log.push(`⚠ ${pair}: price unavailable`); setScanLog([...log]); continue; }

      log.push(`Fetching indicators for ${pair}...`);
      setScanLog([...log]);
      const indicators = await fetchIndicators(pair);
      if (!indicators) { log.push(`⚠ ${pair}: indicators unavailable`); setScanLog([...log]); continue; }

      const sig = analyseSignal(pair, price, indicators);
      if (sig) {
        newSignals.push(sig);
        log.push(`✓ ${pair}: ${sig.direction} signal @ ${sig.confidence}% confidence`);
      } else {
        log.push(`○ ${pair}: no signal (below threshold)`);
      }
      setScanLog([...log]);
      await new Promise(r=>setTimeout(r,400));
    }

    log.push(`─── Scan complete: ${newSignals.length} signal(s) found ───`);
    setScanLog([...log]);

    setSignals(prev=>[...newSignals,...prev].slice(0,50));
    setLivePrices(prev=>{
      const next={...prev};
      newSignals.forEach(s=>{ next[s.pair]=s.entry; });
      return next;
    });
    setLastScan(new Date());
    setScanning(false);
    notify(`Scan complete — ${newSignals.length} signal${newSignals.length!==1?"s":""} found`,"ok");
  },[scanning]);

  // Auto-scan on mount, then every 15min
  useEffect(()=>{
    runScan();
    refreshPrices();
    timerRef.current = setInterval(()=>{
      refreshPrices();
    },30000);
    return ()=>clearInterval(timerRef.current);
  },[]);

  const getAI = async ()=>{
    if (!signals.length) { notify("Run a scan first","warn"); return; }
    setAiLoad(true);
    const text = await fetchAIAnalysis(signals.slice(0,8), livePrices);
    setAiText(text);
    setAiLoad(false);
  };

  // Stats
  const wins    = signals.filter(s=>evaluateOutcome(s,livePrices[s.pair])==="WIN").length;
  const losses  = signals.filter(s=>evaluateOutcome(s,livePrices[s.pair])==="LOSS").length;
  const pending = signals.filter(s=>evaluateOutcome(s,livePrices[s.pair])==="PENDING").length;
  const wr      = signals.length ? Math.round((wins/signals.length)*100) : 0;
  const avgConf = signals.length ? Math.round(signals.reduce((a,s)=>a+s.confidence,0)/signals.length) : 0;

  const filtered = filter==="ALL" ? signals : signals.filter(s=>evaluateOutcome(s,livePrices[s.pair])===filter);

  // Session indicator
  const utcH = clock.getUTCHours();
  const activeSession = SESSIONS.find(s=>{
    if (s.open<s.close) return utcH>=s.open && utcH<s.close;
    return utcH>=s.open || utcH<s.close;
  });

  const sastStr = new Date(clock.getTime()).toLocaleTimeString("en-ZA",{
    timeZone:"Africa/Johannesburg",hour:"2-digit",minute:"2-digit",second:"2-digit"
  });

  return (
    <div style={{minHeight:"100vh",background:"#060c18",color:"#e2e8f0",fontFamily:"'DM Sans','Segoe UI',sans-serif",position:"relative"}}>

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600;700&family=DM+Sans:wght@400;500;600;700;800;900&display=swap');
        @keyframes fadeUp{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes glow{0%,100%{box-shadow:0 0 8px #00ff9d33}50%{box-shadow:0 0 20px #00ff9d66}}
        ::-webkit-scrollbar{width:4px}::-webkit-scrollbar-track{background:#080d18}::-webkit-scrollbar-thumb{background:#1e293b;border-radius:4px}
        .hov:hover{background:#1a2235!important;cursor:pointer}
        .scan-btn:hover:not(:disabled){box-shadow:0 0 28px #00ff9d44!important}
      `}</style>

      {/* Ambient bg */}
      <div style={{position:"fixed",top:0,left:0,right:0,bottom:0,pointerEvents:"none",zIndex:0,
        background:"radial-gradient(ellipse 80% 40% at 50% -10%,#00ff9d06 0%,transparent 60%)",
      }}/>

      {/* Scan line */}
      {scanning&&<div style={{position:"fixed",top:0,left:0,right:0,height:"1px",zIndex:999,
        background:"linear-gradient(90deg,transparent 0%,#00ff9d 50%,transparent 100%)",
        animation:"fadeUp 0.1s",opacity:0.8,
      }}/>}

      {/* Toast */}
      {toast&&<div style={{
        position:"fixed",top:20,right:20,zIndex:1000,
        background:toast.type==="warn"?"#1a1400":"#001612",
        border:`1px solid ${toast.type==="warn"?"#fbbf24":"#00ff9d"}`,
        color:toast.type==="warn"?"#fbbf24":"#00ff9d",
        padding:"10px 18px",borderRadius:8,fontSize:12,fontWeight:700,
        boxShadow:"0 8px 32px #00000080",letterSpacing:0.5,
        animation:"fadeUp 0.25s ease",
      }}>{toast.msg}</div>}

      <div style={{maxWidth:980,margin:"0 auto",padding:"0 16px 60px",position:"relative",zIndex:1}}>

        {/* ── HEADER ── */}
        <div style={{padding:"22px 0 18px",borderBottom:"1px solid #111827",marginBottom:22}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:12}}>
            <div>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                <div style={{width:7,height:7,borderRadius:"50%",background:"#00ff9d",
                  animation:"pulse 2s infinite,glow 2s infinite"}}/>
                <span style={{color:"#00ff9d",fontSize:9,letterSpacing:4,fontWeight:800,fontFamily:"monospace"}}>LIVE · REAL-TIME</span>
                {priceLoad&&<span style={{color:"#334155",fontSize:9,letterSpacing:2}}>UPDATING...</span>}
              </div>
              <h1 style={{margin:0,fontSize:24,fontWeight:900,letterSpacing:-0.5,color:"#f8fafc",lineHeight:1}}>
                FOREX SNIPER
                <span style={{
                  background:"linear-gradient(90deg,#00ff9d,#38bdf8)",
                  WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",
                  marginLeft:8,
                }}> BOT</span>
              </h1>
              <p style={{margin:"5px 0 0",color:"#1e293b",fontSize:11,letterSpacing:1.5}}>
                EMA20/50 · RSI-14 · MACD · 75%+ CONFLUENCE · TWELVE DATA
              </p>
            </div>

            <div style={{textAlign:"right"}}>
              <div style={{fontFamily:"'IBM Plex Mono',monospace",fontSize:20,fontWeight:700,color:"#f1f5f9",letterSpacing:1}}>
                {sastStr} <span style={{color:"#1e293b",fontSize:10}}>SAST</span>
              </div>
              {activeSession&&(
                <div style={{
                  marginTop:4,display:"inline-flex",alignItems:"center",gap:6,
                  background:"#0c1220",border:"1px solid #1e293b",
                  borderRadius:20,padding:"3px 12px",
                }}>
                  <div style={{width:5,height:5,borderRadius:"50%",background:"#fbbf24",animation:"pulse 1.5s infinite"}}/>
                  <span style={{color:"#fbbf24",fontSize:10,fontWeight:700,letterSpacing:1}}>{activeSession.label.toUpperCase()} SESSION</span>
                </div>
              )}
              {lastScan&&<div style={{color:"#1e293b",fontSize:10,marginTop:4}}>
                Last scan: {lastScan.toLocaleTimeString("en-ZA",{hour:"2-digit",minute:"2-digit"})}
              </div>}
            </div>
          </div>
        </div>

        {/* ── LIVE PRICE TICKER ── */}
        <div style={{
          display:"flex",gap:0,marginBottom:22,overflow:"hidden",
          background:"#080d18",border:"1px solid #111827",borderRadius:10,
        }}>
          {PAIRS.map((pair,i)=>{
            const price = livePrices[pair];
            const hist  = priceHist[pair]||[];
            const prev  = hist.length>1?hist[hist.length-2]:price;
            const up    = price&&prev ? price>=prev : true;
            return (
              <div key={pair} style={{
                flex:1,padding:"10px 12px",
                borderLeft:i>0?"1px solid #111827":"none",
                textAlign:"center",
              }}>
                <div style={{color:"#334155",fontSize:9,letterSpacing:1.5,marginBottom:3,fontFamily:"monospace"}}>{pair}</div>
                <div style={{
                  color:up?"#00ff9d":"#ff4d6d",
                  fontFamily:"'IBM Plex Mono',monospace",fontSize:13,fontWeight:700,marginBottom:4,
                }}>
                  {price ? price : <span style={{color:"#1e293b",animation:"pulse 1s infinite"}}>···</span>}
                </div>
                <Sparkline history={hist} color={up?"#00ff9d":"#ff4d6d"}/>
              </div>
            );
          })}
        </div>

        {/* ── STATS ── */}
        <div style={{display:"flex",gap:10,marginBottom:22,flexWrap:"wrap"}}>
          <Stat label="Signals"    value={signals.length}  sub="this session"            accent="#38bdf8" icon="📡"/>
          <Stat label="Win Rate"   value={`${wr}%`}        sub={`${wins}W · ${losses}L`} accent="#00ff9d" icon="🎯"/>
          <Stat label="Live"       value={pending}         sub="open positions"           accent="#fbbf24" icon="⚡"/>
          <Stat label="Avg Conf"   value={`${avgConf}%`}   sub="confluence score"         accent="#a78bfa" icon="🔬"/>
        </div>

        {/* ── TABS ── */}
        <div style={{
          display:"flex",gap:3,marginBottom:18,
          background:"#080d18",border:"1px solid #111827",borderRadius:10,padding:4,
        }}>
          {[["signals","📡 Signals"],["log","🔄 Scan Log"],["analysis","🤖 AI Brief"],["pairs","📊 Pairs"]].map(([t,l])=>(
            <button key={t} className="hov" onClick={()=>setTab(t)} style={{
              flex:1,padding:"8px 4px",border:"none",borderRadius:7,cursor:"pointer",
              background:tab===t?"#111827":"transparent",
              color:tab===t?"#e2e8f0":"#334155",
              fontSize:12,fontWeight:700,transition:"all 0.15s",
            }}>{l}</button>
          ))}
        </div>

        {/* ── SIGNALS TAB ── */}
        {tab==="signals"&&(
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,flexWrap:"wrap",gap:8}}>
              <div style={{display:"flex",gap:5}}>
                {["ALL","WIN","LOSS","PENDING"].map(f=>(
                  <button key={f} className="hov" onClick={()=>setFilter(f)} style={{
                    padding:"5px 14px",border:"1px solid #111827",borderRadius:20,
                    background:filter===f?"#111827":"transparent",
                    color:filter===f?"#e2e8f0":"#334155",
                    fontSize:10,fontWeight:800,cursor:"pointer",letterSpacing:1.5,
                  }}>
                    {f}
                    {f!=="ALL"&&<span style={{opacity:0.5,marginLeft:4}}>
                      ({f==="WIN"?wins:f==="LOSS"?losses:pending})
                    </span>}
                  </button>
                ))}
              </div>

              <button className="scan-btn" onClick={runScan} disabled={scanning} style={{
                padding:"9px 22px",
                background:scanning?"#080d18":"linear-gradient(135deg,#00ff9d18,#38bdf818)",
                border:`1px solid ${scanning?"#1e293b":"#00ff9d40"}`,
                borderRadius:8,color:scanning?"#334155":"#00ff9d",
                fontSize:11,fontWeight:800,cursor:scanning?"not-allowed":"pointer",
                letterSpacing:1.5,transition:"box-shadow 0.2s",
                boxShadow:"0 0 12px #00ff9d18",
              }}>
                {scanning
                  ? <span style={{display:"flex",alignItems:"center",gap:6}}><span style={{animation:"pulse 0.8s infinite"}}>●</span>SCANNING...</span>
                  : "⟳  SCAN MARKETS"}
              </button>
            </div>

            {filtered.length===0 ? (
              <div style={{
                textAlign:"center",padding:"70px 20px",
                border:"1px dashed #111827",borderRadius:10,color:"#1e293b",
              }}>
                <div style={{fontSize:36,marginBottom:10}}>🎯</div>
                <div style={{fontSize:14,fontWeight:700,color:"#334155"}}>Sniper mode active</div>
                <div style={{fontSize:12,marginTop:4,color:"#1e293b"}}>Waiting for 75%+ confluence setups</div>
                <button onClick={runScan} disabled={scanning} style={{
                  marginTop:16,padding:"8px 20px",background:"transparent",
                  border:"1px solid #1e293b",borderRadius:8,color:"#334155",
                  fontSize:11,cursor:"pointer",fontWeight:700,letterSpacing:1,
                }}>RUN SCAN</button>
              </div>
            ) : (
              <div>
                {filtered.map((sig,i)=>(
                  <SignalCard key={sig.id} sig={sig} livePrice={livePrices[sig.pair]} idx={i}/>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── SCAN LOG TAB ── */}
        {tab==="log"&&(
          <div style={{
            background:"#080d18",border:"1px solid #111827",borderRadius:10,
            padding:16,fontFamily:"'IBM Plex Mono',monospace",fontSize:12,
            minHeight:300,maxHeight:480,overflowY:"auto",
          }}>
            {scanLog.length===0?(
              <div style={{color:"#1e293b",textAlign:"center",paddingTop:80}}>
                Run a scan to see the log
              </div>
            ):scanLog.map((line,i)=>(
              <div key={i} style={{
                color:line.startsWith("✓")?"#00ff9d":line.startsWith("⚠")?"#f87171":line.startsWith("─")?"#334155":"#475569",
                lineHeight:2,borderBottom:line.startsWith("─")?"1px solid #111827":"none",
                paddingBottom:line.startsWith("─")?8:0,
              }}>{line}</div>
            ))}
            {scanning&&<div style={{color:"#fbbf24",animation:"pulse 0.8s infinite",marginTop:8}}>● scanning...</div>}
          </div>
        )}

        {/* ── AI BRIEF TAB ── */}
        {tab==="analysis"&&(
          <div>
            <div style={{
              background:"#080d18",border:"1px solid #111827",borderRadius:10,padding:20,marginBottom:14,
            }}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
                <div>
                  <div style={{color:"#a78bfa",fontSize:11,letterSpacing:2,fontWeight:800}}>🤖 AI MARKET ANALYST</div>
                  <div style={{color:"#1e293b",fontSize:11,marginTop:3}}>Powered by Claude · reads your live signal data</div>
                </div>
                <button onClick={getAI} disabled={aiLoad} style={{
                  padding:"8px 18px",
                  background:aiLoad?"#080d18":"#a78bfa18",
                  border:`1px solid ${aiLoad?"#1e293b":"#a78bfa50"}`,
                  borderRadius:8,color:aiLoad?"#334155":"#a78bfa",
                  fontSize:11,fontWeight:800,cursor:aiLoad?"not-allowed":"pointer",letterSpacing:1,
                }}>
                  {aiLoad?"THINKING...":"ANALYSE NOW"}
                </button>
              </div>

              {aiText?(
                <div style={{
                  background:"#060c18",border:"1px solid #111827",borderLeft:"3px solid #a78bfa",
                  borderRadius:8,padding:16,
                }}>
                  <pre style={{margin:0,color:"#94a3b8",fontSize:13,lineHeight:1.8,whiteSpace:"pre-wrap",fontFamily:"'DM Sans',sans-serif"}}>{aiText}</pre>
                </div>
              ):(
                <div style={{textAlign:"center",padding:"40px 0",color:"#1e293b"}}>
                  <div style={{fontSize:28,marginBottom:8}}>🧠</div>
                  <div style={{fontSize:13,color:"#334155"}}>Click "ANALYSE NOW" to get institutional-grade market analysis on your live signals</div>
                </div>
              )}
            </div>

            {/* Daily summary */}
            <div style={{background:"#080d18",border:"1px solid #111827",borderRadius:10,padding:20}}>
              <div style={{color:"#fbbf24",fontSize:11,letterSpacing:2,fontWeight:800,marginBottom:14}}>📋 DAILY SUMMARY REPORT</div>
              <div style={{
                background:"#060c18",border:"1px solid #111827",borderRadius:8,padding:16,
                fontFamily:"'IBM Plex Mono',monospace",fontSize:11,lineHeight:2.2,
              }}>
                <div><span style={{color:"#fbbf24"}}>[{sastStr} SAST]</span> <span style={{color:"#94a3b8"}}>DAILY REPORT:</span> <span style={{color:"#38bdf8"}}>{signals.length} signals</span></div>
                <div>
                  WIN:<span style={{color:"#00ff9d"}}>{wins}</span>{" "}
                  LOSS:<span style={{color:"#ff4d6d"}}>{losses}</span>{" "}
                  PENDING:<span style={{color:"#fbbf24"}}>{pending}</span>{" "}|{" "}
                  WR:<span style={{color:wr>=60?"#00ff9d":wr>=40?"#fbbf24":"#ff4d6d"}}>{wr}%</span>
                </div>
                {signals.slice(0,6).map(s=>{
                  const oc = evaluateOutcome(s,livePrices[s.pair]);
                  return (
                    <div key={s.id}>
                      <span style={{color:s.direction==="BUY"?"#00ff9d":"#ff4d6d"}}>{s.pair} {s.direction}</span>
                      {" @"}{s.entry} →{" "}
                      <span style={{color:oc==="WIN"?"#00ff9d":oc==="LOSS"?"#ff4d6d":"#fbbf24"}}>{oc}</span>
                      <span style={{color:"#1e293b"}}>{" "}(Conf:{s.confidence}%)</span>
                    </div>
                  );
                })}
                <div style={{marginTop:6,color:wr>=65?"#00ff9d":wr>=45?"#fbbf24":"#ff4d6d",borderTop:"1px solid #111827",paddingTop:8}}>
                  {wr>=65?"Strong session. Confluence is working. Keep using SL."
                   :wr>=45?"Decent session. Stay disciplined with risk management."
                   :"Choppy conditions. Reduce position size. Protect capital."}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── PAIRS TAB ── */}
        {tab==="pairs"&&(
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(290px,1fr))",gap:12}}>
            {PAIRS.map(pair=>{
              const price   = livePrices[pair];
              const hist    = priceHist[pair]||[];
              const prev    = hist.length>1?hist[hist.length-2]:price;
              const up      = price&&prev?price>=prev:true;
              const pSigs   = signals.filter(s=>s.pair===pair);
              const latest  = pSigs[0];
              const pWins   = pSigs.filter(s=>evaluateOutcome(s,price)==="WIN").length;
              return (
                <div key={pair} style={{
                  background:"linear-gradient(160deg,#0c1220,#0f1729)",
                  border:"1px solid #111827",borderRadius:10,padding:18,
                  animation:"fadeUp 0.35s ease both",
                }}>
                  <div style={{display:"flex",justifyContent:"space-between",marginBottom:12}}>
                    <span style={{fontFamily:"'IBM Plex Mono',monospace",fontWeight:700,fontSize:16,color:"#f1f5f9",letterSpacing:1}}>{pair}</span>
                    {latest?<DirBadge dir={latest.direction}/>:<span style={{color:"#1e293b",fontSize:10}}>NO SIGNAL</span>}
                  </div>

                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-end",marginBottom:12}}>
                    <div>
                      <div style={{color:"#1e293b",fontSize:9,letterSpacing:1,marginBottom:3}}>LIVE PRICE</div>
                      <div style={{
                        fontFamily:"'IBM Plex Mono',monospace",fontSize:20,fontWeight:900,
                        color:up?"#00ff9d":"#ff4d6d",
                      }}>{price||<span style={{color:"#1e293b",animation:"pulse 1s infinite"}}>···</span>}</div>
                    </div>
                    <Sparkline history={hist} color={up?"#00ff9d":"#ff4d6d"}/>
                  </div>

                  <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,marginBottom:10}}>
                    {[
                      {l:"SIGNALS",v:pSigs.length,c:"#38bdf8"},
                      {l:"WINS",v:pWins,c:"#00ff9d"},
                      {l:"CONF",v:latest?`${latest.confidence}%`:"—",c:"#a78bfa"},
                    ].map(({l,v,c})=>(
                      <div key={l} style={{background:"#080d18",borderRadius:6,padding:"7px 8px",textAlign:"center"}}>
                        <div style={{color:"#1e293b",fontSize:8,letterSpacing:1.5,marginBottom:3}}>{l}</div>
                        <div style={{color:c,fontFamily:"monospace",fontWeight:800,fontSize:15}}>{v}</div>
                      </div>
                    ))}
                  </div>

                  {latest&&<ConfBar conf={latest.confidence}/>}
                </div>
              );
            })}
          </div>
        )}

        {/* ── FOOTER ── */}
        <div style={{marginTop:36,paddingTop:18,borderTop:"1px solid #0f1729",display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:8}}>
          <div style={{color:"#1e293b",fontSize:10,fontFamily:"monospace"}}>
            DATA: TWELVE DATA API · STRATEGY: EMA20/50 + RSI-14 + MACD · MIN CONF: 75%
          </div>
          <div style={{color:"#1e293b",fontSize:10}}>
            ⚠ For informational purposes only. Always use a stop loss.
          </div>
        </div>

      </div>
    </div>
  );
}
