// The browser depth model must match the build (tools/build_garda.py) and keep Garda's known shore character.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),ctx={};vm.createContext(ctx);
for(const f of ['garda-lake-data.js','garda-shore.js','garda-lake-model.js'])vm.runInContext(fs.readFileSync(new URL('assets/'+f,root),'utf8').replace(/^window\./,'globalThis.'),ctx);
const r=vm.runInContext(`(()=>{
 const m=GardaModel.create(GardaLakeData,GardaShore),out={};
 const errs=GardaShore.checks.map(([lon,lat,d])=>Math.abs(m.depthAt(lon,lat)-d)/Math.max(1,d));
 out.matchesBuild=errs.length>=5&&Math.max(...errs)<.12;
 const at=(lon,lat)=>m.nearestShore(lon,lat,.6);
 const tremosine=at(10.77,45.78),sirmione=at(10.612,45.48),peschiera=at(10.69,45.441),limone=at(10.792,45.81),desenzano=at(10.54,45.468);
 out.cliffsDeep=tremosine.cls>=3&&m.depthAtCast(tremosine,30)>=10;
 out.limoneDropsFast=m.depthAtCast(limone,40)>=5;
 out.sirmioneShelf=sirmione.cls===0&&m.depthAtCast(sirmione,40)<=2;
 out.peschieraShallow=m.depthAtCast(peschiera,40)<=3;
 out.sarcaMouth=GardaShore.pts.some(p=>p[9]&32&&GardaShore.names[p[11]].includes('Sarca'));
 out.castToDepthConsistent=(()=>{const c=m.castToDepth(tremosine,8);return c>0&&Math.abs(m.depthAtCast(tremosine,c)-8)<.5;})();
 out.landNotLake=m.depthAt(10.49,45.70)===null&&m.depthAt(10.609,45.486)===null;
 out.everyPointHasWater=GardaShore.pts.filter(p=>p[12].slice(0,4).every(v=>v<0)).length/GardaShore.pts.length<.05;
 out.maxDepth=Math.max(...GardaLakeData.depths)<=346&&Math.max(...GardaLakeData.depths)>300;
 return out;})()`,ctx);
for(const [k,v] of Object.entries(r))assert.equal(v,true,k);
console.log(Object.keys(r).length+' shore-model checks passed: build parity, cliffs, shelves, river mouths, cast distances.');
