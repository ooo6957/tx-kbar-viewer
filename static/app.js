
let dates=[], payload=null, barsRequest=0, traceLoadedView=null;
const chartEl=document.getElementById("chart");
const chart=LightweightCharts.createChart(chartEl,{layout:{background:{color:"#fff"},textColor:"#111"},grid:{vertLines:{color:"#e6e9ef"},horzLines:{color:"#e6e9ef"}},timeScale:{timeVisible:true,secondsVisible:false},crosshair:{mode:LightweightCharts.CrosshairMode.Normal}});
const candle=chart.addCandlestickSeries({upColor:"#26a69a",downColor:"#ef5350",borderUpColor:"#26a69a",borderDownColor:"#ef5350",wickUpColor:"#26a69a",wickDownColor:"#ef5350"});
const vol=chart.addHistogramSeries({priceFormat:{type:"volume"},priceScaleId:""});
vol.priceScale().applyOptions({scaleMargins:{top:.82,bottom:0}});
const ma5=chart.addLineSeries({color:"#2962ff",lineWidth:1,priceLineVisible:false,lastValueVisible:false});
const ma20=chart.addLineSeries({color:"#ff9800",lineWidth:1,priceLineVisible:false,lastValueVisible:false});
const ma60=chart.addLineSeries({color:"#9c27b0",lineWidth:1,priceLineVisible:false,lastValueVisible:false});

function fmt(x,d=0){if(x===null||x===undefined||Number.isNaN(Number(x)))return"-";return Number(x).toLocaleString("en-US",{maximumFractionDigits:d,minimumFractionDigits:d})}
function res(){return document.querySelector("input[name='res']:checked").value}
function sym(){return document.getElementById("symbol").value||"DEFAULT"}
function sess(){return document.getElementById("session").value}
function setStatus(s){document.getElementById("status").textContent=s}

async function init(){
  const syms=await fetch("/api/symbols").then(r=>r.json());
  const select=document.getElementById("symbol");
  select.innerHTML="";
  for(const s of syms){const o=document.createElement("option");o.value=s.symbol;o.textContent=s.label||s.symbol;select.appendChild(o)}
  await loadDates();
  await loadBars();
}

async function loadDates(){
  const d=await fetch(`/api/dates?symbol=${encodeURIComponent(sym())}&session=${encodeURIComponent(sess())}`).then(r=>r.json());
  dates=d.dates||[];
  document.getElementById("range").textContent=dates.length?`${d.first} ~ ${d.latest}`:"無日期資料";
  const input=document.getElementById("date");
  if(!input.value||!dates.includes(input.value)) input.value=d.latest||"";
}

async function loadBars(){
  const request=++barsRequest;
  setStatus("Loading...");
  const date=document.getElementById("date").value;
  const context={symbol:sym(),session:sess(),date,resolution:res()};
  traceLoadedView=null;
  document.dispatchEvent(new CustomEvent("trace:loading"));
  const url=`/api/bars?symbol=${encodeURIComponent(context.symbol)}&session=${encodeURIComponent(context.session)}&date=${encodeURIComponent(date)}&resolution=${encodeURIComponent(context.resolution)}`;
  let resp,data;
  try{resp=await fetch(url);data=await resp.json()}catch(e){
    if(request===barsRequest){setStatus(`Error: ${e.message}`);document.dispatchEvent(new CustomEvent("trace:error"))}
    return false;
  }
  if(request!==barsRequest)return false;
  if(!resp.ok||data.error){setStatus(`Error: ${data.error||resp.statusText}`);document.dispatchEvent(new CustomEvent("trace:error"));return false}
  payload=data;
  candle.setData(data.bars);
  vol.setData(document.getElementById("volumeToggle").checked?data.volume:[]);
  ma5.setData(document.getElementById("ma5").checked?data.ma.MA5:[]);
  ma20.setData(document.getElementById("ma20").checked?data.ma.MA20:[]);
  ma60.setData(document.getElementById("ma60").checked?data.ma.MA60:[]);
  document.getElementById("title").textContent=`${sym()==="DEFAULT"?"TX":sym()} ${date} ${res()} min`;
  renderDaily(data.daily); renderTable(data.table);
  chart.timeScale().fitContent(); applyRows();
  setStatus(`SQLite ${date}，共 ${data.daily?.rows||0} 根`);
  traceLoadedView={context,hasBars:data.bars.length>0};
  document.dispatchEvent(new CustomEvent("trace:loaded",{detail:traceLoadedView}));
  return true;
}

