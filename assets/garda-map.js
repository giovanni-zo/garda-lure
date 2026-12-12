/* Garda Lure v7 map: 2D chart and 3D views built for shore fishing.
   Depth model: assets/garda-lake-model.js (estimated, not surveyed). Terrain: Copernicus DEM. Shore features: OSM. */
(function(){
'use strict';
const lake=window.GardaLakeData,shore=window.GardaShore,panel=$('bathymetryPanel');
if(!lake||!shore||!panel||!window.GardaModel)return;
const M=GardaModel.create(lake,shore),R=shore.raster,ST=shore.stations;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt1=v=>v==null?'—':(v<10?v.toFixed(1):Math.round(v)).toString().replace('.',',');

// keep older code working: one geometry and one depth source for the whole app
pointInLake=(lon,lat)=>M.inLake(lon,lat);
pointInPoly=(lon,lat,poly)=>poly?false:M.inLake(lon,lat);
bathymetryDepth=(lon,lat)=>M.rasterDepth(lon,lat);
shoreDistanceKm=(lon,lat)=>{const [x,y]=M.toKm(lon,lat);return M.shoreDistKm(x,y);};
updateMapPointSummary=function(){};updateClickInfo=function(){};

// ---------- markup ----------
const old=panel.querySelector('.map-layout'),legacy=panel.querySelector('.map-controls');
if(legacy)legacy.hidden=true;
panel.querySelector('#mapIntro').textContent='Tocca la riva dove vuoi pescare: vedi quanto è profondo a 10, 20, 30, 40 e 60 m di lancio, che fondale c’è e cosa trovi sulla sponda.';
$('mapInfo').textContent='';
const ui=document.createElement('div');ui.className='gm';
ui.innerHTML=`
<div class="gm-bar">
  <div class="gm-switch" role="tablist" aria-label="Vista">
    <button id="gm2d" role="tab" aria-selected="true" type="button">Mappa</button>
    <button id="gm3d" role="tab" aria-selected="false" type="button">Lago 3D</button>
    <button id="gmSpot" role="tab" aria-selected="false" type="button" disabled>Spot 3D</button>
  </div>
  <select id="gmArea" aria-label="Zona del lago">
    <option value="all">Tutto il Garda</option><option value="north">Alto Garda · Riva, Torbole, Limone, Malcesine</option>
    <option value="center">Centro · Gargnano, Brenzone, Torri</option><option value="salo">Salò, Gardone, Manerba</option>
    <option value="southeast">Garda, Bardolino, Lazise</option><option value="south">Desenzano, Sirmione, Peschiera</option></select>
  <div class="gm-zoom"><button id="gmIn" type="button" aria-label="Ingrandisci">+</button><button id="gmOut" type="button" aria-label="Riduci">−</button><button id="gmReset" type="button" aria-label="Vista iniziale">⟲</button></div>
</div>
<div class="gm-stage">
  <canvas id="gmCanvas" aria-label="Mappa del Lago di Garda con profondità e tipo di riva"></canvas>
  <div id="gm3dPane" hidden>
    <model-viewer id="gardaLakeModel" camera-controls disable-tap interaction-prompt="none" shadow-intensity="0" exposure="1.05" environment-image="neutral" field-of-view="30deg" min-camera-orbit="auto 12deg auto" max-camera-orbit="auto 84deg auto" alt="Lago di Garda in 3D con montagne e fondale"></model-viewer>
    <div class="gm-compass" id="gmCompass" aria-hidden="true"><span>N</span></div>
    <div class="gm-loading" id="gmLoading">Caricamento 3D…</div>
    <div class="gm-hint" id="gm3dHint"></div>
  </div>
  <div class="gm-legend" id="gmLegend"></div>
</div>
<div class="gm-card" id="gmCard"><div class="gm-empty"><strong>Tocca la riva</strong><span>Scegli un punto della sponda: vedrai il profilo del fondale dove lanci.</span></div></div>
<canvas id="bathymetryCanvas" hidden width="1" height="1"></canvas><div id="clickInfo" hidden></div>
<p class="gm-source">Coste e moli © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · Rilievo Copernicus DEM GLO-30 © DLR/Airbus, UE/ESA · Profondità stimate da un modello (non rilievo): controlla sempre con il piombo.</p>`;
if(old)old.replaceWith(ui);else panel.appendChild(ui);
const canvas=$('gmCanvas'),ctx=canvas.getContext('2d'),stage=ui.querySelector('.gm-stage'),card=$('gmCard'),viewer=$('gardaLakeModel');

// ---------- colours ----------
const BANDS=[[2,'#d4efe2'],[5,'#a9dfd2'],[10,'#86d0c4'],[20,'#4fb3bd'],[50,'#2a8fb0'],[100,'#1f6f98'],[200,'#18527c'],[400,'#103a5e']];
const bandColor=d=>BANDS.find(b=>d<b[0])[1];
const CAST_CLASSES=[[2,'#d9b45a','sotto 2 m'],[5,'#8fcf9b','2–5 m'],[10,'#2aa198','5–10 m'],[999,'#5b3f8c','oltre 10 m']];
const castColor=d=>d==null||d<0?'#9aa5a8':CAST_CLASSES.find(c=>d<c[0])[1];
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const LAND=[[0,[214,221,186]],[80,[172,192,140]],[300,[132,162,108]],[700,[146,150,112]],[1200,[166,154,132]],[1700,[190,186,178]],[2400,[240,240,236]]];
function landRGB(h){for(let i=1;i<LAND.length;i++)if(h<=LAND[i][0]){const a=LAND[i-1],b=LAND[i],f=(h-a[0])/(b[0]-a[0]);return a[1].map((v,k)=>v+(b[1][k]-v)*f);}return LAND.at(-1)[1];}

// ---------- rasters ----------
let base=null,depthArr=null,landArr=null;
function decode(src,max,alpha){return new Promise(res=>{const img=new Image();img.onload=()=>{const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0);const d=x.getImageData(0,0,c.width,c.height).data,out=new Float32Array(c.width*c.height);for(let i=0;i<out.length;i++){const v=d[i*4]/255;out[i]=alpha&&d[i*4+3]<128?-1:v*v*max;}res(out);};img.onerror=()=>res(null);img.src=src;});}
Promise.all([decode('./assets/garda-depth.png?v=7.0',R.depthMax,true),decode('./assets/garda-land.png?v=7.0',R.landMax,false)]).then(([d,l])=>{
  if(!d||!l)return;depthArr=d;landArr=l;M.setRasters(d,l);
  const c=document.createElement('canvas');c.width=R.nx;c.height=R.ny;const x=c.getContext('2d'),img=x.createImageData(R.nx,R.ny),px=img.data;
  const cell=(R.bounds[2]-R.bounds[0])*shore.scale[0]*1000/(R.nx-1);
  for(let y=0;y<R.ny;y++)for(let i=0;i<R.nx;i++){const k=y*R.nx+i,o=k*4,z=d[k];let rgb;
    if(z>=0)rgb=hex(bandColor(z));
    else{const h=l[k],hx=(l[k+(i<R.nx-1?1:0)]-l[k-(i>0?1:0)])/(2*cell),hy=(l[k+(y<R.ny-1?R.nx:0)]-l[k-(y>0?R.nx:0)])/(2*cell);const shade=Math.max(.55,Math.min(1.18,.86+.9*((-hx-hy)/Math.sqrt(1+hx*hx+hy*hy))));rgb=landRGB(h).map(v=>Math.min(255,v*shade));}
    px[o]=rgb[0];px[o+1]=rgb[1];px[o+2]=rgb[2];px[o+3]=255;}
  x.putImageData(img,0,0);base=c;draw();
});

// ---------- 2D view ----------
const AREAS={all:null,north:[10.72,45.74,10.89,45.89],center:[10.62,45.60,10.82,45.76],salo:[10.50,45.53,10.63,45.64],southeast:[10.66,45.47,10.77,45.60],south:[10.50,45.435,10.72,45.53]};
const full=[lake.bounds[0]-.01,lake.bounds[1]-.006,lake.bounds[2]+.01,lake.bounds[3]+.006];
let view={cx:(full[0]+full[2])/2,cy:(full[1]+full[3])/2,kmPerPx:.1},W=0,H=0,selected=null,mode='2d';
const kmX=shore.scale[0],kmY=shore.scale[1];
function fit(b){const w=(b[2]-b[0])*kmX,h=(b[3]-b[1])*kmY;view={cx:(b[0]+b[2])/2,cy:(b[1]+b[3])/2,kmPerPx:Math.max(w/W,h/H)*1.04};}
const toXY=(lon,lat)=>[W/2+(lon-view.cx)*kmX/view.kmPerPx,H/2-(lat-view.cy)*kmY/view.kmPerPx];
const toLL=(x,y)=>[view.cx+(x-W/2)*view.kmPerPx/kmX,view.cy-(y-H/2)*view.kmPerPx/kmY];
function resize(){const r=stage.getBoundingClientRect();W=Math.max(280,r.width);H=Math.round(Math.min(window.innerHeight*.78,Math.max(460,W*1.05)));canvas.style.height=H+'px';const dpr=Math.min(2,devicePixelRatio||1);canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);}
function path(ring){ctx.beginPath();ring.forEach((p,i)=>{const [x,y]=toXY(p[0],p[1]);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();}
function contours(){if(!depthArr)return;const span=view.kmPerPx*W,levels=span<5?[2,5,10,15,20,30,50,100]:span<15?[5,10,20,50,100,200]:[10,50,100,200,300];
  const [lon0,lat1]=toLL(0,0),[lon1,lat0]=toLL(W,H),gx=v=>(v-R.bounds[0])/(R.bounds[2]-R.bounds[0])*(R.nx-1),gy=v=>(R.bounds[3]-v)/(R.bounds[3]-R.bounds[1])*(R.ny-1);
  const x0=Math.max(0,Math.floor(gx(lon0))),x1=Math.min(R.nx-2,Math.ceil(gx(lon1))),y0=Math.max(0,Math.floor(gy(lat1))),y1=Math.min(R.ny-2,Math.ceil(gy(lat0)));
  const step=Math.max(1,Math.ceil(Math.sqrt((x1-x0)*(y1-y0)/160000)));
  const P=(i,j)=>toXY(R.bounds[0]+i/(R.nx-1)*(R.bounds[2]-R.bounds[0]),R.bounds[3]-j/(R.ny-1)*(R.bounds[3]-R.bounds[1]));
  ctx.lineWidth=span<5?.9:.6;
  for(const L of levels){ctx.strokeStyle=L%50===0||L===10?'#0d3b5ccc':'#0d3b5c66';ctx.beginPath();
    for(let j=y0;j<y1;j+=step)for(let i=x0;i<x1;i+=step){const i2=Math.min(i+step,R.nx-1),j2=Math.min(j+step,R.ny-1),z=[depthArr[j*R.nx+i],depthArr[j*R.nx+i2],depthArr[j2*R.nx+i2],depthArr[j2*R.nx+i]];
      if(z.some(v=>v<0))continue;const c=[[i,j],[i2,j],[i2,j2],[i,j2]],hits=[];for(let a=0;a<4;a++){const b=(a+1)%4;if((z[a]<L)!==(z[b]<L)){const f=(L-z[a])/(z[b]-z[a]);hits.push(P(c[a][0]+f*(c[b][0]-c[a][0]),c[a][1]+f*(c[b][1]-c[a][1])));}}
      for(let h=0;h+1<hits.length;h+=2){ctx.moveTo(hits[h][0],hits[h][1]);ctx.lineTo(hits[h+1][0],hits[h+1][1]);}}
    ctx.stroke();}}
const TOWNS=[['Riva',10.841,45.886],['Torbole',10.874,45.872],['Limone',10.792,45.813],['Malcesine',10.809,45.764],['Brenzone',10.765,45.707],['Gargnano',10.662,45.689],['Torri',10.687,45.611],['Toscolano',10.607,45.640],['Gardone',10.566,45.622],['Salò',10.522,45.607],['Garda',10.709,45.577],['Bardolino',10.722,45.549],['Manerba',10.552,45.553],['Lazise',10.733,45.506],['Moniga',10.538,45.528],['Desenzano',10.540,45.470],['Sirmione',10.607,45.494],['Peschiera',10.690,45.440],['Campione',10.751,45.756],['San Felice',10.551,45.585]];
let drawQueued=false;const queue=()=>{if(!drawQueued){drawQueued=true;requestAnimationFrame(()=>{drawQueued=false;draw();});}};
function draw(){
  if(mode!=='2d'||panel.classList.contains('hidden')||!W)return;
  ctx.fillStyle='#dfe4cf';ctx.fillRect(0,0,W,H);
  if(base){const [ax,ay]=toXY(R.bounds[0],R.bounds[3]),[bx,by]=toXY(R.bounds[2],R.bounds[1]);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(base,ax,ay,bx-ax,by-ay);}
  else{ctx.fillStyle='#6fc0cc';path(lake.outer);ctx.fill();}
  ctx.save();path(lake.outer);ctx.clip();contours();ctx.restore();
  ctx.strokeStyle='#1d3c34';ctx.lineWidth=1.1;path(lake.outer);ctx.stroke();for(const h of lake.holes){path(h);ctx.stroke();}
  const span=view.kmPerPx*W;
  // shore band: how deep it is at a 30 m cast
  ctx.lineCap='round';ctx.lineWidth=span<4?7:span<12?5:3.2;
  for(let i=1;i<M.pts.length;i++){const a=M.pts[i-1],b=M.pts[i];if(a.ring!==b.ring)continue;const [x1,y1]=toXY(a.lon,a.lat),[x2,y2]=toXY(b.lon,b.lat);if(Math.max(x1,x2)<-10||Math.min(x1,x2)>W+10||Math.max(y1,y2)<-10||Math.min(y1,y2)>H+10)continue;
    ctx.strokeStyle=castColor(M.depthAtCast(a,30));ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();}
  // piers, breakwaters and harbours from OSM
  if(span<9){ctx.lineCap='butt';for(const s of shore.structures){ctx.strokeStyle=s.k==='pier'?'#3b3a36':'#6b5b45';ctx.lineWidth=s.k==='pier'?(span<3?3:2):1.2;ctx.beginPath();s.g.forEach((p,i)=>{const [x,y]=toXY(p[0],p[1]);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();}}
  // towns
  ctx.font='600 12px system-ui,sans-serif';ctx.textBaseline='middle';const used=[];
  for(const [n,lon,lat] of TOWNS){const [x,y]=toXY(lon,lat);if(x<4||x>W-4||y<10||y>H-10||used.some(u=>Math.hypot(u[0]-x,u[1]-y)<34))continue;used.push([x,y]);const tw=ctx.measureText(n).width,tx=Math.max(4,Math.min(W-tw-4,lon<10.66?x-tw-8:x+8));
    ctx.fillStyle='#22352f';ctx.beginPath();ctx.arc(x,y,2.6,0,7);ctx.fill();ctx.lineWidth=4;ctx.strokeStyle='#f7f6ee';ctx.strokeText(n,tx,y);ctx.fillText(n,tx,y);}
  // selected shore point with the cast line and ticks
  if(selected){const p=selected,[x,y]=toXY(p.lon,p.lat),pxPerM=1/(view.kmPerPx*1000),dir=[p.n[0],-p.n[1]];
    const len=Math.max(26,60*pxPerM);ctx.strokeStyle='#fff';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+dir[0]*len,y+dir[1]*len);ctx.stroke();ctx.strokeStyle='#e4572e';ctx.lineWidth=2.5;ctx.stroke();
    if(60*pxPerM>40){ctx.font='700 11px system-ui';for(const m of [20,40,60]){const tx=x+dir[0]*m*pxPerM,ty=y+dir[1]*m*pxPerM,d=M.depthAtCast(p,m);ctx.fillStyle='#e4572e';ctx.beginPath();ctx.arc(tx,ty,3.5,0,7);ctx.fill();const t=d==null?'':fmt1(d)+' m';ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.strokeText(t,tx+7,ty);ctx.fillStyle='#7a2914';ctx.fillText(t,tx+7,ty);}}
    ctx.fillStyle='#e4572e';ctx.strokeStyle='#fff';ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(x,y,7,0,7);ctx.fill();ctx.stroke();}
  // north and scale
  ctx.fillStyle='#22352f';ctx.font='800 13px system-ui';ctx.fillText('N ↑',W-40,20);
  const km=view.kmPerPx*W*.25,nice=[.05,.1,.2,.5,1,2,5,10].reduce((a,b)=>Math.abs(b-km)<Math.abs(a-km)?b:a),px=nice/view.kmPerPx;
  ctx.fillRect(14,H-18,px,3);ctx.font='600 11px system-ui';ctx.fillText(nice<1?nice*1000+' m':nice+' km',14,H-30);
}
function legend(){const l=$('gmLegend');if(mode==='2d')l.innerHTML='<strong>Profondità a 30 m dalla riva</strong>'+CAST_CLASSES.map(c=>`<span><i style="background:${c[1]}"></i>${c[2]}</span>`).join('')+'<em>Linee nel lago: isobate stimate · nero: moli e dighe</em>';
  else l.innerHTML='<strong>Fondale</strong>'+[[2,'0–2'],[5,'2–5'],[10,'5–10'],[20,'10–20'],[50,'20–50'],[100,'50–100'],[400,'100+']].map(([d,t])=>`<span><i style="background:${bandColor(d-.01)}"></i>${t} m</span>`).join('')+(mode==='spot'?'<em>Profondità ×2, terra in scala reale · linea bianca: riva · rosso: distanze di lancio</em>':'<em>Rilievo ×2 · montagne Copernicus DEM</em>');}

// interaction: drag to pan, wheel / pinch to zoom around the pointer, tap to pick the shore
const pointers=new Map();let gesture=null;
canvas.style.touchAction='none';
function zoomAt(f,x,y){const [lon,lat]=toLL(x,y);view.kmPerPx=Math.max(.0015,Math.min(.2,view.kmPerPx*f));const [lon2,lat2]=toLL(x,y);view.cx+=lon-lon2;view.cy+=lat-lat2;queue();}
canvas.addEventListener('wheel',e=>{e.preventDefault();const r=canvas.getBoundingClientRect();zoomAt(e.deltaY>0?1.18:.85,e.clientX-r.left,e.clientY-r.top);},{passive:false});
canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);gesture={start:[e.clientX,e.clientY],moved:0,view:{...view},dist:pointers.size===2?dist2():0,t:performance.now()};});
function dist2(){const p=[...pointers.values()];return Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1]);}
canvas.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId)||!gesture)return;const prev=pointers.get(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);
  if(pointers.size===2){const d=dist2();if(gesture.dist){const r=canvas.getBoundingClientRect(),p=[...pointers.values()];zoomAt(gesture.dist/d,(p[0][0]+p[1][0])/2-r.left,(p[0][1]+p[1][1])/2-r.top);}gesture.dist=d;gesture.moved=99;return;}
  const dx=e.clientX-prev[0],dy=e.clientY-prev[1];gesture.moved+=Math.abs(dx)+Math.abs(dy);view.cx-=dx*view.kmPerPx/kmX;view.cy+=dy*view.kmPerPx/kmY;queue();});
