import {assetFetch as fetch} from './encrypted-assets.mjs'
import {bakeCrowns,uploadCrowns,matchCoverage} from './crown-atlas.mjs'
import {installBlades,meadowBuffer} from './meadow.mjs'
import {timed,diagnostics} from './startup.mjs'
import {canopyWeather} from './canopy-weather.mjs'
import {makeGrassPlacement} from './grass-placement.mjs'
import {makeDetailPlacement} from './detail-placement.mjs'
import {growthMesh} from './ecology.mjs'
import {shootPass} from './shoots.mjs'
import {uploadSprigs} from './sprigs.mjs'
import {extendTrees,barkTile} from './wood.mjs'
import {makeCrownSort} from './crown-sort.mjs'
import {makeHiZ} from './hiz.mjs'
// Keep each stable card in the same pass for its entire life. The shader
// handles its share of the mesh fade, even when a worker frame is reused.
export function blendedCrown(farStream,distanceSquared,stable){
  return farStream||stable||distanceSquared>156*156
}
// Keep the existing linear histogram. Resolve collisions inside each
// bucket so a pair cannot swap whenever one crosses a bin boundary.
export function insertCrown(bins,links,depths,id,distance,stable){
  // 32 bins per metre through the dense individual tree ring, then one.
  const slot=stable&&distance<1024?Math.floor(distance*32):
    Math.min(bins.length-1,Math.floor(distance)+(stable?31744:0))
  let next=bins[slot],previous=0
  if(stable){
    depths[id]=distance
    while(next&&depths[next]>=distance){
      previous=next
      next=links[next]
    }
  }
  links[id]=next
  if(previous)links[previous]=id
  else bins[slot]=id
}
export async function botanicalData(geometry){
  const url=new URL('botany.bin',import.meta.url)
  const bytes=url.protocol==='file:'&&typeof process!=='undefined'
    ?new Response(await (await import('node:fs/promises')).readFile(url))
    :await fetch(url)
  const data=await new Response(bytes.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const table=new Uint32Array(data,0,28)
  const pixels=86*4*(256**2+128**2+64**2+32**2+16**2+8**2)
  if(data.byteLength!==112+(table[26]+table[27])*48+pixels)throw Error('Invalid plant data')
  return extendTrees(data,(await geometry)?.parts)
}
// Keep the software atlas straight-alpha. Only the GPU copy is premultiplied.
export async function prepareAtlas(geometry,withCrowns=false,crownBake=bakeCrowns){
  const data=await botanicalData(geometry)
  const models=new Uint32Array(data,0,28)
  let start=112+(models[26]+models[27])*48
  const bark=barkTile()
  new Uint8Array(data,start,bark.length).set(bark)
  const crowns=withCrowns?await crownBake(data):null
  const coverage=[]
  for(let m=0;m<6;m++){
    const n=256>>m,size=n*n*86*4
    if(m)for(let y=0;y<n;y++)for(let x=0;x<n;x++)for(let c=0;c<4;c++){
      const a=4*(4*n*y+2*x)+c,b=a+8*n
      bark[4*(y*n+x)+c]=(bark[a]+bark[a+4]+bark[b]+bark[b+4])*.25
    }
    new Uint8Array(data,start,n*n*4).set(bark.subarray(0,n*n*4))
    const sheets=new Uint8Array(data,start,n*n*16*4)
    premultiplyLeaves(sheets)
    for(let i=1;i<=4;i++){
      const cut=sheets.subarray(i*n*n*4,(i+1)*n*n*4)
      if(!m)coverage[i]=matchCoverage(cut)
      else matchCoverage(cut,coverage[i])
    }
    start+=size
  }
  return withCrowns?{data,crowns}:data
}
async function loadAtlas(){
  if(typeof Worker!=='undefined'){
    let worker,timer
    try{
      worker=new Worker(new URL('./plant-worker.mjs',import.meta.url),{type:'module'})
      const result=await new Promise((resolve,reject)=>{
        worker.onerror=worker.onmessageerror=reject
        worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
        timer=setTimeout(()=>reject(Error('Tree worker timed out')),30000)
        worker.postMessage(null)
      })
      diagnostics.treeCache=result.hit?'hit':'generated'
      return result
    }catch(error){console.warn('Preparing foliage locally',error)}
    finally{clearTimeout(timer);worker?.terminate()}
  }
  diagnostics.treeCache='local'
  return prepareAtlas(undefined,true)
}
let pendingAtlas
export function primeAtlas(){
  if(!pendingAtlas){
    pendingAtlas=timed('vegetation',loadAtlas)
    pendingAtlas.catch(()=>{pendingAtlas=null})
  }
  return pendingAtlas
}
export function attachPlants(earth,data){
  const mem=earth.memory
  const p=mem.buffer.byteLength
  const table=new Uint32Array(data,0,28)
  const size=112+(table[26]+table[27])*48+86*256*256*4
  mem.grow(Math.ceil(size/65536))
  new Uint8Array(mem.buffer,p,size).set(new Uint8Array(data,0,size))
  // Software leafPixel clamps both axes, so fit the full trunk into its tile.
  const mesh=new Float32Array(mem.buffer,p+112,table[8]*12)
  for(let i=0;i<mesh.length;i+=12){
    if(mesh[i+7]===0)mesh[i+11]=(mesh[i+11]+.21)/6.24
  }
  earth.setPlants(p)
}
// Only the GPU upload copy is modified. Hardware filtering must blend
// colour times coverage before interpolating between texels and mip levels.
export function premultiplyLeaves(pixels){
  for(let i=0;i<pixels.length;i+=4){
    const a=pixels[i+3]
    if(a===255)continue
    for(let k=i;k<i+3;k++)pixels[k]=Math.round(pixels[k]*a/255)
  }
  return pixels
}
// The four fade endpoints match grow() and the Hi-Z compute pass. The
// tint seed is constant for each plant across camera and shadow updates.
export function grassEnd(seed){
  return 13.25+1.25*(Math.floor(seed*128)&3)
}
export function collectGrass(arrays,countFor,p,blades){
  let end=0
  // Worker snapshots may be reused while the eye moves. Keep the existing
  // 4 m prefetch margin; the compute pass checks the current eye each frame.
  for(let m=4;m<=6;m++){
    const src=arrays[m],size=countFor(m)*8
    for(let i=0;i<size&&end<blades.length;i+=8){
      if(src[i+7]>=2)continue
      const x=src[i]-p[0],z=src[i+2]-p[2],xz=x*x+z*z
      if(xz>441)continue
      const y=src[i+1]+.5*src[i+3]-p[1],limit=grassEnd(src[i+6])+4
      if(xz+y*y>limit*limit)continue
      for(let j=0;j<8;j++)blades[end++]=src[i+j]
    }
  }
  return end/8
}
// Bulk copy directly into the per-renderer WASM upload buffer. Stable cards
// already share a draw, so both streams stay contiguous for the GPU sort.
export function packForest(arena,arrays,countFor,p,rebuild,light,models,draws){
  const {packed,ranges,shadows,camera,prepareForest}=arena
  for(const list of draws)list.length=0
  let cursor=0
  for(let m=0;m<15;m++){
    const n=countFor(m)
    if(n){
      packed.set(arrays[m].subarray(0,n*8),cursor*8)
      if(m<13)draws[0].push([models[2*m+1],n,models[2*m],cursor,m])
      cursor+=n
    }
    ranges[m+1]=cursor
  }
  if(cursor>ranges[13])draws[2].push([models[27],cursor-ranges[13],models[26],ranges[13],13])
  camera.set(p.subarray(0,32))
  const used=prepareForest(rebuild,light,(p[70]&2?1:0)|(p[70]&1048576?2:0))
  if(used<0)throw RangeError('Invalid forest upload ranges')
  if(light)for(let m=0;m<14;m++){
    const n=shadows[m+1]-shadows[m]
    if(n)draws[1].push([models[2*m+1],n,models[2*m],shadows[m],m])
  }
  return used*8
}
export async function nursery(device,module,globals,buffers,format,depthStencil,earth,ridgeView,planet,routes,field=meadowBuffer(device)){
  const cover=device.createTexture({size:[1536,1536],format:'rgba8unorm',
    usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING})
  const coverView=cover.createView()
  const geometry=[...buffers,{arrayStride:32,stepMode:'instance',attributes:[
    {shaderLocation:3,offset:0,format:'float32x4'},{shaderLocation:4,offset:16,format:'float32x4'}]}]
  const pipeline=(shadow,distant=false,depthOnly=false,overlap=false)=>device.createRenderPipelineAsync({layout:'auto',
    vertex:{module,entryPoint:shadow?'leafCast':'foliage',buffers:geometry},
    fragment:{module,entryPoint:overlap?'overlapFragment':depthOnly?'crownDepth':shadow?'leafShadow':distant?'farFragment':'leafFragment',
      targets:shadow?[]:[overlap?{format:'rgba16float'}:depthOnly?{format,writeMask:0}:distant?{format,blend:{
        color:{srcFactor:'one',dstFactor:'one-minus-src-alpha'},
        alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}
      }}:{format}]},

    depthStencil:shadow?{...depthStencil,depthBias:-1,depthBiasSlopeScale:-1.75}:distant?{...depthStencil,depthWriteEnabled:false}:depthStencil})
  const coverageJob=device.createRenderPipelineAsync({
    label:'Forest shadow footprints',layout:'auto',
    vertex:{module,entryPoint:'castCrown',buffers:[{arrayStride:32,stepMode:'instance',
      attributes:[0,1].map(i=>({shaderLocation:i,offset:16*i,format:'float32x4'}))}]},
    fragment:{module,entryPoint:'shadeCrown',targets:[{format:'rgba8unorm',blend:{
      color:{srcFactor:'one-minus-dst',dstFactor:'one'},alpha:{srcFactor:'one-minus-dst-alpha',dstFactor:'one'}
    }}]}
  })
  const [coverage,{data,crowns},p,canopy]=await Promise.all([
    coverageJob,primeAtlas(),
    Promise.all([pipeline(false),pipeline(true),pipeline(false,true),pipeline(false,false,true),pipeline(false,false,false,true)]),
    canopyWeather(device,module,globals,planet)
  ])
  // Release the large temporary CPU atlas after this renderer takes it.
  pendingAtlas=null
  const models=new Uint32Array(data,0,28).slice()
  const buffer=(size)=>device.createBuffer({size,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST})
  // Retain only the four tree meshes until first use, never the atlas.
  let placement,compiling=false,onGPU=false
  let growth=null,growthEnabled=false
  let treeSource=data.slice(0,112+models[8]*48),shoots=null,detailEnabled=false
  const casters=buffer(90000*32)
  let used=0
  function shadows(encoder){
    const pass=encoder.beginRenderPass({colorAttachments:[{view:coverView,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]})
    if(used){
      pass.setPipeline(coverage)
      pass.setBindGroup(0,coverageGroup)
      pass.setVertexBuffer(0,casters)
      pass.draw(12,used/8)
    }
    pass.end()
    return used?1:0
  }
  const bytes=(models[26]+models[27])*48
  installBlades(data,models)
  const vertex=buffer(bytes)
  device.queue.writeBuffer(vertex,0,data,112,bytes)
  const instances=device.createBuffer({size:32*184000,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST|GPUBufferUsage.STORAGE})
  const hiz=await makeHiZ(device,globals[0].buffer,instances,field)
  const ids=hiz.arena.indexMesh(data,bytes/48)
  const indices=device.createBuffer({size:ids.byteLength,usage:GPUBufferUsage.INDEX|GPUBufferUsage.COPY_DST})
  device.queue.writeBuffer(indices,0,ids)
  // Keep the software renderer's packed layout. Only the 16 material
  // layers and nine live detail pages need keeping on the GPU.
  const leaves=device.createTexture({size:[256,256,25],format:'rgba8unorm',mipLevelCount:6,
    usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST})
  let start=112+bytes
  for(let m=0;m<6;m++){
    const n=256>>m
    device.queue.writeTexture({texture:leaves,mipLevel:m},new Uint8Array(data,start,n*n*16*4),
      {bytesPerRow:n*4,rowsPerImage:n},[n,n,16])
    start+=n*n*86*4
  }
  // Optional close sprigs use a canvas. Headless Dawn can draw the baked models independently.
  if(typeof OffscreenCanvas!=="undefined")uploadSprigs(device,leaves)
  const resources=[...globals]
  resources[56]={buffer:field}
  resources[51]=canopy.view
  resources[17]=ridgeView
  uploadCrowns(device,crowns,resources)
  function depthReady(){return true}
  resources[5]=leaves.createView({dimension:'2d-array'})
  resources[1]=device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',addressModeU:'repeat',addressModeV:'repeat',addressModeW:'repeat'})
  const coverageGroup=device.createBindGroup({layout:coverage.getBindGroupLayout(0),
    entries:[0,1,54].map(binding=>({binding,resource:resources[binding]}))})
  const bind=(q,i)=>{
    resources[26]={buffer:routes}
    const slots=i===1||i===3?[0,1,5,27]:[0,1,3,4,5,7,17,27,51]
    slots.push(26,54,55,56)
    if(i===2||i===3)slots.push(34)
    return device.createBindGroup({layout:q.getBindGroupLayout(0),
      entries:slots.map(binding=>({binding,resource:resources[binding]}))})
  }
  let layer,layerZ,layerDepthView,split=false
  const sets=p.map((q,i)=>i===2||i===3?null:bind(q,i))
  function resizeLayer(w,h){
    if(layer?.width===w&&layer.height===h)return
    layer?.destroy();layerZ?.destroy()
    const size=[w,h],usage=GPUTextureUsage.RENDER_ATTACHMENT
    layer=device.createTexture({label:'Tree overlap',size,format:'rgba16float',usage:usage|GPUTextureUsage.TEXTURE_BINDING})
    layerZ=device.createTexture({size,format:'depth32float',usage})
    layerDepthView=layerZ.createView()
    resources[34]=layer.createView()
    sets[2]=bind(p[2],2);sets[3]=bind(p[3],3)
  }
  resizeLayer(1,1)
  // Conservative bounding spheres keep off-camera crowns that can cast
  // shadows. Compact both lists into a single upload when the view changes.
  // Sort both streams together. Moving between the dense and sparse
  // lists must not change an individual crown’s depth or draw order.
  const weatherGroups=p.map((pipeline,i)=>i===0||i===2||i===4?device.createBindGroup({
    layout:pipeline.getBindGroupLayout(1),entries:planet.entries.filter(({binding})=>[0,1,3,4].includes(binding))
  }):null)
  const bins=new Uint32Array(48128),links=new Uint32Array(86001),refs=new Uint32Array(86001)
  const depths=new Float64Array(links.length)
  const draws=[[],[],[]],packed=hiz.packed,patches=hiz.arena.patches
  const localArrays=Array.from({length:14},(_,i)=>new Float32Array(earth.memory.buffer,earth.plantPtr(i),36000*8))
  localArrays.push(new Float32Array(earth.memory.buffer,earth.standPtr(),50000*8))
  let sorter,starting=false,gpu=false
  function sortReady(request){
    if(request&&!starting){
      starting=true
      makeCrownSort(device,globals[0].buffer,hiz).then(value=>{sorter=value}).catch(error=>{
        console.warn('Using CPU crown ordering',error)
        document.getElementById('plantInfo').textContent='GPU sort unavailable. Using CPU ordering.'
      })
    }
    return !!(request&&sorter)
  }
  // Retain identities from the last lightweight upload just once on
  // braking. Height and tint are stable across chart and worker changes.
  let recovering=false
  const priorCards=new Map()
  const cardKey=(height,tint)=>Math.round(height*65536)*1048576+Math.round(tint*65536)
  // High bits carry the previous layout opacity. Keep species and fade below 8.
  function recoveryTag(height,tint,opacity){
    const start=priorCards.get(cardKey(height,tint))
    // Retain only shared crowns at cruise entry. New ground at speed must
    // use its own distance fade. Braking still brings absent crowns from zero.
    if(lastFast)return start!=null&&start>Math.round(opacity*255)?8*(1+start):0
    return (start??0)<Math.round(opacity*255)?8*(1+(start??0)):0
  }
  // Fill the inner hole in the normal card stream while mesh distance
  // is moving. Both models use exactly the same aligned root. Never
  // generate another card for a tree already in the overlap band.
  const closeCards=new Set()
  let pairedCards=new Float32Array(0)
  function completePairs(arrays,countFor,eyeX,eyeZ){
    const cards=arrays[13],n=countFor(13)
    const total=countFor(0)+countFor(1)+countFor(2)+countFor(3)
    if(!total)return n
    const size=(n+total)*8
    if(pairedCards.length<size)pairedCards=new Float32Array(size+8192)
    pairedCards.set(cards.subarray(0,n*8))
    // The mesh and card streams are generated in the same tangent chart.
    // Quantize both coordinates to a millimetre for a single numeric key.
    closeCards.clear()
    const identity=(a,i)=>Math.round(a[i]*1024)*134217728+Math.round(a[i+2]*1024)
    for(let i=0;i<n*8;i+=8){
      if(Math.abs(cards[i]-eyeX)<300&&Math.abs(cards[i+2]-eyeZ)<300)
        closeCards.add(identity(cards,i))
    }
    let end=n*8
    for(let m=0;m<4;m++){
      const src=arrays[m],count=countFor(m)
      for(let i=0;i<count*8;i+=8){
        if(closeCards.has(identity(src,i)))continue
        for(let j=0;j<8;j++)pairedCards[end++]=src[i+j]
      }
    }
    arrays[13]=pairedCards
    return end/8
  }
  let lastFast=false
  let residentRoots=false
  let grass,grassStarted=false,gpuGrass=false
  const blades=new Float32Array(8192*8)
  function update(p,rebuildCover,request,castersNeeded,stream,clustered,paired=false,dirty=true){
    const arrays=(stream??localArrays).slice()
    let bladeCount=-1,cardCount=-1
    const countFor=i=>i===13&&cardCount>=0?cardCount:i===12&&bladeCount>=0?bladeCount:stream?arrays[i].length/8:i===14?earth.standSize():earth.plantCount(i)
    const dense=!!(p[70]&2)
    const roots=dense?countFor(4)+countFor(5)+countFor(6):0
    const capacity=Math.min(8192,roots)
    const fast=!!(p[70]&1048576)
    if(!fast&&p[74]&&p[15]<270)cardCount=completePairs(arrays,countFor,p[0],p[2])
    if(lastFast!==fast&&p[75]>0){
      recovering=true
      priorCards.clear()
      for(const draw of draws[2]){
        const end=(draw[3]+draw[1])*8
        for(let i=draw[3]*8;i<end;i+=8)priorCards.set(cardKey(packed[i+3],packed[i+6]),
          Math.round(255*(1-2*(packed[i+7]%1))))
      }
    }else if(!p[75]){
      recovering=false
      if(priorCards.size)priorCards.clear()
    }
    lastFast=fast
    const needLight=castersNeeded&&p[15]<160
    gpuGrass=false
    if(dense){
      bladeCount=0
      if(request&&p[57]>.5&&roots>=1024&&!paired){
        // Reserve the tail beyond all uploaded plants and shadow records.
        let n=0
        for(let m=0;m<14;m++)n+=countFor(m)
        if(n*(p[15]<160?2:1)+countFor(14)+capacity<=184000){
          if(!grassStarted){
            grassStarted=true
            makeGrassPlacement(device,instances).then(value=>{grass=value})
              .catch(error=>console.warn('Using CPU grass placement',error))
          }
          gpuGrass=!!grass
        }
      }
      if(!gpuGrass){
        bladeCount=collectGrass(arrays,countFor,p,blades)
        arrays[12]=blades
      }
    }
    // Reserve room for every camera-facing record before bypassing CPU
    // rejection. Conservatively allow for a duplicate light list.
    growthEnabled=!!(p[70]&64)
    if(growthEnabled){
      growth??=shootPass(device,null,buffer,growthMesh)
    }
    detailEnabled=!!(p[70]&4)
    if(detailEnabled){
      if(!shoots){
        shoots=shootPass(device,treeSource,buffer)
        treeSource=null
      }
    }
    let all=countFor(14)
    if(request)for(let m=0;m<14;m++)all+=countFor(m)
    gpu=request&&all<=184000
    if(gpu&&p[15]<160&&2*all-countFor(14)>184000)gpu=false
    // Only the stable packed path guarantees four contiguous species
    // ranges. Small stands avoid the extra compute dispatch.
    const packedTrees=gpu&&p[57]>.5&&!paired
    const eligible=packedTrees&&(detailEnabled||growthEnabled)&&
      countFor(0)+countFor(1)+countFor(2)+countFor(3)>=512
    if(eligible&&!compiling){
      compiling=true
      makeDetailPlacement(device,instances).then(value=>{placement=value})
        .catch(error=>console.warn('Using CPU tree detail placement',error))
    }
    onGPU=eligible&&!!placement
    if(onGPU)placement.prepare(p,countFor,detailEnabled?shoots:null,growthEnabled?growth:null)
    else{
      if(growthEnabled)growth.update(p,arrays,countFor)
      if(detailEnabled)shoots.update(p,arrays,countFor)
    }
    // Stable GPU placement writes only into the reserved tail. Shadow
    // refreshes may update casters without resending the same plant roots.
    const reusable=packedTrees&&gpuGrass
    const skipRoots=reusable&&residentRoots&&!dirty
    residentRoots=reusable
    if(packedTrees){
      used=packForest(hiz.arena,arrays,countFor,p,rebuildCover,needLight,models,draws)
      if(gpuGrass){
        const dest=184000-capacity
        draws[0].push([models[25],capacity,models[24],dest,12])
        // Crossed meadow cards already cast the whole tuft shadow.
      }
      finish(p,clustered,hiz.arena.shadows[14]*8,skipRoots?hiz.arena.shadows[0]*8:0)
      if(gpuGrass)grass.prepare(p,hiz.arena.ranges[4],roots,184000-capacity,hiz.preceding)
      return
    }
    let cursor=0,count=0
    used=0
    if(!gpu)bins.fill(0)
    draws[2].length=0
    const h=p[3],w=p[7]*h,nx=Math.hypot(1,w),ny=Math.hypot(1,h)
    for(let light=0;light<2;light++){
      const list=draws[light]
      list.length=0
      if(light&&!needLight)continue
      for(let m=0;m<(light?14:15);m++){
        if(light&&fast&&m<4)continue
        const records=arrays[m],size=countFor(m)*8,first=cursor
        if(gpu&&!light&&m<13&&(!rebuildCover||m>=4)){
          if(size){
            packed.set(records.subarray(0,size),cursor)
            list.push([models[2*m+1],size/8,models[2*m],cursor/8,m])
            cursor+=size
          }
          continue
        }
        for(let i=0;i<size;i+=8){
          const x=records[i],height=records[i+3],y=records[i+1]+(height*.5),z=records[i+2]
          const r=height*(m<4?1.32:m>=13?1.45:m>=4&&m<=6&&records[i+7]>1?3.5:1.26)
          // Studio beds keep both tree representations resident. Reject
          // only outside the whole fade interval, including shadow draws.
          if(paired&&(m<4||m===13)){
            const d2=(x-p[0])**2+(z-p[2])**2+p[15]**2
            if(m===13?d2<(5.1*height)**2:d2>(9.3*height)**2)continue
          }
          if(light){
            if(m===12&&(p[70]&2)){
              // Shadows draw directly, bypassing camera Hi-Z compaction.
              const limit=grassEnd(records[i+6])+.01
              if((x-p[0])**2+(y-p[1])**2+(z-p[2])**2>limit*limit)continue
            }
            const dx=x-p[20],dy=y-p[21],dz=z-p[22]
            // The long light-space depth is for mountain silhouettes.
            // Retain the local caster budget for animated leaves.
            if(Math.abs(dx*p[16]+dy*p[17]+dz*p[18])>p[23]*2.64+r||
               Math.abs(dx*p[24]+dz*p[26])>p[23]+r||
               Math.abs(dx*p[28]+dy*p[29]+dz*p[30])>p[23]+r)continue
          }else{
            const dx=x-p[0],dy=y-p[1],dz=z-p[2]
            if(rebuildCover&&(m<4||m>=13)&&Math.abs(dx)<1680&&Math.abs(dz)<1680){
              const d2=dx*dx+dz*dz+p[15]*p[15]
              if(fast?m>=13:m===14||(m===13)===(d2>=36*height*height)){
                patches[used++]=x
                patches[used++]=z
                patches[used++]=height
                patches[used++]=2*Math.floor(records[i+7])+1-2*(records[i+7]%1)
                patches[used++]=records[i+4]
                patches[used++]=records[i+5]
                patches[used++]=records[i+6]
                patches[used++]=records[i+1]
              }
            }
            const d=dx*p[12]+dy*p[13]+dz*p[14]
            if(!gpu&&(d+r<p[27]||Math.abs(dx*p[4]+dy*p[5]+dz*p[6])>d*w+r*nx||
               Math.abs(dx*p[8]+dy*p[9]+dz*p[10])>d*h+r*ny))continue
          }
          if(!light&&m>=13){
            const d2=(x-p[0])**2+(y-p[1])**2+(z-p[2])**2
            const stable=p[57]>.5
            if(blendedCrown(m===14,d2,stable)){
              refs[++count]=m===14?i+1:i
              if(!gpu)insertCrown(bins,links,depths,count,Math.sqrt(d2),stable)
              continue
            }
          }
          if(cursor+8>packed.length)break
          for(let k=0;k<8;k++)packed[cursor++]=records[i+k]
        }
        const mesh=Math.min(13,m)
        if(first!==cursor)list.push([models[2*mesh+1],(cursor-first)/8,models[2*mesh],first/8,mesh])
      }
    }
    const begin=cursor/8
    if(gpu){
      for(let j=1;j<=count;j++){
        const v=refs[j],records=arrays[13+(v&1)],i=v&~1
        for(let k=0;k<8;k++)packed[cursor++]=records[i+k]
      }
    }else for(let b=(p[57]>.5?bins.length:16384)-1;b>=0;b--){
      for(let j=bins[b];j!==0&&cursor<packed.length;j=links[j]){
        const v=refs[j],records=arrays[13+(v&1)],i=v&~1
        for(let k=0;k<8;k++)packed[cursor++]=records[i+k]
      }
    }
    if(cursor/8>begin)draws[2].push([models[27],cursor/8-begin,models[26],begin,13])
    finish(p,clustered,cursor)
  }
  function finish(p,clustered,cursor,offset=0){
    // Tag distant crowns changing opacity in the upload copy. The shader fades
    // them without touching shared worker records or resending each frame.
    if(p[75]>0&&recovering)for(const draw of draws[2]){
      const end=(draw[3]+draw[1])*8
      for(let i=draw[3]*8;i<end;i+=8){
        const dx=packed[i]-p[0],dz=packed[i+2]-p[2]
        if(dx*dx+dz*dz+p[15]*p[15]>320*320)packed[i+7]+=recoveryTag(packed[i+3],packed[i+6],1-2*(packed[i+7]%1))
      }
    }
    split=p[57]>.5&&draws[0].some(record=>record[4]<4)
    hiz.prepare([draws[0],draws[2]],gpu,clustered?packed:null,split,!!(p[70]&2),gpuGrass?grass.workload:null)
    // Cache both endpoints in one pass so transitions never force a mask redraw.
    if(recovering&&p[75]>0)for(let i=0;i<used;i+=8){
      const dx=patches[i]-p[0],dz=patches[i+1]-p[2]
      if(dx*dx+dz*dz+p[15]*p[15]>320*320)patches[i+3]+=recoveryTag(patches[i+2],patches[i+6],patches[i+3]%2)
    }
    if(used)device.queue.writeBuffer(casters,0,patches,0,used)
    if(cursor>offset)device.queue.writeBuffer(instances,offset*4,packed,offset,cursor-offset)
  }
  function bindOpaque(pass){
    pass.setPipeline(p[0]);pass.setBindGroup(0,sets[0])
    pass.setBindGroup(1,weatherGroups[0])
    pass.setVertexBuffer(0,vertex);pass.setIndexBuffer(indices,'uint16')
  }
  function draw(pass,light){
    const list=draws[light===3?2:light]
    if(!list.length)return 0
    if(light===0&&hiz.replay(pass,list.length,bindOpaque,format,depthStencil.format)){
      // executeBundles clears pass state. Shoots bind their own buffers
      // but inherit the opaque pipeline and lighting groups.
      if(detailEnabled||growthEnabled)bindOpaque(pass)
    }else{
      pass.setPipeline(p[light]);pass.setBindGroup(0,sets[light])
      if(weatherGroups[light])pass.setBindGroup(1,weatherGroups[light])
      pass.setVertexBuffer(0,vertex);pass.setIndexBuffer(indices,'uint16')
      if(light===1)pass.setVertexBuffer(1,instances)
      else if(gpu&&light>=2)pass.setVertexBuffer(1,sorter.sorted)
      else if(hiz.firstInstance)pass.setVertexBuffer(1,hiz.visible)
      for(const args of list){
        if(light===1&&args[4]===12)continue
        if(light===1)pass.drawIndexed(args[0],args[1],args[2],0,args[3])
        else if(gpu&&light>=2)hiz.issue(pass,args[5])
        else hiz.draw(pass,args)
      }
    }
    const issued=light===0?list.length+hiz.extraGrass:list.length-Number(light===1&&list.some(r=>r[4]===12))
    if(light===0&&onGPU)return issued+
      (detailEnabled?placement.draw(pass,shoots,0):0)+
      (growthEnabled?placement.draw(pass,growth,4):0)
    return issued+(light===0&&detailEnabled?shoots.draw(pass):0)
      +(light===0&&growthEnabled?growth.draw(pass):0)
  }
  // Only timestamped frames need additional render-pass boundaries.
  // Keep the same command order, including grass behind ground cover.
  function profileOpaque(next){
    const list=draws[0]
    if(!list.length)return 0
    let pass,previous,calls=list.length+hiz.extraGrass
    function begin(name){
      if(previous===name)return
      previous=name
      pass=next(name)
      bindOpaque(pass)
      if(hiz.firstInstance)pass.setVertexBuffer(1,hiz.visible)
    }
    for(const args of list){
      const m=args[4]
      begin(m<4?'Trees':m<=6?'Grass':m===12?'Dense blades':m===13?'Tree cards':'Understory')
      hiz.draw(pass,args)
    }
    if(detailEnabled||growthEnabled){
      begin('Tree details')
      if(detailEnabled)calls+=onGPU?placement.draw(pass,shoots,0):shoots.draw(pass)
      if(growthEnabled)calls+=onGPU?placement.draw(pass,growth,4):growth.draw(pass)
    }
    return calls
  }
  function submitted(){
    let count=0
    // Count uploaded roots only. GPU blade capacity includes unused slots.
    for(const group of [draws[0],draws[2]])for(const batch of group){
      if(!gpuGrass||batch[4]!==12)count+=batch[1]
    }
    return count
  }
  // Only trees in the handoff use this layer. The same geometry is never
  // submitted to both colour passes. No CPU readback or full-screen resolve.
  function overlap(encoder,depth){
    if(!split){resizeLayer(1,1);return 0}
    resizeLayer(depth.width,depth.height)
    const pass=encoder.beginRenderPass({label:'Tree overlap',
      colorAttachments:[{view:resources[34],loadOp:'clear',clearValue:[0,0,0,0],storeOp:'store'}],
      depthStencilAttachment:{view:layerDepthView,depthLoadOp:'clear',depthClearValue:0,depthStoreOp:'discard'}})
    pass.setPipeline(p[4]);pass.setBindGroup(0,sets[4]);pass.setBindGroup(1,weatherGroups[4])
    pass.setVertexBuffer(0,vertex);pass.setIndexBuffer(indices,'uint16')
    if(hiz.firstInstance)pass.setVertexBuffer(1,hiz.fading)
    let calls=0
    for(const record of draws[0])if(record[4]<4){
      if(!hiz.firstInstance)pass.setVertexBuffer(1,hiz.fading,record[3]*32)
      hiz.issue(pass,16+record[5])
      calls++
    }
    pass.end()
    return calls
  }
  function sort(encoder,indirect){
    if(onGPU)placement.run(encoder)
    if(gpu&&draws[2].length)sorter.run(encoder,draws[2][0],indirect)
  }
  function placeGrass(encoder){if(gpuGrass)grass.run(encoder)}
  return {canopy,placeGrass,profileOpaque,get gpuGrass(){return gpuGrass},leafView:resources[5],draw,update,overlap,shadows,coverView,hiz,depthReady,submitted,sort,ready:sortReady,get gpu(){return gpu}}
}
