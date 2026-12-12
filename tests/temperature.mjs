// Water temperature must move fish vertically: cold bass/asp/chub deeper, summer trout below the thermocline,
// midday summer perch off the shallowest rocks. Values are heuristics, not measured Garda data.
import {context} from './selector.mjs';
import vm from 'node:vm';import assert from 'node:assert/strict';
const r=vm.runInContext(`(()=>{
 const base={...DEFAULTS,location:'garda',structure:'rock',clarity:8,windSpeed:3,cloud:40,hour:13,fishActivity:'auto',bottomDepth:0};
 const hab=(target,targetSize,date,waterTemp,extra={})=>estimatedHabitat({...base,target,targetSize,date,waterTemp,...extra});
 const coldBass=hab('bass',35,'2027-01-20',7),warmBass=hab('bass',35,'2027-07-20',25);
 const hotTrout=hab('trout',55,'2027-07-20',25),springTrout=hab('trout',55,'2027-04-20',14),winterTrout=hab('trout',55,'2027-02-15',8,{hour:7,location:'malcesine'});
 const noonPerch=hab('perch',25,'2027-07-20',24),dawnPerch=hab('perch',25,'2027-07-20',24,{hour:7}),activePerch=hab('perch',25,'2027-07-20',24,{fishActivity:'active'});
 const coldAsp=hab('asp',60,'2027-01-20',7),warmAsp=hab('asp',60,'2027-07-20',24),coldChub=hab('chub',35,'2027-01-20',7),warmChub=hab('chub',35,'2027-07-20',24);
 const shelf=hab('bass',35,'2027-01-20',7,{bottomDepth:4});
 const smooth=[11.9,11,10,9,8,7,6].map(t=>hab('bass',35,'2027-01-20',t).depth);
 const ok=x=>x.rangeMin<=x.depth&&x.depth<=x.rangeMax;
 return {
  coldBassDeeper:coldBass.rangeMin>=4&&coldBass.depth>warmBass.depth+3,
  bassGradual:smooth.every((d,i)=>i===0||d>=smooth[i-1])&&smooth[1]-smooth[0]<1.5,
  hotTroutThermocline:hotTrout.rangeMin>=10&&hotTrout.rangeMax>=20&&springTrout.depth<6,
  winterTroutStillHigh:winterTrout.depth<=2,
  noonPerchDeeper:noonPerch.depth>dawnPerch.depth+1&&activePerch.depth<noonPerch.depth,
  coldAspDeeper:coldAsp.depth>warmAsp.depth+1.5,
  coldChubDeeper:coldChub.depth>warmChub.depth,
  knownBottomStillWins:shelf.rangeMax<=4&&shelf.depth<=4,
  airDailyCurve:seasonalAirGuess(7,'garda',7)<22&&seasonalAirGuess(7,'garda',15)>=27&&seasonalAirGuess(1,'garda',6)<seasonalAirGuess(1,'garda',15)&&seasonalAirGuess(12,'garda',13)<12,
  shallowFlatNoBottomRigs:(()=>{const inp={...base,target:'perch',targetSize:25,date:'2027-06-10',waterTemp:20,structure:'sand',bottomDepth:.6,depth:.6,dropDistance:20,rodMin:5,rodMax:25,autoRig:true,rigStyle:'auto'},env=computeEnvironment(inp);
    const top=filteredLures(inp).map(l=>({l,s:lureScore(l,inp,env)})).sort((a,b)=>b.s.total-a.s.total).slice(0,3);
    return top.every(r=>!['dropshot','carolina','jig'].includes(r.l.rigTechnique)&&!['spintail','blade bait','spoon','lipless vibration','vertical jig'].includes(r.l.cat));})(),
  rangesConsistent:[coldBass,warmBass,hotTrout,springTrout,noonPerch,dawnPerch,coldAsp,coldChub,shelf].every(ok)
 };
})()`,context);
for(const [k,v] of Object.entries(r))assert.equal(v,true,k);
console.log(Object.keys(r).length+' water-temperature habitat checks passed.');
