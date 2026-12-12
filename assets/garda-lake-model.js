/* Garda Lure v7 lake model: depth math shared by the 2D map, the 3D views and the tests.
   Same formula as tools/build_garda.py: depth = min(nearshore profile, basin envelope). No DOM here. */
(function(root){
'use strict';
function create(lake,shore){
  const O=shore.origin,S=shore.scale;
  const toKm=(lon,lat)=>[(lon-O[0])*S[0],(lat-O[1])*S[1]];
  const toLL=(x,y)=>[x/S[0]+O[0],y/S[1]+O[1]];
  const rings=[lake.outer,...lake.holes];
  function inRing(lon,lat,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>lat)!==(b[1]>lat)&&lon<(b[0]-a[0])*(lat-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
  const inLake=(lon,lat)=>inRing(lon,lat,lake.outer)&&!lake.holes.some(h=>inRing(lon,lat,h));
  // coastline segments in km, with a coarse bucket index for fast nearest-shore queries
  const segs=[];for(const ring of rings)for(let i=1;i<ring.length;i++){const a=toKm(...ring[i-1]),b=toKm(...ring[i]);segs.push([a[0],a[1],b[0],b[1]]);}
  const pts=shore.pts.map((p,i)=>({i,lon:p[0],lat:p[1],km:toKm(p[0],p[1]),n:[p[2],p[3]],cls:p[4],slope:p[5],W:p[6],HE:p[7],S2:p[8],flags:p[9],ring:p[10],place:p[11],depths:p[12]}));
  const CELL=1;const buckets=new Map();const key=(x,y)=>Math.floor(x/CELL)+','+Math.floor(y/CELL);
  const put=(k,v,map)=>{let a=map.get(k);if(!a)map.set(k,a=[]);a.push(v);};
  segs.forEach((s,i)=>{const x0=Math.min(s[0],s[2]),x1=Math.max(s[0],s[2]),y0=Math.min(s[1],s[3]),y1=Math.max(s[1],s[3]);for(let x=Math.floor(x0/CELL);x<=Math.floor(x1/CELL);x++)for(let y=Math.floor(y0/CELL);y<=Math.floor(y1/CELL);y++)put(x+','+y,i,buckets);});
  const pbuckets=new Map();pts.forEach(p=>put(key(p.km[0],p.km[1]),p,pbuckets));
  function near(map,x,y,r){const out=[];const cx=Math.floor(x/CELL),cy=Math.floor(y/CELL);for(let dx=-r;dx<=r;dx++)for(let dy=-r;dy<=r;dy++){const a=map.get((cx+dx)+','+(cy+dy));if(a)out.push(...a);}return out;}
  function segDist(x,y,s){const vx=s[2]-s[0],vy=s[3]-s[1],t=Math.max(0,Math.min(1,((x-s[0])*vx+(y-s[1])*vy)/(vx*vx+vy*vy||1)));return Math.hypot(x-s[0]-t*vx,y-s[1]-t*vy);}
  function shoreDistKm(x,y){for(let r=1;r<=12;r*=2){const c=near(buckets,x,y,r);if(c.length){let best=Infinity;for(const i of c)best=Math.min(best,segDist(x,y,segs[i]));if(best<=r*CELL)return best;}}let best=Infinity;for(const s of segs)best=Math.min(best,segDist(x,y,s));return best;}
  function nearestPoints(x,y,k){for(let r=1;r<=16;r*=2){const c=near(pbuckets,x,y,r);if(c.length>=k){c.sort((a,b)=>Math.hypot(a.km[0]-x,a.km[1]-y)-Math.hypot(b.km[0]-x,b.km[1]-y));if(Math.hypot(c[k-1].km[0]-x,c[k-1].km[1]-y)<=r*CELL)return c.slice(0,k);}}return [...pts].sort((a,b)=>Math.hypot(a.km[0]-x,a.km[1]-y)-Math.hypot(b.km[0]-x,b.km[1]-y)).slice(0,k);}
  const E=shore.env;
  function envelope(x,y){const gx=Math.max(0,Math.min(E.nx-1.001,(x-E.x0)/E.step)),gy=Math.max(0,Math.min(E.ny-1.001,(y-E.y0)/E.step)),ix=Math.floor(gx),iy=Math.floor(gy),fx=gx-ix,fy=gy-iy,z=(c,r)=>E.z[r*E.nx+c];return z(ix,iy)*(1-fx)*(1-fy)+z(ix+1,iy)*fx*(1-fy)+z(ix,iy+1)*(1-fx)*fy+z(ix+1,iy+1)*fx*fy;}
  const profile=(x,w,he,s2)=>x<=w?he*x/Math.max(w,1e-3):he+s2*(x-w);
  function depthAt(lon,lat){
    if(!inLake(lon,lat))return null;
    const [x,y]=toKm(lon,lat),dist=shoreDistKm(x,y)*1000,np=nearestPoints(x,y,4);
    let ws=0,lw=0,he=0,ls=0;for(const p of np){const w=1/Math.max(Math.hypot(p.km[0]-x,p.km[1]-y),.01)**2;ws+=w;lw+=Math.log(p.W)*w;he+=p.HE*w;ls+=Math.log(p.S2)*w;}
    return Math.min(profile(dist,Math.exp(lw/ws),he/ws,Math.exp(ls/ws)),envelope(x,y));
  }
  // rasters (filled by the browser after decoding the PNGs)
  const R=shore.raster;let depthR=null,landR=null;
  function sample(arr,lon,lat,valid){if(!arr)return null;const gx=(lon-R.bounds[0])/(R.bounds[2]-R.bounds[0])*(R.nx-1),gy=(R.bounds[3]-lat)/(R.bounds[3]-R.bounds[1])*(R.ny-1);if(gx<0||gy<0||gx>R.nx-1||gy>R.ny-1)return null;const ix=Math.min(R.nx-2,Math.floor(gx)),iy=Math.min(R.ny-2,Math.floor(gy)),fx=gx-ix,fy=gy-iy;let s=0,w=0;for(const [dx,dy,ww] of [[0,0,(1-fx)*(1-fy)],[1,0,fx*(1-fy)],[0,1,(1-fx)*fy],[1,1,fx*fy]]){const v=arr[(iy+dy)*R.nx+ix+dx];if(!valid||v>=0){s+=v*ww;w+=ww;}}return w>0?s/w:null;}
  const rasterDepth=(lon,lat)=>inLake(lon,lat)?(sample(depthR,lon,lat,true)??depthAt(lon,lat)):null;
  const landHeight=(lon,lat)=>sample(landR,lon,lat,false)??0;
  function nearestShore(lon,lat,maxKm=1){const [x,y]=toKm(lon,lat);const c=nearestPoints(x,y,8).filter(p=>p.depths.slice(0,4).some(v=>v>=0));const p=c[0];return p&&Math.hypot(p.km[0]-x,p.km[1]-y)<=maxKm?p:null;}
  // depth at a cast distance (m) from a shore point, interpolated between stored stations
  function depthAtCast(p,m){const st=shore.stations;if(m<=st[0])return Math.max(0,p.depths[0])*m/st[0];for(let i=1;i<st.length;i++)if(m<=st[i]){const a=p.depths[i-1],b=p.depths[i];if(a<0||b<0)return null;return a+(b-a)*(m-st[i-1])/(st[i]-st[i-1]);}return p.depths.at(-1)<0?null:p.depths.at(-1);}
  function castToDepth(p,target){const st=shore.stations;let prevM=0,prevD=0;for(let i=0;i<st.length;i++){const d=p.depths[i];if(d<0)return null;if(d>=target)return prevM+(st[i]-prevM)*(target-prevD)/Math.max(d-prevD,1e-6);prevM=st[i];prevD=d;}return null;}
  return {toKm,toLL,inLake,depthAt,rasterDepth,landHeight,envelope,shoreDistKm,nearestShore,nearestPoints,depthAtCast,castToDepth,pts,segs,
    setRasters(d,l){depthR=d;landR=l;},get rastersReady(){return !!depthR;}};
}
root.GardaModel={create};
})(typeof window!=='undefined'?window:globalThis);
