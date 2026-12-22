import {assetFetch as fetch} from './encrypted-assets.mjs'
import {studioControls} from './studio-controls.mjs'
import {makeRenderer,planetAssets} from './gpu.mjs'
import {makeLandRenderer,setAnchor} from './land.mjs'
import {flightDevice} from './profiler.mjs'

// A flight snapshot with just the selected C++ mesh. Reuse its buffers when
// the camera moves. Retain the game's district probes for indirect lighting.
export function studioFrame(a,n,revision){
 const mem=a.memory.buffer
 return {revision,first:0,indexCount:a.indexCount(),
   vertices:new Uint8Array(mem,a.meshPtr(),n*48),
   indices:new Uint8Array(mem,a.indexPtr(),a.indexCount()*4),
   probes:new Float32Array(mem,a.studioProbes(),a.portCount()*4),
   plants:Array(15).fill(new Float32Array()),center:[0,22,0]}
}
export function cameraPose(bounds,aspect,yaw,pitch,zoom){
 const [bottom,top,r]=bounds
 const half=(top-bottom)/2,mid=half+bottom
 const tan=.48
 const distance=Math.max(Math.hypot(half,r)*1.32*Math.sqrt(1+1/(tan*tan)),r*(1+1.24/(aspect*tan)))
 const d=Math.max(r+1.25,distance/zoom)
 const angle=Math.max(pitch,Math.asin(Math.max(-1,(bottom+1.5-mid)/d)))
 const horizontal=Math.cos(angle)*d
 return {x:-Math.sin(yaw)*horizontal,z:-Math.cos(yaw)*horizontal,
   floor:bottom,agl:half+Math.sin(angle)*d,pitch:-angle,yaw,tan}
}
export function levelFrame(a,n,revision){
 const frame=studioFrame(a,n,revision)
 frame.water=true
 frame.pairedTrees=true
 for(let i=0;i<14;i++){
   frame.plants[i]=new Float32Array(a.memory.buffer,a.plantPtr(i),a.plantCount(i)*8)
 }
 return frame
}
export async function studioEngine(canvas,a,{forest=false,pip=false,structure=null,adapter:provided,onDeviceError}={}){
 const adapter=provided??await navigator.gpu?.requestAdapter({powerPreference:'high-performance'})
 if(!adapter)throw Error('Studio requires WebGPU. Enable hardware acceleration and reopen Studio.')
 const device=await flightDevice(adapter).catch(e=>{onDeviceError?.();throw e})
 const fail=message=>{document.querySelector('#status').textContent=message}
 device.lost.then(()=>fail('WebGPU device lost. Reload Studio.'))
 device.onuncapturederror=e=>fail(e.error.message)
 const format=navigator.gpu.getPreferredCanvasFormat()
 const ctx=canvas.getContext('webgpu')
 ctx.configure({device,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|(structure?.captureUsage??0),alphaMode:structure?.alphaMode??'opaque'})
 const [[images,code],surface]=await Promise.all([planetAssets(adapter),fetch('surface.wgsl').then(r=>r.text())])
 const globe=await makeRenderer(device,format,images,code)
 const s={lon:2.65,lat:-.145,bank:0,time:0,windTime:0,sun:-1.47,sunHeight:.59,
   clouds:true,softShadows:true,layeredAir:true,contactAO:true,volumeShade:true,
   vegetation:0,fineTerrain:true,bloom:true,grade:true,adapt:true,scattering:true}
 setAnchor(a,s.lon,s.lat)
 a.textureInit()
 const render=await makeLandRenderer(device,format,a,surface,globe.planet,{angle:1.18,weather:-.06},{forest,pip,structure})
 return {device,ctx,s,render}
}
export async function preview(canvas,a){
 const {device,ctx,s,render}=await studioEngine(canvas,a)
 let yaw=.56,pitch=.16,zoom=1,drag,frame,bounds,revision=0,pending=false
 function draw(){
   if(!frame||pending)return
   pending=true
   requestAnimationFrame(()=>{
     pending=false
     Object.assign(s,cameraPose(bounds,canvas.width/canvas.height,yaw,pitch,zoom))
     render(ctx.getCurrentTexture(),s,false,frame)
   })
 }
 new ResizeObserver(()=>{
   const d=Math.min(devicePixelRatio,2,device.limits.maxTextureDimension2D/Math.max(1,canvas.clientWidth,canvas.clientHeight))
   canvas.width=Math.max(1,canvas.clientWidth*d);canvas.height=Math.max(1,canvas.clientHeight*d);draw()
 }).observe(canvas)
 for(const name of ['night','sun','sunHeight','clouds']){
   const input=document.getElementById(name)
   input.oninput=()=>{
     s[name]=input.type==='checkbox'?input.checked:+input.value
     if(name==='night'){
       for(const key of ['sun','sunHeight'])document.getElementById(key).disabled=s.night
     }
     draw()
   }
 }
 const controls=studioControls(s,draw,false)
 const {camera}=controls
 function orbit(x,y){camera.drag(x,y)}
 let last=performance.now(),zoomRate=0,refresh=0
 function tick(now){
   const dt=Math.min(.1,(now-last)/1000);last=now
   const pad=controls.poll(()=>document.querySelector('#fit').click())
   const view={yaw,pitch}
   if(camera.turn(view,dt,pad.turn+pad.side,pad.forward-pad.tilt,controls.amount,false)){
     yaw=view.yaw;pitch=Math.max(-1.5,Math.min(1.5,view.pitch));draw()
   }
   zoomRate+=(pad.rt-pad.lt-zoomRate)*(controls.amount?1-Math.exp(-dt/(controls.amount*.11)):1)
   if(Math.abs(zoomRate)>.001)magnify(Math.exp(zoomRate*dt))
   s.time+=dt;s.windTime+=dt
   if(s.cinematic&&now-refresh>66){refresh=now;draw()}
   requestAnimationFrame(tick)
 }
 window.addEventListener('blur',()=>{camera.reset();zoomRate=0;drag=null})
 requestAnimationFrame(tick)
 function magnify(k){zoom=Math.min(8,Math.max(.35,zoom*k));draw()}
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]}
 canvas.onlostpointercapture=()=>drag=null
 canvas.onpointermove=e=>{
   if(!drag)return
   orbit((drag[0]-e.clientX)*.009,(e.clientY-drag[1])*.009)
   drag=[e.clientX,e.clientY]
 }
 canvas.onwheel=e=>{e.preventDefault();magnify(Math.exp(-e.deltaY*.001))}
 canvas.onkeydown=e=>{
   const delta={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.12],ArrowDown:[0,-.12]}[e.key]
   if(delta){e.preventDefault();orbit(...delta)}
   if('+-='.includes(e.key))magnify(e.key==='-'?.8:1.25)
 }
 document.querySelector('#fit').onclick=()=>{camera.reset();zoomRate=0;yaw=.56;pitch=.16;zoom=1;draw()}
 document.querySelector('#plus').onclick=()=>magnify(1.25)
 document.querySelector('#minus').onclick=()=>magnify(.8)
 return (n,limits)=>{
   frame=studioFrame(a,n,++revision)
   bounds=limits
   draw()
 }
}
