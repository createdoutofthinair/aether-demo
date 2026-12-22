import {gpuControls} from './gpu-controls.mjs'

const storage='aether.orbit.graphics.v1'
const levels=['Low','Medium','High']
export const preset=(tier,effects=tier>0)=>[...Array(5).fill(tier),...Array(3).fill(+effects)]
const defaults=preset(2)
const matches=(draft,tier)=>preset(tier).every((v,i)=>draft[i]===v)
const rows=[
 ['Resolution',['70%','85%','100%']],
 ['Lamp shadow',['512','1024','2048']],
 ['Texture filtering',['2×','4×','8×']],
 ['Mesh detail',levels],
 ['Temporal AA',['4 frames','8 frames','16 frames']]
]
function load(){
 try{
   const a=JSON.parse(localStorage.getItem(storage))
   if(Array.isArray(a)&&[4,5,8].includes(a.length)&&a.every((v,i)=>Number.isInteger(v)&&v>=0&&v< (i<5?3:2))){
     if(a.length===8)return a
     const old=a.length===4?[...a.slice(0,3),a[0],a[3]]:a
     return [...old,...preset(old[0]).slice(5)]
   }
 }catch{}
 return defaults.slice()
}
function readLimit(){
 try{const n=Number(localStorage.getItem(storage+'.fps'));if(n===30||n===60)return n}catch{}
 return 0
}
export function graphics([resolution,shadow,filter,mesh,aa,bloom=1,grade=1,vignette=1]=load(),limit=0){
 return {effects:{bloom:!!bloom,grade:!!grade,vignette:!!vignette},limit,mesh,scale:[.7,.85,1][resolution],size:512<<shadow,taps:2<<shadow,anisotropy:2<<filter,samples:4<<aa}
}