function up(e){if(!pointers.has(e.pointerId))return;pointers.delete(e.pointerId);if(gesture&&pointers.size===0){if(gesture.moved<8&&performance.now()-gesture.t<700){const r=canvas.getBoundingClientRect();pick(...toLL(e.clientX-r.left,e.clientY-r.top),24*view.kmPerPx);}gesture=null;}}
canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);gesture=null;});
canvas.addEventListener('keydown',e=>{const k={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];if(k){e.preventDefault();view.cx+=k[0]*40*view.kmPerPx/kmX;view.cy+=k[1]*40*view.kmPerPx/kmY;queue();}if(e.key==='+'||e.key==='=')zoomAt(.8,W/2,H/2);if(e.key==='-')zoomAt(1.25,W/2,H/2);});
canvas.tabIndex=0;

// ---------- picking and the shore card ----------
function pick(lon,lat,tolKm){const p=M.nearestShore(lon,lat,Math.max(.35,tolKm*1.5));
  if(p){select(p);return;}
  const d=M.rasterDepth(lon,lat);card.innerHTML=d==null?'<div class="gm-empty"><strong>Sei sulla terraferma</strong><span>Tocca più vicino alla riva.</span></div>':`<div class="gm-empty"><strong>Lago aperto · circa ${Math.round(d)} m</strong><span>Troppo lontano da riva per un lancio. Tocca la sponda per il profilo da riva.</span></div>`;}
