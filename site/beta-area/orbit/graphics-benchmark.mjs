import {graphics,preset} from './desktop-quality.mjs'

const mean=a=>a.reduce((n,x)=>n+x,0)/a.length
export function recommend(results,target=60){
 const good=results.filter(r=>r.fps>=target-.5&&r.p95<=1200/target)
 return good.length?good.reduce((a,b)=>a.tier>=b.tier?a:b):null
}
export function advice(results){
 for(const target of [60,30]){
   const best=recommend(results,target)
   if(best)return {...best,target,stable:true}
 }
 return {...results.reduce((a,b)=>a.fps>b.fps?a:b),target:30,stable:false}
}
export function benchmark(s,tools){
 let run
 function finish(message,result){
   if(!run)return
   const r=run;run=null
   tools.restore(r.original)
   s.profile=r.profile
   r.notify({message,result,results:r.results})
 }
 function next(){
   const r=run
   if(!r.view)tools.set(graphics(preset(r.tier,r.effects)))
   tools.view([0,1,7][r.view])
   r.start=null;r.previous=null;r.samples=0;r.lastGPU=s.gpuTimes
   r.notify({running:true,tier:r.tier,effects:r.effects,view:r.view,results:r.results})
 }
 function start(notify){
   if(run)return
   if(tools.busy()){notify({message:'Stop TV playback or exit Film before testing.'});return}
   run={notify,original:tools.snapshot(),tier:2,effects:true,view:0,results:[],frames:[],gpu:[],width:innerWidth,height:innerHeight,profile:s.profile}
   s.profile=true
   next()
 }
 function advance(now){
   if(!run)return
   const r=run
   if(innerWidth!==r.width||innerHeight!==r.height){finish('Window resized. Run again at the new size.');return}
   r.start??=now
   if(now-r.start<450)return
   if(r.previous!==null){
     r.frames.push(now-r.previous);r.samples++
     if(s.gpuTimes!==r.lastGPU&&s.gpuTimes&&typeof s.gpuTimes==='object'){
       r.gpu.push(Object.values(s.gpuTimes).reduce((a,b)=>a+b,0))
       r.lastGPU=s.gpuTimes
     }
   }else r.measuring=now
   r.previous=now
   if(now-r.measuring<1250||r.samples<6)return
   if(++r.view<3){next();return}
   const sorted=r.frames.slice().sort((a,b)=>a-b)
   r.results.push({tier:r.tier,effects:r.effects,fps:1000/mean(r.frames),p95:sorted[Math.ceil(.95*sorted.length)-1],gpu:r.gpu.length?mean(r.gpu):null})
   const retry=r.effects&&!recommend([r.results.at(-1)])
   r.effects=!retry
   if(retry||--r.tier>=0){r.view=0;r.frames=[];r.gpu=[];next();return}
   const best=advice(r.results)
   finish(best.stable?'Recommended for '+best.target+' FPS':'Below 30 FPS. Try a smaller window.',best)
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)finish('Interrupted. Keep this tab visible to retest.')})
 return {get running(){return !!run},start,advance,cancel:()=>finish('Cancelled. Original settings restored.')}
}