function renderDaily(d){
  const el=document.getElementById("daily");
  if(!d){el.innerHTML="無資料";return}
  const cls=d.change>=0?"up":"down";
  el.innerHTML=`<div class="dailyLine"><b>開盤</b><span>${fmt(d.open)}</span></div><div class="dailyLine"><b>最高</b><span>${fmt(d.high)}</span></div><div class="dailyLine"><b>最低</b><span>${fmt(d.low)}</span></div><div class="dailyLine"><b>收盤</b><span>${fmt(d.close)}</span></div><div class="dailyLine"><b>漲跌</b><span class="${cls}">${fmt(d.change)}</span></div><div class="dailyLine"><b>總量</b><span>${fmt(d.volume)}</span></div>`;
}
function renderTable(rows){
  const tb=document.getElementById("rows"); tb.innerHTML="";
  for(const r of rows||[]){const tr=document.createElement("tr");tr.innerHTML=`<td>${r.time}</td><td>${fmt(r.open)}</td><td>${fmt(r.high)}</td><td>${fmt(r.low)}</td><td>${fmt(r.close)}</td><td>${fmt(r.volume)}</td>`;tb.appendChild(tr)}
}
function applyRows(){if(!payload||!payload.bars.length)return;const n=Number(document.getElementById("visibleRows").value||180);const total=payload.bars.length;chart.timeScale().setVisibleLogicalRange({from:Math.max(0,total-n),to:total+2})}
function stepDate(n){if(!dates.length)return;const input=document.getElementById("date");let i=dates.indexOf(input.value);if(i<0)i=dates.length-1;i=Math.max(0,Math.min(dates.length-1,i+n));input.value=dates[i];loadBars()}

chart.subscribeCrosshairMove(p=>{if(!p||!p.time||!p.seriesData){document.getElementById("ohlc").textContent="";return}const b=p.seriesData.get(candle);if(!b)return;const diff=b.close-b.open;const cls=diff>=0?"up":"down";document.getElementById("ohlc").innerHTML=`開 ${fmt(b.open)} 高 ${fmt(b.high)} 低 ${fmt(b.low)} 收 <b class="${cls}">${fmt(b.close)}</b>`});
function resizeChart(){
  const stage=document.getElementById("chartStage");
  const width=stage.clientWidth,height=stage.clientHeight;
  if(width>0&&height>0)chart.resize(width,height);
}
window.addEventListener("resize",resizeChart);
if(typeof ResizeObserver!=="undefined")new ResizeObserver(resizeChart).observe(document.getElementById("chartStage"));
resizeChart();

document.getElementById("prevDay").onclick=()=>stepDate(-1);
document.getElementById("nextDay").onclick=()=>stepDate(1);
document.getElementById("symbol").onchange=async()=>{await loadDates();await loadBars()};
document.getElementById("session").onchange=async()=>{await loadDates();await loadBars()};
document.getElementById("date").onchange=loadBars;
document.getElementById("reload").onclick=loadBars;
document.getElementById("fit").onclick=()=>chart.timeScale().fitContent();
document.getElementById("scrollLeft").onclick=()=>chart.timeScale().scrollToPosition(20,true);
document.getElementById("scrollRight").onclick=()=>chart.timeScale().scrollToPosition(-20,true);
document.getElementById("visibleRows").onchange=applyRows;
for(const el of document.querySelectorAll("input[name='res'],#ma5,#ma20,#ma60,#volumeToggle")) el.onchange=loadBars;
init();