const FEAT_LABELS=[[1,'Molo / diga'],[2,'Porto'],[4,'Spiaggia / ciottoli'],[8,'Parete rocciosa'],[16,'Roccia affiorante'],[32,'Foce / immissario'],[64,'Scivolo barche'],[128,'Zona balneazione']];
function profileSVG(p){const w=320,h=150,pad=[34,12,18,26],maxM=80,ds=[0,...ST.filter(s=>s<=maxM).map(s=>M.depthAtCast(p,s))],ms=[0,...ST.filter(s=>s<=maxM)],valid=ds.map(v=>v==null?null:Math.max(0,v));
  const maxD=Math.max(4,...valid.filter(v=>v!=null))*1.1,X=m=>pad[0]+m/maxM*(w-pad[0]-pad[1]),Y=d=>pad[2]+d/maxD*(h-pad[2]-pad[3]);
  const line=ms.map((m,i)=>valid[i]==null?null:[X(m),Y(valid[i])]).filter(Boolean),area='M'+X(0)+','+Y(0)+' '+line.map(q=>'L'+q.join(',')).join(' ')+` L${line.at(-1)[0]},${h-pad[3]} L${X(0)},${h-pad[3]} Z`;
  const ticks=[0,maxD/2,maxD].map(d=>`<text x="${pad[0]-6}" y="${Y(d)+4}" text-anchor="end">${Math.round(d)} m</text><line x1="${pad[0]}" x2="${w-pad[1]}" y1="${Y(d)}" y2="${Y(d)}" class="g"/>`).join('');
  const casts=[20,40,60].map(m=>{const d=M.depthAtCast(p,m);return d==null?'':`<line x1="${X(m)}" x2="${X(m)}" y1="${Y(0)}" y2="${Y(d)}" class="c"/><circle cx="${X(m)}" cy="${Y(d)}" r="3.5"/><text x="${X(m)}" y="${h-8}" text-anchor="middle">${m} m</text>`;}).join('');
  return `<svg viewBox="0 0 ${w} ${h}" class="gm-profile" role="img" aria-label="Profilo del fondale da riva fino a 80 metri"><rect x="${pad[0]}" y="${Y(0)-pad[2]}" width="${w-pad[0]-pad[1]}" height="${pad[2]}" class="air"/><path d="${area}" class="water"/><path d="M${X(0)},${Y(0)} ${line.map(q=>'L'+q.join(',')).join(' ')}" class="bed"/>${ticks}${casts}<text x="${X(0)}" y="${Y(0)-5}" class="you">riva</text></svg>`;}
