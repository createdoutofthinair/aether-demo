import {FrameLimiter,FrameBudget} from './performance.mjs'
import {worldSize} from './image-quality.mjs'

const options={
 fpsLimit:['Frame limit','Off',30,60,90,120],
 idleFPS:['Minimal frame rate when not in game','Match frame limit',5,10,20,30,60,120],
 fpsTarget:['Target FPS',30,60,90,120],
 dynamic:['Dynamic resolution',0,1],perfStats:['Show FPS',0,1],
 imageQuality:['Image quality','native','economy','auto','fine'],
 aa:['Anti-aliasing','off','fxaa','taa'],
 anisotropy:['Anisotropic filtering',1,2,4,8,16]
}
const defaults={fpsLimit:0,idleFPS:0,fpsTarget:60,dynamic:0,perfStats:0,imageQuality:'native',aa:'taa',anisotropy:8}
const values={},inputs={},budget=new FrameBudget(),limiter=new FrameLimiter()
const read=k=>{try{return localStorage.getItem('nerea.'+k)}catch{return null}}
let activeUntil=0,stamp=0,frames=0
const wake=()=>{activeUntil=performance.now()+400}
function sync(){
 for(const [key,fallback] of Object.entries(defaults)){
   const raw=read(key)
   const good=options[key].slice(1).some(v=>String(v)===raw)
   values[key]=good?(typeof fallback==='number'?Number(raw):raw):fallback
   if(inputs[key])inputs[key].value=String(values[key])
 }
 budget.reset()
 wake()
}
sync()
export const display=values
export function due(now,moving=false){
 if(document.hidden)return false
 const focus=document.hasFocus()
 const active=focus&&(moving||now<activeUntil)
 const rate=active||!values.idleFPS?values.fpsLimit:Math.min(values.idleFPS,values.fpsLimit||Infinity)
 if(!limiter.due(now,rate))return false
 budget.sample(now,active,values.dynamic,Math.min(values.fpsTarget,rate||Infinity))
 frames++
 if(now-stamp>600){
   if(inputs.stats)inputs.stats.textContent=values.perfStats&&stamp?' · '+Math.round(frames*1000/(now-stamp))+' FPS':''
   frames=0;stamp=now
 }
 return true
}
export function density(w,h,dpr=1){
 return worldSize(Math.max(1,w),Math.max(1,h),dpr,false,values.imageQuality,budget.scale)[0]/Math.max(1,w)
}
export function installDisplay(){
 if(inputs.stats)return
 const host=document.createElement('span')
 host.style.cssText='display:inline-flex;flex-shrink:0;cursor:default'
 const root=host.attachShadow({mode:'open'})
 root.innerHTML=`<style>
 button,select,section{font:13px system-ui;color:#e3f5ff;background:#10202c;border:1px solid #405669;border-radius:6px;padding:6px 9px}
 button{cursor:pointer;white-space:nowrap}button:hover{border-color:#7fdcff}
 section{position:fixed;inset:54px 12px auto auto;margin:0;padding:16px;width:min(345px,85vw);max-height:calc(100dvh - 106px);overflow:auto;box-shadow:0 12px 50px #0008}
 label{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:12px 0}
 small{display:block;color:#a8bed0;line-height:1.55}select{max-width:50%}
 </style><button popovertarget="display">Display<span></span></button><section popover id="display"><strong>Shared display settings</strong><div></div><small>Saved for the game and Studios. Apply to refresh this preview. Character and Wildlife use native smoothing for FXAA or TAA. Reopen those previews after changing AA or filtering.</small><button style="margin-top:12px">Apply & close</button></section>`
 inputs.stats=root.querySelector('span')
 for(const [key,[title,...list]] of Object.entries(options)){
   const row=document.createElement('label')
   row.textContent=title
   const menu=inputs[key]=document.createElement('select')
   for(const v of list)menu.add(new Option(key==="dynamic"||key==="perfStats"?(v?"On":"Off"):String(v).toUpperCase(),typeof v==='string'&&['fpsLimit','idleFPS'].includes(key)?'0':String(v)))
   row.append(menu);root.querySelector('div').append(row)
 }
 const qualityChanged=()=>{
   const fixed=['native','fine'].includes(inputs.imageQuality.value)
   inputs.dynamic.disabled=inputs.fpsTarget.disabled=fixed
 }
 inputs.imageQuality.onchange=qualityChanged
 root.querySelector('section').addEventListener('beforetoggle',e=>{
   if(e.newState==='open'){sync();qualityChanged()}
 })
 sync()
 root.querySelector('section button').onclick=()=>{
   for(const k of Object.keys(options)){
     if(inputs[k].value===String(values[k]))continue
     try{localStorage.setItem('nerea.'+k,inputs[k].value)}catch{}
   }
   sync()
   root.querySelector('section').hidePopover()
   window.dispatchEvent(new Event('studio-display'))
 }
 const header=document.querySelector('header')
 if(header)header.insertBefore(host,header.querySelector(':scope > nav'))
 for(const name of ['keydown','keyup','pointerdown','wheel'])host.addEventListener(name,e=>e.stopPropagation())
 for(const name of ['keydown','pointerdown','wheel','focus','input','change'])window.addEventListener(name,wake,true)
 window.addEventListener('pointermove',e=>{if(e.buttons)wake()})
 window.addEventListener('storage',e=>{
   if(!e.key||e.key.startsWith('nerea.')){sync();window.dispatchEvent(new Event('studio-display'))}
 })
 document.addEventListener('visibilitychange',()=>{stamp=frames=0;wake()})
}
