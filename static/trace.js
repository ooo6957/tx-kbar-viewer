/* Non-destructive drawing overlay for the existing Lightweight Charts view. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const canvas = $("traceCanvas"), ctx = canvas.getContext("2d");
  const scale = chart.timeScale();
  const drafts = new Map();
  const clone = value => JSON.parse(JSON.stringify(value));
  const keyOf = c => JSON.stringify([c.symbol,c.session,c.date,c.resolution]);
  let context = null, state = null, ready = false, mode = false, tool = "pen", active = null;
  let cssWidth = 0, cssHeight = 0, ratio = 1, frame = 0, saving = false;
  let messageTimer;
  const notice = message => {
    $("traceMessage").textContent = message;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => $("traceMessage").textContent = "", 4500);
  };
  const strokes = () => state?.strokes ?? [];
  function controls() {
    $("traceToggle").setAttribute("aria-pressed",String(mode));
    $("traceToggle").textContent = mode ? "✎ 結束描圖" : "✎ 描圖";
    $("traceTools").hidden = !mode;
    canvas.classList.toggle("drawing",mode && ready);
    canvas.style.pointerEvents=mode&&ready?"auto":"none";
    $("tracePen").setAttribute("aria-pressed",String(tool==="pen"));
    $("traceErase").setAttribute("aria-pressed",String(tool==="erase"));
    canvas.style.cursor = tool==="erase" ? "cell" : "crosshair";
    $("traceUndo").disabled = !ready || !state?.undo.length;
    $("traceRedo").disabled = !ready || !state?.redo.length;
    $("traceClear").disabled = !ready || !strokes().length;
    $("traceSave").disabled = !ready || !strokes().length || saving || !!active;
  }
  function setMode(on) {
    finish();
    mode = on;
    controls();
  }
  function resize() {
    const w = Math.max(0, Math.round(scale.width()));
    const h = Math.max(0, Math.round(chartEl.clientHeight - (typeof scale.height==="function"?scale.height():26)));
    const d = Math.max(1,window.devicePixelRatio || 1);
    if (w===cssWidth && h===cssHeight && d===ratio) return;
    cssWidth=w; cssHeight=h; ratio=d;
    canvas.style.width=w+"px";canvas.style.height=h+"px";
    canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  }
  function finite(v) { return typeof v==="number" && Number.isFinite(v); }
  function screen(p) {
    const base=Math.floor(p.logical),fraction=p.logical-base;
    const x0=scale.logicalToCoordinate(base),x1=scale.logicalToCoordinate(base+1);
    const x=finite(x0)&&finite(x1)?x0+(x1-x0)*fraction:null, y=candle.priceToCoordinate(p.price);
    return finite(x)&&finite(y)?{x,y}:null;
  }
  function point(x,y) {
    const nearest=scale.coordinateToLogical(x),price=candle.coordinateToPrice(y);
    if(!finite(nearest)||!finite(price))return null;
    const base=Math.floor(nearest),x0=scale.logicalToCoordinate(base),x1=scale.logicalToCoordinate(base+1);
    const logical=finite(x0)&&finite(x1)&&x0!==x1?base+(x-x0)/(x1-x0):nearest;
    return {logical,price};
  }
  function render() {
    resize();
    if (!cssWidth||!cssHeight) return;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,cssWidth,cssHeight);
    if (!ready) return;
    for (const s of strokes()) {
      const pts=s.points.map(screen);
      if(!pts.some(Boolean))continue;
      ctx.strokeStyle=s.color;ctx.fillStyle=s.color;ctx.lineWidth=s.width;
      ctx.lineCap="round";ctx.lineJoin="round";
      if(pts.length===1&&pts[0]){
        ctx.beginPath();ctx.arc(pts[0].x,pts[0].y,s.width/2,0,Math.PI*2);ctx.fill();continue;
      }
      ctx.beginPath();
      let started=false;
      for(const p of pts){
        if(!p){started=false;continue;}
        if(started)ctx.lineTo(p.x,p.y);
        else{ctx.moveTo(p.x,p.y);started=true;}
      }
      ctx.stroke();
    }
  }
  // Price-axis changes have no public change event in Lightweight Charts v4.
  // Rendering alongside chart updates keeps strokes attached even on scale drag.
  function loop(){render();frame=requestAnimationFrame(loop);}
  frame=requestAnimationFrame(loop);
  function checkpoint(snapshot=clone(strokes())){
    if(!state)return;
    state.undo.push(snapshot);
    if(state.undo.length>60)state.undo.shift();
    state.redo=[];
  }
  function undo(){
    finish();if(!ready||!state?.undo.length)return;
    state.redo.push(clone(strokes()));state.strokes=state.undo.pop();
    controls();render();
  }
  function redo(){
    finish();if(!ready||!state?.redo.length)return;
    state.undo.push(clone(strokes()));state.strokes=state.redo.pop();
    controls();render();
  }
  function xy(e){
    const box=canvas.getBoundingClientRect();
    return {x:Math.max(0,Math.min(cssWidth,e.clientX-box.left)),y:Math.max(0,Math.min(cssHeight,e.clientY-box.top))};
  }
  function dist(p,a,b){
    const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
    const t=l?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l)):0;
    return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
  }
  function erase(p){
    const before=strokes();
    const after=before.filter(s=>{
      const ps=s.points.map(screen).filter(Boolean);
      const radius=8+s.width/2;
      if(ps.length===1)return dist(p,ps[0],ps[0])>radius;
      return !ps.some((a,i)=>i>0&&dist(p,ps[i-1],a)<=radius);
    });
    if(after.length!==before.length){state.strokes=after;active.changed=true;}
  }
  function move(e){
    if(!active||e.pointerId!==active.id)return;
    const samples=e.getCoalescedEvents?.()||[];
    for(const event of samples.length?samples:[e]){
      const p=xy(event);
      if(active.tool==="erase"){erase(p);continue;}
      if(Math.hypot(p.x-active.last.x,p.y-active.last.y)<1)continue;
      const mapped=point(p.x,p.y);
      if(mapped){active.stroke.points.push(mapped);active.last=p;}
    }
  }
  function finish(e){
    if(!active||e&&e.pointerId!==active.id)return;
    if(e?.type==="pointerup")move(e);
    const current=active;active=null;
    if(current.changed)checkpoint(current.before);
    if(canvas.hasPointerCapture(current.id))canvas.releasePointerCapture(current.id);
    controls();render();
  }
  canvas.addEventListener("pointerdown",e=>{
    if(!mode||!ready||active||e.button!==0)return;
    e.preventDefault();
    const p=xy(e),mapped=point(p.x,p.y);
    if(tool==="pen"&&!mapped)return;
    active={id:e.pointerId,tool,before:clone(strokes()),changed:false,last:p};
    if(tool==="pen"){
      const s={color:$("traceColor").value,width:Number($("traceWidth").value),points:[mapped]};
      active.stroke=s;state.strokes.push(s);active.changed=true;
    }else erase(p);
    canvas.setPointerCapture(e.pointerId);controls();render();
  });
  canvas.addEventListener("pointermove",move);
  for(const name of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(name,finish);
  $("traceToggle").onclick=()=>setMode(!mode);
  $("tracePen").onclick=()=>{finish();tool="pen";controls();};
  $("traceErase").onclick=()=>{finish();tool="erase";controls();};
  $("traceUndo").onclick=undo;$("traceRedo").onclick=redo;
  $("traceClear").onclick=()=>{finish();if(!ready||!strokes().length)return;checkpoint();state.strokes=[];controls();render();};
  document.addEventListener("keydown",e=>{
    if(!mode||!ready||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();e.shiftKey?redo():undo();}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="y"){e.preventDefault();redo();}
    if(e.key==="Escape"&&!$("traceDialog").open)setMode(false);
  });
  document.addEventListener("trace:loading",()=>{finish();ready=false;controls();render();});
  document.addEventListener("trace:error",()=>{ready=false;controls();render();});
  function setLoadedView(view){
    context=view.context;
    const key=keyOf(context);
    if(!drafts.has(key))drafts.set(key,{strokes:[],undo:[],redo:[]});
    state=drafts.get(key);ready=view.hasBars;controls();render();
  }
  document.addEventListener("trace:loaded",e=>setLoadedView(e.detail));
  // The initial HTTP request may finish before this script is downloaded.
  if(traceLoadedView)setLoadedView(traceLoadedView);

  let dbPromise;
  function database(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      const request=indexedDB.open("tx-kbar-tracing",1);
      request.onupgradeneeded=()=>request.result.createObjectStore("records",{keyPath:"id"});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(new Error("請關閉其他使用此網站的分頁後重試"));
    }).catch(error=>{dbPromise=null;throw error;});
    return dbPromise;
  }
  async function dbAction(mode,fn){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("records",mode);
      const req=fn(tx.objectStore("records"));
      tx.oncomplete=()=>resolve(req.result);
      tx.onerror=()=>reject(tx.error||req.error);
      tx.onabort=()=>reject(tx.error||new Error("儲存交易已取消"));
    });
  }
  function filename(record){
    const c=record.context;
    return ("描圖_"+c.symbol+"_"+c.date+"_"+c.session+"_"+c.resolution+"m_"+record.createdAt.replace(/[:.]/g,"-")+".png").replace(/[\\/:*?"<>|]/g,"_");
  }
  function download(record){
    const url=URL.createObjectURL(record.png),a=document.createElement("a");
    a.href=url;a.download=filename(record);document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function pngBlob(){
    return new Promise((resolve,reject)=>{
      canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("無法匯出圖片")),"image/png");
    });
  }
  $("traceSave").onclick=async()=>{
    finish();
    if(!ready||!strokes().length||saving)return;
    saving=true;controls();render();
    const record={
      id:typeof crypto.randomUUID==="function"?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2),
      createdAt:new Date().toISOString(),context:clone(context),strokes:clone(strokes()),
      range:scale.getVisibleLogicalRange()
    };
    try{
      record.png=await pngBlob();
      try{await dbAction("readwrite",store=>store.put(record));}
      catch(e){download(record);alert("PNG 已匯出，但本機紀錄儲存失敗："+e.message);return;}
      download(record);notice("已儲存並匯出 PNG");setStatus("描圖紀錄已儲存，PNG 已匯出");
    }catch(e){alert("匯出失敗："+e.message);}
    finally{saving=false;controls();}
  };
  const dialog=$("traceDialog"),recordsEl=$("traceRecords");
  let historyUrls=[];
  function releasePreviews(){historyUrls.forEach(u=>URL.revokeObjectURL(u));historyUrls=[];}
  dialog.addEventListener("close",releasePreviews);
  $("traceClose").onclick=()=>dialog.close();
  function button(label,handler){
    const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=handler;return b;
  }
  async function restore(record){
    // Ask before replacing unsaved drawings in the destination view.
    const existing=drafts.get(keyOf(record.context));
    if(existing?.strokes.length&&!confirm("開啟紀錄會取代此交易日的目前描圖，確定？"))return;
    const c=record.context;
    const symbol=$("symbol");
    if(!Array.from(symbol.options).some(o=>o.value===c.symbol)){alert("此商品已不在資料庫中，可下載原始 PNG。");return;}
    symbol.value=c.symbol;$("session").value=c.session;
    const radio=Array.from(document.querySelectorAll("input[name='res']")).find(r=>r.value===c.resolution);
    if(!radio){alert("此週期已不支援");return;}
    radio.checked=true;
    try{
      await loadDates();
      if(!dates.includes(c.date)){alert("此交易日已不在資料庫中，可下載原始 PNG。");return;}
      $("date").value=c.date;
      if(!await loadBars()||!ready||keyOf(context)!==keyOf(c)){alert("無法載入此筆行情，可下載原始 PNG。");return;}
      state.strokes=clone(record.strokes);state.undo=[];state.redo=[];
      if(record.range&&finite(record.range.from)&&finite(record.range.to)&&record.range.to>record.range.from)scale.setVisibleLogicalRange(record.range);
      dialog.close();setMode(true);render();notice("已開啟紀錄");
    }catch(e){alert("無法開啟紀錄："+e.message);}
  }
  async function history(){
    releasePreviews();recordsEl.textContent="載入中…";
    if(!dialog.open)dialog.showModal();
    try{
      const records=await dbAction("readonly",store=>store.getAll());
      if(!dialog.open)return;
      records.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
      recordsEl.textContent="";
      if(!records.length){recordsEl.textContent="還沒有練習紀錄。描圖後按「紀錄並匯出」即可保存。";return;}
      for(const record of records){
        const row=document.createElement("div");row.className="traceRecord";
        const img=document.createElement("img");img.alt="描圖預覽";
        img.src=URL.createObjectURL(record.png);historyUrls.push(img.src);
        const details=document.createElement("div"),title=document.createElement("strong"),meta=document.createElement("small");
        const c=record.context;
        title.textContent=c.symbol+" "+c.date+" "+c.resolution+" 分 K";
        meta.textContent=({day:"日盤",night:"夜盤",all:"全部"}[c.session]||c.session)+" · "+new Date(record.createdAt).toLocaleString("zh-TW")+" · "+record.strokes.length+" 筆";
        details.append(title,meta,button("開啟",()=>restore(record)),button("下載 PNG",()=>download(record)),button("刪除",async()=>{
          if(!confirm("確定刪除此筆練習紀錄？"))return;
          try{await dbAction("readwrite",store=>store.delete(record.id));await history();}catch(e){alert("刪除失敗："+e.message);}
        }));
        row.append(img,details);recordsEl.append(row);
      }
    }catch(e){recordsEl.textContent="無法讀取本機紀錄："+e.message;}
  }
  $("traceHistory").onclick=history;
  controls();
})();