function summary(p){const out=[],to3=M.castToDepth(p,3),to6=M.castToDepth(p,6),d30=M.depthAtCast(p,30);
  if(p.cls===5)out.push('Porto o molo: fondale artificiale di qualche metro, spesso con massi e pali. Rispetta divieti e ormeggi.');
  else if(p.W<=8)out.push('Il fondale scende quasi subito dalla riva: si pesca in verticale anche a pochi metri.');
  else out.push(`Beina (fondale basso) per circa ${Math.round(p.W)} m, poi lo scalino scende più deciso.`);
  if(p.cls===6)out.push('Foce: acqua più fredda e torbida dopo la pioggia, cono di detriti che cala ripido al bordo.');
  out.push(d30==null?'A 30 m il lancio esce dalla sponda: cambia direzione.':`Con un lancio di 30 m peschi su circa ${fmt1(d30)} m.`);
  out.push(to6!=null?`Arrivi a 6 m con un lancio di circa ${Math.round(to6)} m.`:to3!=null?`Arrivi a 3 m con circa ${Math.round(to3)} m di lancio; 6 m sono oltre i 100 m.`:'Secca estesa: oltre 100 m resta sotto i 3 m.');
  return out;}
function select(p){selected=p;$('gmSpot').disabled=false;
  const feats=FEAT_LABELS.filter(f=>p.flags&f[0]).map(f=>`<span>${f[1]}</span>`).join('');
  const rows=[10,20,30,40,60].map(m=>{const d=M.depthAtCast(p,m);return `<div><small>${m} m</small><strong style="--c:${castColor(d)}">${d==null?'—':fmt1(d)+' m'}</strong></div>`;}).join('');
  card.innerHTML=`<div class="gm-card-head"><div><span class="eyebrow">Da riva · ${esc(shore.names[p.place])}</span><h3>${esc(shore.classes[p.cls])}</h3></div><div class="gm-actions"><button type="button" id="gmSpotBtn">Vedi in 3D</button><button type="button" id="gmUse" class="primary">Usa nei consigli</button></div></div>
  <div class="gm-casts">${rows}</div>${profileSVG(p)}<ul class="gm-notes">${summary(p).map(s=>`<li>${esc(s)}</li>`).join('')}</ul>${feats?`<div class="gm-feats">${feats}</div>`:''}
  <p class="gm-warn">Stima da modello: pendenza del versante (Copernicus) e tipo di riva (OSM). Verifica con un piombo prima di scegliere l’esca.</p>`;
  $('gmSpotBtn').onclick=()=>setMode('spot');$('gmUse').onclick=()=>useSpot(p);
  queue();if(mode==='spot')buildSpot();else if(mode==='3d')townHotspots();}