// Desktop glass, border, foreground and sky-blue selection colours.
const hex=(rgb,a=1)=>[rgb>>16,(rgb>>8)&255,rgb&255].map(n=>n/255).concat(a)
const glass=hex(0x101a29,.97),line=hex(0xffffff,.14),fg=hex(0xeef8ff),muted=hex(0xbacde0)
const accent=hex(0xacdeff),hover=hex(0x4876a6),dark=hex(0x081421)
export function qualityWindow(device,apply,closed=()=>{}){
 const {width,text,quad,draw}=gpuControls(device)
 let test,limit=readLimit(),savedLimit=limit,report=null
 let open=false,draft,buttons=[],mx=-1,my=-1,focus=-1,saved=load()
 function show(){draft=saved.slice();limit=savedLimit;report=null;open=true;focus=-1}
 function close(){open=false;buttons=[];closed()}
 function save(){
   saved=draft.slice();savedLimit=limit
   try{localStorage.setItem(storage,JSON.stringify(saved));localStorage.setItem(storage+'.fps',String(limit))}catch{}
   apply(graphics(saved,limit));close()
 }
 const inside=b=>mx>=b.x&&mx<b.x+b.w&&my>=b.y&&my<b.y+b.h
 function pointer(e){
   if(!open)return
   e.stopImmediatePropagation();e.preventDefault()
   mx=e.clientX;my=e.clientY
   if(e.type==='pointerdown'&&e.button===0)buttons.find(inside)?.run()
 }
 function key(e){
   if(!open)return
   e.preventDefault();e.stopImmediatePropagation()
   if(report?.running){if(e.key==='Escape')test.cancel();return}
   if(e.key==='Escape'||e.code==='KeyQ')close()
   else if(e.key==='Tab'&&buttons.length)focus=(focus+(e.shiftKey?-1:1)+buttons.length)%buttons.length
   else if(e.key==='Enter'||e.code==='Space'){
     if(focus<0)save();else buttons[focus]?.run()
   }
 }
 function runTest(){
   if(!open)show()
   focus=-1;buttons=[]
   test.start(state=>{
     report=state
     if(state.result){draft=preset(state.result.tier,state.result.effects);limit=state.result.target}
   })
 }
 function paint(target){
   if(!open)return
   buttons=[]
   const w=Math.min(452,innerWidth-16),h=Math.min(618,innerHeight-12)
   const x=(innerWidth-w)/2,y=(innerHeight-h)/2,p=w<390?12:22
   const left=x+p,right=x+w-p,span=w-p*2
   function button(label,x,y,w,h,run,on=false){
     const b={x,y,w,h,run},selected=buttons.length===focus
     buttons.push(b)
     if(selected)quad(x-2,y-2,w+4,h+4,fg,12)
     quad(x,y,w,h,on?accent:inside(b)?hover:hex(0x24354c),10)
     text(label,x+(w-width(label))/2,y+(h-14)/2,on?dark:fg)
   }
   if(report?.running){
     const y=innerHeight-75
     quad(x,y,w,56,glass,18)
     text('Testing '+levels[report.tier]+(report.effects?' · FX on':' · FX off')+' · View '+(1+report.view)+' / 3',left,y+20,fg)
     button('Cancel',right-80,y+10,80,36,()=>test.cancel())
     draw(target);return
   }
   quad(0,0,innerWidth,innerHeight,hex(0x030916,.45),0)
   quad(x-1,y-1,w+2,h+2,line,23);quad(x,y,w,h,glass,22)
   text('A E T H E R',left,y+20,accent)
   text('Graphics quality',left+95,y+20,fg)
   button('×',right-32,y+11,32,31,close)
   const step=(h-236)/8
   levels.forEach((s,i)=>button(s,left+i*(span+6)/3,y+54,(span-12)/3,Math.min(38,step),()=>draft=preset(i),matches(draft,i)))
   const labelWidth=Math.min(150,span*.38)
   const cell=(span-labelWidth+4)/3
   rows.forEach(([label,choices],j)=>{
     const cy=y+61+(j+1)*step
     text(label,left,cy+(step-20)/2,muted)
     choices.forEach((s,i)=>button(s,left+labelWidth+i*cell,cy,cell-4,step-6,()=>draft[j]=i,draft[j]===i))
   })
   const effectsY=y+61+6*step
   ;['Bloom','Filmic color','Vignette'].forEach((label,i)=>{
     button(label,left+i*(span+6)/3,effectsY,(span-12)/3,step-6,()=>draft[5+i]^=1,!!draft[5+i])
   })
   const cy=y+61+7*step
   text('Frame cap',left,cy+(step-20)/2,muted)
   ;[30,60,0].forEach((value,i)=>button(value?value+' FPS':'Off',left+labelWidth+i*cell,cy,cell-4,step-6,()=>limit=value,value===limit))
   button(test?'Auto benchmark  ·  60 FPS':'Run benchmark in Orbit',left,y+h-166,span,34,()=>{
     if(!test){location.href='./orbit/orbit.html?benchmark';return}
     runTest()
   })
   const message=report?.result?levels[report.result.tier]+'  ·  '+report.result.fps.toFixed(1)+' FPS  ·  '+report.message:report?.message
   text(message||'Tests effects on and off as needed. Falls back to 30 FPS.',left,y+h-121,muted)
   const scale=graphics(draft).scale
   const size=Math.round(innerWidth*scale)+' × '+Math.round(innerHeight*scale)
   text(size+'  ·  '+(matches(draft,draft[0])?levels[draft[0]]:'Custom'),left,y+h-94,accent)
   if(report?.result&&w>410){
     const results=report.results.filter(r=>r.effects===report.result.effects).map(r=>levels[r.tier][0]+' '+Math.round(r.fps)).join('  ·  ')+' FPS'
     text(results,right-width(results),y+h-94,muted)
   }
   quad(left,y+h-69,span,1,line,0)
   button('Reset',left,y+h-54,70,36,()=>{draft=defaults.slice();limit=0;report=null})
   button('Cancel',right-168,y+h-54,76,36,close)
   button('Apply',right-84,y+h-54,84,36,save,true)
   draw(target)
 }
 return {get open(){return open},show,close,paint,pointer,key,
   attach(benchmark){test=benchmark},
   get limit(){return savedLimit},
   runTest,
   applyPreset(tier,target=0,effects){draft=preset(tier,effects);limit=target;save()}
 }
}

// The desktop has no scene renderer. Allocate its WebGPU surface on demand.
export async function desktopQuality(){
 const adapter=await navigator.gpu?.requestAdapter()
 if(!adapter)throw Error('Graphics settings require WebGPU.')
 const device=await adapter.requestDevice()
 const canvas=document.createElement('canvas')
 canvas.style.cssText='position:fixed;inset:0;width:100vw;height:100dvh;pointer-events:auto;z-index:10;touch-action:none'
 document.body.append(canvas)
 const ctx=canvas.getContext('webgpu')
 ctx.configure({device,format:navigator.gpu.getPreferredCanvasFormat(),alphaMode:'premultiplied'})
 const panel=qualityWindow(device,()=>{},()=>{
   window.removeEventListener('keydown',panel.key,true)
   canvas.remove();device.destroy()
 })
 for(const type of ['pointermove','pointerdown'])canvas.addEventListener(type,panel.pointer)
 window.addEventListener('keydown',panel.key,true)
 panel.show()
 function frame(){
   if(!panel.open)return
   if(canvas.width!==innerWidth||canvas.height!==innerHeight){canvas.width=innerWidth;canvas.height=innerHeight}
   const target=ctx.getCurrentTexture(),enc=device.createCommandEncoder()
   enc.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]}).end()
   device.queue.submit([enc.finish()])
   panel.paint(target)
   requestAnimationFrame(frame)
 }
 frame()
}
