import {assetFetch as fetch} from './../encrypted-assets.mjs'
import {checkGraphics,graphicsHelp} from '../webgpu-help.mjs'
import {meshLevels} from '../mesh-lod.mjs'
import {benchmark} from '../graphics-benchmark.mjs'
import {graphics,qualityWindow} from '../desktop-quality.mjs'
import {studioEngine} from '../preview.mjs'
import {initEarth} from '../land.mjs'
import {human} from './human.mjs'
import {resident} from './resident.mjs'
import {cleaner,cleanerMesh} from './vacuum.mjs'
import {collection} from './collection.mjs'
import {showcase} from './showcase.mjs'
import {picker} from './pick.mjs'
import {cameraClearance} from './camera-clearance.mjs'
import {interaction} from './interaction.mjs'
const beta=document.documentElement.hasAttribute('data-beta')
const progress=window.orbitLoad?.progress??(()=>{})
const canvas=document.querySelector('canvas'),status=document.querySelector('#status')
async function file(name){
 const r=await fetch(new URL(name,import.meta.url))
 if(!r.ok)throw Error(name+' '+r.status)
 return r
}
async function unpack(name){
 const bytes=await (await file(name+'.bin.gz')).arrayBuffer()
 if(new Uint8Array(bytes)[0]!==31)return bytes
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}
async function textures(device,room,pack){
 const maps=new Map(),usage=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT
 const fallback=device.createTexture({size:[1,1],format:'rgba8unorm',usage})
 device.queue.writeTexture({texture:fallback},new Uint8Array([255,255,255,255]),{},[1,1])
 maps.set(-1,fallback.createView())
 const types=new Map()
 for(const mat of room.materials)mat.maps.forEach((id,j)=>{if(id>=0)types.set(id,j===0||j===3)})
 const jobs=[...types]
 let cursor=0,completed=0
 progress(2,55,'Preparing surface materials','Decoding texture maps')
 async function load(){
   while(cursor<jobs.length){
     const idx=cursor++,[id,srgb]=jobs[idx],[begin,len]=room.images[id]
     const im=await createImageBitmap(pack.slice(begin,begin+len),{colorSpaceConversion:'none'})
     let w=im.width,h=im.height
     const mipLevelCount=1+Math.floor(Math.log2(Math.max(w,h)))
     const tex=device.createTexture({size:[w,h],format:srgb?'rgba8unorm-srgb':'rgba8unorm',usage,mipLevelCount})
     const tmp=new OffscreenCanvas(w,h),ctx=tmp.getContext('2d',{willReadFrequently:true})
     for(let level=0;level<mipLevelCount;level++){
       if(level){ctx.clearRect(0,0,w,h);ctx.drawImage(im,0,0,w,h)}
       device.queue.copyExternalImageToTexture({source:level?tmp:im},{texture:tex,mipLevel:level},[w,h])
       w=Math.max(1,w>>1);h=Math.max(1,h>>1)
     }
     im.close();maps.set(id,tex.createView())
     completed++
     if(completed%8===0||completed===jobs.length)progress(2,55+26*completed/jobs.length,'Preparing surface materials',completed+' / '+jobs.length+' texture maps')
   }
 }
 await Promise.all(Array.from({length:6},load))
 return maps
}
function residence(api,room,shader,vertices,indices,pack,targets,earthlight,bot,initialQuality,lod){
 const pipelines={}
 let stats
 let detail=initialQuality
 const eye=new Float32Array(api.memory.buffer,api.camera(),6)
 const {pick,owners,positions}=picker(room,targets,vertices,indices)
 const bulbs=room.draws.map(([m],i)=>owners[i]?.light!=null&&/diffuser|frosted|fresnel/i.test(room.materials[m].name)?owners[i].light+1:0)
 const lights=new Float32Array(room.lights)
 lights[14]=1
 // Wall sconces use a broad diffuser. Store its squared softening distance
 // separately so individual dimming and the room master remain independent.
 for(const t of targets)if(t.kind==='Sconce'){
   const base=t.light*16
   lights[base+3]=3.6
   lights[base+15]=.32
 }
 const climate={open:false,strength:1}
 const terminal={label:'Climate control',climate}
 room.draws.forEach(([m],i)=>{if(room.materials[m].name.startsWith('Terminal /'))owners[i]=terminal})
 let actor,shade,lightLevel,changed,configureGraphics
 for(let i=0;i<26;i++)lights[i*16+13]=1
 let vb,ib,screen,screenGroup
 const glassDraw=room.draws.find(([m])=>room.materials[m].name==='Display / Smoked glass')
 const displayUI=room.materials.findIndex(m=>m.name==='Display / UI')
 const mem=api.memory.buffer
 if(room.draws.length>1024||room.boxes.length>128||room.lights.length!==416)throw Error('Orbit pack layout mismatch')
 api.init(room.draws.length,room.boxes.length)
 new Float32Array(mem,api.obstacles(),room.boxes.length*4).set(room.boxes.flat())
 const items=new Float32Array(mem,api.objects(),room.draws.length*5)
 room.draws.forEach(([m,first,count,x,y,z,X,Y,Z],i)=>{
   const p=room.materials[m].params
   items.set([(x+X)/2,(y+Y)/2,(z+Z)/2,Math.hypot(X-x,Y-y,Z-z)/2,p[7]?2:p[3]<1?1:0],5*i)
 })
 const moveCleaner=cleanerMesh(bot,room,vertices,indices,items,owners,positions)
 const catalog=collection(room,owners)
 let viewerData
 const order=new Int32Array(mem,api.list(),room.draws.length)
 async function prepare({device,module,camera,hdr,depthStencil,shadow,compare,ridgeView}){
   function upload(bytes,usage=GPUBufferUsage.UNIFORM){
     const buffer=device.createBuffer({size:bytes.byteLength,usage:usage|GPUBufferUsage.COPY_DST})
     device.queue.writeBuffer(buffer,0,bytes)
     return buffer
   }
   vb=upload(vertices,GPUBufferUsage.VERTEX);ib=lod.upload(device)
   const maps=await textures(device,room,pack)
   const edit={vertices,indices,positions,items,owners}
   vertices=indices=pack=null
   let shadowTexture,depth
   const global={0:{buffer:camera},3:shadow,4:compare,17:ridgeView,60:{buffer:upload(lights)},
     61:null,62:device.createSampler({compare:'greater-equal',minFilter:'linear',magFilter:'linear'})}
   const mats=room.materials.map(m=>[{buffer:upload(new Float32Array(m.params))},null,...m.maps.map(id=>maps.get(id))])
   const buffers=[{arrayStride:40,attributes:['float32x3','float32x2','snorm16x4','snorm16x4','unorm8x4'].map((format,shaderLocation)=>({shaderLocation,format,offset:[0,12,20,28,36][shaderLocation]}))}]
   const blend={color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}}
   for(const [pass,kind] of ['shadow','opaque','glass'].entries()){
     const cast=pass===0,glass=pass===2
     const pipe=await device.createRenderPipelineAsync({
       label:'Orbit '+kind,layout:'auto',vertex:{module,entryPoint:cast?'roomShadow':'roomVertex',buffers},
       fragment:cast?undefined:{module,entryPoint:'roomPixel',targets:[{format:hdr,blend:glass?blend:undefined}]},
       depthStencil:cast?{...depthStencil,depthBias:-1,depthBiasSlopeScale:-1.75}:{...depthStencil,depthWriteEnabled:!glass}
     })
     pipelines[kind]={pass,pipe}
   }
   configureGraphics=quality=>{
     detail=quality;lod.reset()
     const {size,taps,anisotropy}=quality
     const sampler=device.createSampler({addressModeU:'repeat',addressModeV:'repeat',magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',maxAnisotropy:anisotropy})
     for(const row of mats)row[1]=sampler
     shadowTexture?.destroy()
     shadowTexture=device.createTexture({size:[size,size],format:depthStencil.format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING})
     global[61]=depth=shadowTexture.createView()
     lights[30]=taps
     device.queue.writeBuffer(global[60].buffer,0,lights)
     for(const name of ['shadow','opaque','glass']){
       const pipeline=pipelines[name],pipe=pipeline.pipe,cast=name==='shadow'
       pipeline.group=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:(cast?[0]:[0,3,4,17,60,61,62]).map(binding=>({binding,resource:global[binding]}))})
       pipeline.groups=cast?null:mats.map(row=>device.createBindGroup({layout:pipe.getBindGroupLayout(1),entries:row.map((resource,binding)=>({binding,resource}))}))
     }
     changed=true
   }
   configureGraphics(initialQuality)
   if(edit)edit.light=(index,t)=>{
     const j=index*16,c=Math.cos(t.a),s=Math.sin(t.a)
     for(const k of [j,j+8]){
       const x=room.lights[k],z=room.lights[k+2]
       lights[k]=x*c+z*s+(k===j?t.x:0);lights[k+2]=z*c-x*s+(k===j?t.z:0)
     }
     device.queue.writeBuffer(global[60].buffer,0,lights)
   }
   viewerData={vb,ib,mats,buffers,blend,shader,edit}
   climate.set=value=>{
     climate.strength=lights[14]=value
     device.queue.writeBuffer(global[60].buffer,0,lights)
   }
   lightLevel=(t,value)=>{
     t.level=value
     lights[t.light*16+7]=room.lights[t.light*16+7]*value
     lights[t.light*16+13]=value
     device.queue.writeBuffer(global[60].buffer,0,lights)
   }
   progress(3,84,'Loading Rowan','Character mesh, clothing and skin')
   actor=await human(device,hdr,depthStencil,earthlight)
   progress(4,94,'Preparing the first frame','Lighting, shadows and screen reflections')
   const pipe=await device.createRenderPipelineAsync({label:'Orbit pendant',layout:'auto',
     vertex:{module,entryPoint:'pendantVertex',buffers},
     depthStencil:{...depthStencil,depthBias:-1,depthBiasSlopeScale:-1.5}})
   const group=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:60,resource:global[60]}]})
   pipelines.pendant={pipe,group,pass:0}
   const humanCast=await device.createRenderPipelineAsync({layout:'auto',
     vertex:{module,entryPoint:'pendantVertex',buffers:[{arrayStride:32,attributes:[{shaderLocation:0,offset:0,format:'float32x3'}]}]},
     depthStencil:{...depthStencil,depthBias:-1,depthBiasSlopeScale:-1.5}})
   const humanGroup=device.createBindGroup({layout:humanCast.getBindGroupLayout(0),entries:[{binding:60,resource:global[60]}]})
   shade=()=>{
     const cmd=device.createCommandEncoder()
     const light=cmd.beginRenderPass({colorAttachments:[],depthStencilAttachment:{
       view:depth,depthLoadOp:'clear',depthClearValue:0,depthStoreOp:'store'}})
     draw(light,'pendant')
     light.setPipeline(humanCast);light.setBindGroup(0,humanGroup)
     const calls=actor.cast(light)
     if(stats)stats.pendant+=calls
     light.end();device.queue.submit([cmd.finish()])
   }
   screen=await device.createRenderPipelineAsync({
     label:'Orbit display aperture',layout:'auto',
     vertex:{module,entryPoint:'tvPlane',buffers},
     fragment:{module,entryPoint:'tvClear',targets:[{format:navigator.gpu.getPreferredCanvasFormat()}]},
     depthStencil:{...depthStencil,depthWriteEnabled:false}
   })
   screenGroup=device.createBindGroup({layout:screen.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:camera}}]})
 }
 function draw(encoder,kind){
   if(!pipelines[kind])return 0
   const {pass,pipe,group,groups}=pipelines[kind]
   encoder.setPipeline(pipe);encoder.setBindGroup(0,group)
   encoder.setVertexBuffer(0,vb);encoder.setIndexBuffer(ib,'uint32')
   const n=api.visible(pass,canvas.width/canvas.height)
   let submitted=0
   const focal=canvas.height/(2*eye[5])
   const cp=Math.cos(eye[4]),fx=Math.sin(eye[3])*cp,fy=Math.sin(eye[4]),fz=Math.cos(eye[3])*cp
   for(let j=0;j<n;j++){
     const i=order[j],k=i*5
     const [m,first,count]=room.draws[i]
     if(this?.playing&&m===displayUI)continue
     if(groups)encoder.setBindGroup(1,groups[m])
     const depth=(items[k]-eye[0])*fx+(items[k+1]-eye[1])*fy+(items[k+2]-eye[2])*fz
     const level=pass===0?lod.shadow(i,kind==='pendant'?5/detail.size:.004):lod.level(i,depth,items[k+3],focal,detail.mesh)
     const range=lod.range(i,level)
     const size=range?.[1]??count
     encoder.drawIndexed(size,1,range?.[0]??first,0,bulbs[i])
     submitted++
     if(stats){
       if(pass===0){stats[kind]++;stats.shadowTriangles+=size/3}
       else{
         stats.levels[level]++
         stats.triangles[level]+=size/3
         stats.original+=count/3
       }
     }
   }
   if(kind==='opaque'){
     const calls=actor.draw(encoder)
     if(stats){stats.actor=calls;stats.coarse=actor.distant}
     submitted+=calls
   }
   return submitted
 }
 function composite(enc,target,depth){
   if(!this.playing)return
   const pass=enc.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'load',storeOp:'store'}],
     depthStencilAttachment:{view:depth,depthReadOnly:true}})
   pass.setPipeline(screen);pass.setBindGroup(0,screenGroup)
   pass.setVertexBuffer(0,vb);pass.setIndexBuffer(ib,'uint32')
   pass.drawIndexed(glassDraw[2],1,glassDraw[1]);pass.end()
   if(stats)stats.aperture++
 }
 return {catalog,viewerData:()=>viewerData,captureUsage:GPUTextureUsage.COPY_SRC,inspect:frame=>stats=frame,climate,resetLOD:lod.reset,configure:q=>configureGraphics(q),moveCleaner:device=>moveCleaner(device,vb),shader,prepare,draw,composite,glassDraw,alphaMode:'premultiplied',pick,
   light:(t,value)=>lightLevel(t,value),updateActor(state){actor.pose(state);changed=true},update(s,cam){actor.update(cam,climate.strength,canvas.height,detail.mesh);if(changed){shade();changed=false}}}
}
async function start(){
 progress(0,4,'Checking WebGPU','Selecting a graphics adapter')
 const adapter=await checkGraphics()
 if(!adapter){window.orbitLoad?.finish();return}
 progress(1,7,'Loading the residence','Geometry, textures and collision data')
 const [earth,room,wasm,shader,vertices,indices,pack,earthlight,lodPack]=await Promise.all([
   initEarth(),file('room.json').then(r=>r.json()),file('room.wasm').then(r=>r.arrayBuffer()),
   file('room.wgsl').then(r=>r.text()),unpack('vertices'),unpack('indices'),file('maps.bin').then(r=>r.blob()),file('earthlight.wgsl').then(r=>r.text()),unpack('lod')])
 progress(1,44,'Building the room','Collision geometry and walking paths')
 const {instance:{exports:api}}=await WebAssembly.instantiate(wasm,{env:{angle:Math.atan2,sine:Math.sin,cosine:Math.cos}})
 const targets=await (await file('targets.json')).json()
 const robotNav=await WebAssembly.instantiate(wasm,{env:{angle:Math.atan2,sine:Math.sin,cosine:Math.cos}})
 const bot=cleaner(robotNav.instance.exports,room)
 api.obstacle(bot.x,bot.z,.59)
 let quality=graphics(),pending
 const structure=residence(api,room,earthlight+shader,vertices,indices,pack,targets,earthlight,bot,quality,meshLevels(api,room.draws,indices,lodPack))
 progress(1,48,'Preparing the Earth view','Planet textures and atmosphere')
 const {device,ctx,s,render}=await studioEngine(canvas,earth,{structure,adapter,onDeviceError:graphicsHelp})
 const frame={revision:1,first:0,indexCount:0,vertices:new Uint8Array(),indices:new Uint8Array(),probes:new Float32Array(4),plants:Array.from({length:15},()=>new Float32Array()),center:[0,0,0]}
 frame.temporal=true
 Object.assign(s,{floor:0,aa:'taa',taaSamples:quality.samples,foliageAA:false,cinematic:true,...quality.effects,grain:false,scattering:false,adapt:false,exposure:1,cacheShadows:true,sun:.3,sunHeight:.45})
 const pose=new Float32Array(api.memory.buffer,api.camera(),6),select=document.querySelector('select')
 let dirty=true,dx=0,dy=0,last=0,sample=0,cut=true
 const avatar=resident(api)
 // A desktop-launched benchmark freezes motion before the first normal tick.
 // Initialize the support solver before the first skin and cloth evaluation.
 avatar.update(1/60,0,0)
 const clearance=cameraClearance(room)
 const ui=interaction(structure,avatar,pose,select,()=>{dirty=cut=true},clearance)

 function preset(i){
   ui.free()
   const [,p,t,fov]=room.views[i]
   api.view(...p,...t.map((v,j)=>v-p[j]),fov)
   select.selectedIndex=i;dirty=cut=true
 }
 room.views.forEach(([name],i)=>select.add(new Option(name,i)))
 select.add(new Option('Follow Rowan','follow'))
 select.onchange=()=>{if(select.value==='follow')ui.follow();else preset(select.selectedIndex);select.blur()}
 ui.follow()
 const keys=new Set()
 const cinema=document.querySelector('#cinema'),panel=document.querySelector('#panel')
 const watch=document.querySelector('#watch'),actions=document.querySelector('#actions')
 let press
 // Match the glass corners using the same basis as Studio's projection.
 function projectScreen(){
   const [x,y,z,yaw,pitch,tan]=pose
   const c=Math.cos(yaw),a=Math.sin(yaw),b=Math.cos(pitch),d=Math.sin(pitch)
   const height=canvas.style.objectFit==='contain'?Math.min(innerHeight,innerWidth*canvas.height/canvas.width):innerHeight
   const f=height/(2*tan),cx=innerWidth/2,cy=innerHeight/2
   function column(X,Y,Z){
     const forward=a*X+c*Z,depth=b*forward+d*Y
     return [cx*depth+f*(c*X-a*Z),cy*depth-f*(b*Y-d*forward),0,depth]
   }
   const [,,,plane,,left,,top,right]=structure.glassDraw
   const pitchMetres=(right-left)/1280
   const matrix=[...column(0,0,pitchMetres),...column(0,-pitchMetres,0),0,0,1,0,
     ...column(plane-x,top-y,left-z)]
   panel.style.transform='matrix3d('+matrix.join(',')+')'
 }
 function play(){
   if(structure.playing)return
   structure.playing=true
   watch.hidden=true;actions.hidden=false
   dirty=true
   projectScreen()
   const player=document.createElement('iframe')
   player.title='Orbit · YouTube playlist'
   player.allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
   player.allowFullscreen=true
   player.referrerPolicy='strict-origin-when-cross-origin'
   player.src='https://www.youtube-nocookie.com/embed/Aikq-TwqSEY?listType=playlist&list=PLsO4pZoLfckdKmq_I8h01gG140II0ntgL&autoplay=1&playsinline=1&rel=0'
   panel.hidden=false
   panel.append(player)
 }
 function close(){
   if(!structure.playing)return
   panel.querySelector('iframe').remove()
   panel.hidden=true;actions.hidden=true;watch.hidden=false
   structure.playing=false;dirty=true
 }
 watch.onclick=play
 document.querySelector('#close').onclick=close
 const film=beta?{active:false}:(await import('./production.mjs')).production({canvas,api,targets,pose,play,close,clearance:cameraClearance(room),onExit(){
   keys.clear();ui.follow();dirty=cut=true
 }})
 let inspector,test,viewer,editor
 structure.examine=o=>{
   if(film.active||test?.running||settings.open)return
   keys.clear();ui.hide();press=null;structure.climate.open=false
   viewer??=showcase(device,ctx,canvas,room,structure.catalog,structure.viewerData(),()=>{
     dirty=cut=true;last=performance.now();sample=0;keys.clear();cinema.style.cursor='grab'
   })
   viewer.select(o);dirty=true
 }
 const settings=qualityWindow(device,q=>pending=q)
 quality.limit=settings.limit
 function showSettings(){
   keys.clear();ui.hide();structure.climate.open=false;press=null;settings.show()
 }
 for(const type of ['pointermove','pointerdown','pointerup','pointercancel','wheel','dblclick']){
   addEventListener(type,e=>{
     if(editor?.active){editor.pointer(e);return}
     if(viewer?.active){viewer.pointer(e);return}
     if(test?.running&&!settings.open&&e.target.id!=='flightDebug'){e.preventDefault();e.stopImmediatePropagation();return}
     settings.pointer(e)
   },{capture:true,passive:false})
 }
 onkeydown=e=>{
   if(editor?.key(e))return
   if(viewer?.active){viewer.key(e);return}
   if(e.code==='KeyI'&&!e.repeat&&!settings.open){structure.examine(ui.currentItem()??structure.catalog.find(o=>o.start===113));return}
   if(test?.running){if(e.key==='Escape')test.cancel();return}
   if(settings.open){settings.key(e);return}
   if(e.code==='KeyQ'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!film.deck?.recording){
     showSettings();return
   }
   if(e.key==='Escape'&&structure.climate.open){structure.climate.open=false;return}
   if(structure.climate.open&&/^Key[WASD]$/.test(e.code))structure.climate.open=false
   if(beta&&(['KeyR','KeyC','KeyH'].includes(e.code)||/^[1-8]$/.test(e.key)))return
   if(e.code==='KeyR'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!film.active){
     document.querySelector('#film').click();return
   }
   if(film.active){
     if(e.code==='KeyH'&&!e.repeat)film.deck.hideUI=!film.deck.hideUI
     if(e.key==='Escape')film.exit()
     else if(e.code==='Space'&&!e.repeat)film.deck.pause.click()
     return
   }
   if(e.key==='Escape'){ui.hide();if(structure.playing)close();else avatar.stand();return}
   if(e.target===select)return
   if(e.code==='KeyC'&&!e.repeat){if(ui.following)preset(0);else ui.follow()}
   if(e.code==='KeyE'&&!e.repeat)avatar.stand()
   if(/^[1-8]$/.test(e.key))preset(+e.key-1)
   if(e.code==='KeyH'&&!e.repeat){const nav=document.querySelector('nav');nav.style.display=nav.style.display?'':'none'}
   keys.add(e.code)
 }
 onkeyup=e=>keys.delete(e.code)
 onblur=()=>keys.clear()

 cinema.onwheel=e=>ui.zoom(e.deltaY)
 cinema.onpointerleave=ui.later
 cinema.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary)return
   press={x:e.clientX,y:e.clientY,drag:false}
   cinema.setPointerCapture(e.pointerId)
 }
 cinema.onpointermove=e=>{
   if(!press||!cinema.hasPointerCapture(e.pointerId)){if(!film.active&&!e.buttons)ui.hover(e);cinema.style.cursor='grab';return}
   if(!press.drag&&Math.hypot(e.clientX-press.x,e.clientY-press.y)<4)return
   press.drag=true;ui.hide();cinema.style.cursor='grabbing'
   dx+=e.movementX;dy+=e.movementY;dirty=true
 }
 cinema.onpointerup=e=>{
   if(e.button===0&&press&&!press.drag&&!film.active)ui.click(e)

   press=null;cinema.style.cursor='grab'
 }
 cinema.onpointercancel=()=>{press=null}
 onresize=()=>{dirty=cut=true}
 progress(4,98,'Rendering the room','Camera and interaction controls')
 const {controls}=await import('./controls.mjs')
 const hud=controls(device,film,structure.climate,showSettings)
 const tools={
   device,busy:()=>film.active||structure.playing||editor?.active,
   snapshot(){
     keys.clear();ui.hide();structure.climate.open=false
     return {pose:pose.slice(),quality:pending??quality}
   },
   set:q=>pending=q,
   view(i){
     const [,p,t,fov]=room.views[i]
     api.view(...p,...t.map((v,j)=>v-p[j]),fov)
     dirty=cut=true
   },
   restore(original){pose.set(original.pose);pending=original.quality;dirty=cut=true},
   apply:(...args)=>settings.applyPreset(...args)
 }
 test=benchmark(s,tools)
 settings.attach(test)
 {
   const {arrange}=await import('./arrange.mjs?v=5')
   editor=arrange({device,pose,clearance,structure,api,nav:robotNav.instance.exports,room,avatar,bot,
     allowed:()=>!viewer?.active&&!test.running&&!settings.open&&!film.active,
     contextActions:(x,y)=>{
       const options=ui.contextActions(x,y)
       if(structure.playing)options.buttons.unshift({label:'Stop TV',run:close})
       return options
     },
     invalidate:()=>{dirty=cut=true;s.cacheShadows=false},
     pause:()=>{ui.hide();keys.clear();press=null;structure.climate.open=false},
     resume:()=>{ui.hide();keys.clear();last=performance.now();cinema.style.cursor='grab'}
   })
   addEventListener('contextmenu',editor.context,true)
 }
 if(!beta)inspector=(await import('../orbit-debug.mjs')).orbitDebug(s,canvas,{...tools,test})
 if(beta&&new URLSearchParams(location.search).has('benchmark')){
   history.replaceState(null,'',location.pathname)
   settings.runTest()
 }
 let nextFrame=0
 async function tick(now){
   if(viewer?.frozen){viewer.paint();requestAnimationFrame(tick);return}
   editor?.animate(now)
   test.advance(performance.now())
   const testing=test.running
   if(quality.limit&&!testing&&!pending&&!film.deck?.recording){
     if(now+.5<nextFrame){requestAnimationFrame(tick);return}
     const period=1000/quality.limit
     nextFrame=(nextFrame&&now-nextFrame<period?nextFrame:now)+period
   }else nextFrame=0
   if(pending){
     if(pending.mesh!==quality.mesh||pending.size!==quality.size||pending.anisotropy!==quality.anisotropy)structure.configure(pending)
     quality=pending;pending=null;Object.assign(s,quality.effects);s.taaSamples=quality.samples;dirty=cut=true
   }
   const forward=keys.has('KeyW')-keys.has('KeyS'),right=keys.has('KeyD')-keys.has('KeyA')
   const dt=Math.min(.05,(now-last)/1000);last=now
   const movie=film.active?film.frame(now):null
   if(!editor?.active&&!testing&&!movie&&bot.step(dt,avatar.state)){
     structure.moveCleaner(device);api.obstacle(bot.x,bot.z,.59);dirty=true
   }
   const active=(!editor?.active||editor.waiting)&&!testing&&!movie&&ui.update(dt,forward,right)
   structure.updateActor(movie?.state??avatar.state)
   if(movie||dirty||active||forward||right){sample=0;canvas.dataset.settled='false'}
   {
     if(testing||editor?.active)sample=0
     else if(movie)cut=movie.cut
     else if(ui.following)ui.camera(dt,dx,dy)
     else{
       const before=Array.from(pose.subarray(0,3))
       api.step(dt,forward,right,dx,dy)
       const after=Array.from(pose.subarray(0,3))
       pose.set(clearance.constrain(before,after,dt,true))
     }
     dx=dy=0;dirty=false
     const [x,agl,z,yaw,pitch,tan]=pose
     if(cut)structure.resetLOD()
     Object.assign(s,{x,agl,z,yaw,pitch,tan,cameraCut:cut,staticSample:sample})
     cut=false
     const scale=Math.min(quality.scale,device.limits.maxTextureDimension2D/Math.max(innerWidth,innerHeight))
     const w=movie?.capture?.width??Math.max(1,Math.round(innerWidth*scale)),h=movie?.capture?.height??Math.max(1,Math.round(innerHeight*scale))
     if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
     if(structure.playing)projectScreen()
     const target=ctx.getCurrentTexture()
     if(inspector)structure.inspect(inspector.begin(now,settings.open||film.deck?.recording||!!document.querySelector('nav').style.display||film.deck?.hideUI))
     render(target,s,false,frame)
     inspector?.end(quality)
     if(viewer?.active)viewer.capture(target)
     else if(settings.open)settings.paint(target)
     else if(editor?.active)editor.paint(target)
     else if(!testing)hud(target)
     s.cacheShadows=true
     await device.queue.onSubmittedWorkDone()
     window.orbitLoad?.finish()
     canvas.dataset.ready='true'
     if(++sample>s.taaSamples)canvas.dataset.settled='true'
   }
   requestAnimationFrame(tick)
 }
 requestAnimationFrame(tick)
}
addEventListener('unhandledrejection',e=>status.textContent=e.reason.message)
start().catch(e=>{status.textContent=e.message;console.error(e)})