function useSpot(p){const key=shore.keys&&shore.keys[p.place],set=(id,v)=>{const el=$(id);if(el&&[...(el.options||[{value:v}])].some(o=>o.value===String(v)))el.value=v;};
  if(key&&LOCATIONS[key])set('location',key);
  const st=['sand','sand','rock','drop','cliff','harbor','river'][p.cls];set('structure',p.cls<=1&&(p.flags&16)?'rock':st);
  const bottom=M.depthAtCast(p,40)??M.depthAtCast(p,20);if(bottom!=null&&$('bottomDepth'))$('bottomDepth').value=Math.min(30,Math.round(bottom*2)/2);
  const drop=M.castToDepth(p,Math.max(3,p.HE+1));if(drop!=null&&$('dropDistance'))$('dropDistance').value=Math.max(3,Math.min(110,Math.round(drop)));
  if(typeof maybeAutoHabitat==='function')maybeAutoHabitat();if(typeof runSimulation==='function')runSimulation();
  const nav=[...document.querySelectorAll('.simple-nav button')].find(b=>/consigli/i.test(b.textContent));if(nav)nav.click();window.scrollTo({top:0,behavior:'smooth'});}

// ---------- 3D ----------
let viewerLoaded=false,lakeLoaded=false,spotURL=null;
function loadViewer(){if(viewerLoaded)return;viewerLoaded=true;const s=document.createElement('script');s.type='module';s.src='./vendor/model-viewer.min.js';s.onerror=()=>{$('gmLoading').textContent='3D non disponibile su questo browser: usa la mappa.';};document.head.appendChild(s);}
let pendingCamera=null;
function camera(c){pendingCamera=c;applyCamera();}
function applyCamera(){const c=pendingCamera;if(!c)return;viewer.minCameraOrbit=c.min;viewer.maxCameraOrbit=c.max;viewer.cameraTarget=c.target;viewer.cameraOrbit=c.orbit;viewer.fieldOfView='30deg';if(viewer.jumpCameraToGoal)viewer.jumpCameraToGoal();}
viewer.addEventListener('load',()=>{$('gmLoading').hidden=true;applyCamera();});
viewer.addEventListener('error',()=>{$('gmLoading').hidden=false;$('gmLoading').textContent='Impossibile caricare il 3D. La mappa resta disponibile.';});
viewer.addEventListener('camera-change',()=>{const o=viewer.getCameraOrbit&&viewer.getCameraOrbit();if(o)$('gmCompass').style.transform=`rotate(${o.theta}rad)`;});
const sceneXZ=(lon,lat)=>{const [x,y]=M.toKm(lon,lat);return [x,-y];};
function declutter(){const els=[...viewer.querySelectorAll('.gm-tag,.gm-town')],kept=[];for(const e of els){e.classList.remove('gm-hide');}
  for(const e of els){const r=e.getBoundingClientRect();if(!r.width)continue;if(kept.some(k=>r.left<k.right+2&&r.right>k.left-2&&r.top<k.bottom+1&&r.bottom>k.top-1))e.classList.add('gm-hide');else kept.push(r);}}
let declutterT=0;viewer.addEventListener('camera-change',()=>{clearTimeout(declutterT);declutterT=setTimeout(declutter,120);});
function townHotspots(){viewer.querySelectorAll('.gm-town,.gm-tag').forEach(e=>e.remove());if(mode!=='3d')return;
  if(selected){const [x,z]=sceneXZ(selected.lon,selected.lat),b=document.createElement('div');b.className='gm-tag you';b.slot='hotspot-sel';b.dataset.position=`${x}m .15m ${z}m`;b.dataset.normal='0m 1m 0m';b.textContent='Spot scelto';viewer.appendChild(b);}
  for(const [n,lon,lat] of TOWNS){const [x,z]=sceneXZ(lon,lat),b=document.createElement('div');b.className='gm-town';b.slot='hotspot-'+n.replace(/\W/g,'');b.dataset.position=`${x}m ${(M.landHeight(lon,lat)/1000*2+.12).toFixed(3)}m ${z}m`;b.dataset.normal='0m 1m 0m';b.textContent=n;viewer.appendChild(b);}}
function frameLake(){const b=AREAS[$('gmArea').value]||full,[x0,z0]=sceneXZ(b[0],b[1]),[x1,z1]=sceneXZ(b[2],b[3]),span=Math.max(Math.abs(x1-x0),Math.abs(z1-z0));
  const r=viewer.getBoundingClientRect(),aspect=r.width&&r.height?r.width/r.height:1.4,ew=Math.abs(x1-x0),en=Math.abs(z1-z0);
  // Portrait phones: look more from above so the long north-south lake fills the height.
  // model-viewer applies the 30° field of view to the narrower side of the viewer.
  const pitch=aspect<.85?34:50,t=Math.tan(15*Math.PI/180),tanV=aspect<1?t/aspect:t,tanH=aspect<1?t:t*aspect;
  const fit=Math.max(en*Math.cos(pitch*Math.PI/180)/(2*tanV),ew/(2*tanH))*1.18;
  const zc=(z0+z1)/2+Math.sign(z0-z1||1)*en*.07; // leave room for the legend at the bottom
  camera({target:`${(x0+x1)/2}m 0m ${zc}m`,orbit:`0deg ${pitch}deg ${Math.max(4,fit)}m`,min:'auto 12deg 1.5m',max:'auto 84deg 140m'});}
function showLake(){if(!lakeLoaded||viewer.src!==new URL('./assets/lake-garda-v7.glb?v=7.0',location.href).href){$('gmLoading').hidden=false;$('gmLoading').textContent='Caricamento 3D…';viewer.src='./assets/lake-garda-v7.glb?v=7.0';lakeLoaded=true;}
  townHotspots();frameLake();$('gm3dHint').textContent='Trascina per ruotare · pizzica per zoom · tocca la riva per il profilo';}
let vdown=null;viewer.addEventListener('pointerdown',e=>{vdown=[e.clientX,e.clientY,performance.now()];});
viewer.addEventListener('pointerup',e=>{const ok=vdown&&Math.hypot(e.clientX-vdown[0],e.clientY-vdown[1])<7&&performance.now()-vdown[2]<600;vdown=null;if(!ok||!viewer.positionAndNormalFromPoint)return;const hit=viewer.positionAndNormalFromPoint(e.clientX,e.clientY);if(!hit)return;
  if(mode==='3d'){const lon=hit.position.x/kmX+shore.origin[0],lat=-hit.position.z/kmY+shore.origin[1];pick(lon,lat,.3);}});

// in-browser GLB for the close-up of one shore point (metres, true scale ×1.5 vertically)
function glb(prims,materials){const chunks=[],views=[],acc=[];let off=0;
  const add=(arr,type,comp,extra={})=>{const bytes=new Uint8Array(arr.buffer,arr.byteOffset,arr.byteLength),pad=(4-bytes.length%4)%4;chunks.push(bytes);if(pad)chunks.push(new Uint8Array(pad));views.push({buffer:0,byteOffset:off,byteLength:bytes.length});off+=bytes.length+pad;acc.push({bufferView:views.length-1,componentType:comp,count:arr.length/({VEC3:3,VEC4:4,SCALAR:1}[type]),type,...extra});return acc.length-1;};
  const meshes=prims.map(p=>{const at={};let mn=[Infinity,Infinity,Infinity],mx=[-Infinity,-Infinity,-Infinity];for(let i=0;i<p.pos.length;i+=3)for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],p.pos[i+k]);mx[k]=Math.max(mx[k],p.pos[i+k]);}
    at.POSITION=add(p.pos,'VEC3',5126,{min:mn,max:mx});if(p.nor)at.NORMAL=add(p.nor,'VEC3',5126);if(p.col)at.COLOR_0=add(p.col,'VEC4',5121,{normalized:true});const o={attributes:at,material:p.material,mode:p.mode??4};if(p.idx)o.indices=add(p.idx,'SCALAR',5125);return o;});
  const json={asset:{version:'2.0',generator:'Garda Lure spot view'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:meshes}],materials,buffers:[{byteLength:off}],bufferViews:views,accessors:acc,extensionsUsed:['KHR_materials_unlit']};
  let js=new TextEncoder().encode(JSON.stringify(json));const jp=(4-js.length%4)%4;if(jp){const t=new Uint8Array(js.length+jp).fill(32);t.set(js);js=t;}
  const total=12+8+js.length+8+off,out=new Uint8Array(total),dv=new DataView(out.buffer);dv.setUint32(0,0x46546C67,true);dv.setUint32(4,2,true);dv.setUint32(8,total,true);dv.setUint32(12,js.length,true);dv.setUint32(16,0x4E4F534A,true);out.set(js,20);
  let o=20+js.length;dv.setUint32(o,off,true);dv.setUint32(o+4,0x004E4942,true);o+=8;for(const c of chunks){out.set(c,o);o+=c.length;}return new Blob([out],{type:'model/gltf-binary'});}
function normals(pos,idx){const n=new Float32Array(pos.length);for(let i=0;i<idx.length;i+=3){const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3,ux=pos[b]-pos[a],uy=pos[b+1]-pos[a+1],uz=pos[b+2]-pos[a+2],vx=pos[c]-pos[a],vy=pos[c+1]-pos[a+1],vz=pos[c+2]-pos[a+2],nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;for(const k of [a,b,c]){n[k]+=nx;n[k+1]+=ny;n[k+2]+=nz;}}for(let i=0;i<n.length;i+=3){const l=(Math.hypot(n[i],n[i+1],n[i+2])||1)*(n[i+1]<0?-1:1);n[i]/=l;n[i+1]/=l;n[i+2]/=l;}return n;}
function buildSpot(){const p=selected;if(!p)return;const EX=2,size=260,step=4,N=size/step+1,[nx,ny]=p.n,tx=-ny,ty=nx,c0=60;
  const pos=new Float32Array(N*N*3),col=new Uint8Array(N*N*4),wet=new Uint8Array(N*N),toLLm=(e,n)=>[p.lon+e/1000/kmX,p.lat+n/1000/kmY];
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){const u=-size/2+i*step,v=-c0+j*step,e=u*tx+v*nx,n=u*ty+v*ny,[lon,lat]=toLLm(e,n),k=j*N+i;let y,rgb;
    const d=M.depthAt(lon,lat);if(d!=null){y=-d*EX;rgb=hex(bandColor(d));wet[k]=1;}else{const h=Math.max(.8,M.landHeight(lon,lat));y=Math.min(h,120);rgb=landRGB(h).map(v=>v*.92);}
    pos.set([e,y,-n],k*3);col.set([...rgb.map(v=>{const c=Math.max(0,Math.min(1,v/255));return Math.round(255*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4));}),255],k*4);}
  const idx=[],widx=[];for(let j=0;j<N-1;j++)for(let i=0;i<N-1;i++){const a=j*N+i,b=a+1,c=a+N+1,d=a+N;idx.push(a,c,b,a,d,c);if(wet[a]||wet[b]||wet[c]||wet[d])widx.push(a,c,b,a,d,c);}
  const I=new Uint32Array(idx),wpos=new Float32Array(pos);for(let k=0;k<N*N;k++)wpos[k*3+1]=Math.max(wpos[k*3+1],.05);
  // cast rings over the water and plumb lines with depth at 20/40/60 m
  const lines=[];for(const r of [10,20,30,40,60]){let prev=null;for(let a=0;a<=96;a++){const t=a/96*2*Math.PI,e=r*(Math.cos(t)*tx+Math.sin(t)*nx),n=r*(Math.cos(t)*ty+Math.sin(t)*ny),w=M.inLake(...toLLm(e,n)),q=[e,.12,-n];if(prev&&w&&prev.w)lines.push(...prev.q,...q);prev={q,w};}}
  for(const m of [20,40,60]){const d=M.depthAtCast(p,m);if(d!=null)lines.push(nx*m,.12,-ny*m,nx*m,-d*EX,-ny*m);}
  for(const sg of M.segs){const a=[(sg[0]-p.km[0])*1000,(sg[1]-p.km[1])*1000],b=[(sg[2]-p.km[0])*1000,(sg[3]-p.km[1])*1000];if(Math.max(Math.abs(a[0]),Math.abs(a[1]))<200)lines.push(a[0],.25,-a[1],b[0],.25,-b[1]);}
  const pier=[];for(const s of shore.structures){if(s.k!=='pier')continue;for(let i=1;i<s.g.length;i++){const a=M.toKm(...s.g[i-1]),b=M.toKm(...s.g[i]),pa=[(a[0]-p.km[0])*1000,(a[1]-p.km[1])*1000],pb=[(b[0]-p.km[0])*1000,(b[1]-p.km[1])*1000];if(Math.hypot(...pa)<200||Math.hypot(...pb)<200)pier.push(pa[0],1.2,-pa[1],pb[0],1.2,-pb[1]);}}
  const prims=[{pos,nor:normals(pos,I),col,idx:I,material:0},{pos:wpos,idx:new Uint32Array(widx),material:1},{pos:new Float32Array(lines),mode:1,material:2}];if(pier.length)prims.push({pos:new Float32Array(pier),mode:1,material:3});
  const mats=[{pbrMetallicRoughness:{baseColorFactor:[1,1,1,1],metallicFactor:0,roughnessFactor:1},doubleSided:true},{pbrMetallicRoughness:{baseColorFactor:[.45,.72,.86,.14],metallicFactor:0,roughnessFactor:.15},alphaMode:'BLEND',doubleSided:true},{pbrMetallicRoughness:{baseColorFactor:[1,.35,.2,1]},extensions:{KHR_materials_unlit:{}}},{pbrMetallicRoughness:{baseColorFactor:[.15,.14,.13,1]},extensions:{KHR_materials_unlit:{}}}];
  if(spotURL)URL.revokeObjectURL(spotURL);spotURL=URL.createObjectURL(glb(prims,mats));
  viewer.querySelectorAll('.gm-town,.gm-tag').forEach(e=>e.remove());
  const tag=(name,x,y,z,text,cls)=>{const b=document.createElement('div');b.className='gm-tag '+(cls||'');b.slot='hotspot-'+name;b.dataset.position=`${x}m ${y}m ${z}m`;b.dataset.normal='0m 1m 0m';b.textContent=text;viewer.appendChild(b);};
  tag('you',0,3,0,'Tu, da riva','you');for(const m of [20,40,60]){const d=M.depthAtCast(p,m);if(d!=null)tag('c'+m,nx*m,.6,-ny*m,`${m} m · ${fmt1(d)} m`);}
  $('gmLoading').hidden=false;$('gmLoading').textContent='Preparo lo spot…';viewer.src=spotURL;lakeLoaded=false;
  const vx=.75*nx+.66*tx,vy=.75*ny+.66*ty;camera({target:`${nx*30}m -6m ${-ny*30}m`,orbit:`${Math.atan2(vx,-vy)*180/Math.PI}deg 70deg 160m`,min:'auto 10deg 25m',max:'auto 88deg 420m'});
  $('gm3dHint').textContent=`${shore.names[p.place]} · vista dal lago verso la riva · anelli a 10, 20, 30, 40 e 60 m dal punto di lancio`;}

function setMode(m){if(m==='spot'&&!selected)return;mode=m;for(const [id,v] of [['gm2d','2d'],['gm3d','3d'],['gmSpot','spot']])$(id).setAttribute('aria-selected',String(v===m));
  canvas.hidden=m!=='2d';$('gm3dPane').hidden=m==='2d';ui.querySelector('.gm-zoom').hidden=m!=='2d';legend();
  if(m==='2d'){resize();draw();}else{loadViewer();if(m==='3d')showLake();else buildSpot();}}
$('gm2d').onclick=()=>setMode('2d');$('gm3d').onclick=()=>setMode('3d');$('gmSpot').onclick=()=>setMode('spot');
$('gmArea').onchange=()=>{const a=AREAS[$('gmArea').value];fit(a||full);if(mode==='3d')frameLake();queue();};
$('gmIn').onclick=()=>zoomAt(.7,W/2,H/2);$('gmOut').onclick=()=>zoomAt(1.4,W/2,H/2);$('gmReset').onclick=()=>{$('gmArea').value='all';fit(full);queue();};
let first=true;
function show(){if(panel.classList.contains('hidden'))return;if(mode==='2d'){resize();if(first){fit(full);first=false;}draw();}else if(mode==='3d')showLake();}
new MutationObserver(show).observe(panel,{attributes:true,attributeFilter:['class']});
new ResizeObserver(()=>{if(mode==='2d'&&!panel.classList.contains('hidden')){const c=[view.cx,view.cy];resize();if(first){fit(full);first=false;}else{view.cx=c[0];view.cy=c[1];}draw();}}).observe(stage);
renderBathymetryMap=()=>{$('mapTitle').textContent='Il Lago di Garda da riva';if(mode==='2d')queue();};
legend();
window.GardaMap={model:M,data:lake,setMode,select,pick,get view(){return {...view};},gridDepth:M.rasterDepth,pointInLake:M.inLake,setView:v=>setMode(v==='3d'?'3d':'2d')};
})();
