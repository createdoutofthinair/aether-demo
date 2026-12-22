import {renderView} from './render-views.mjs'
// Opposite pairs with one sample per row and column. Each pair is centred,
// even if motion or a cut interrupts the longer sequence.
function pattern(pairs){
  const d=4*pairs.length
  return pairs.flatMap(([x,y])=>[[x/d,y/d],[-x/d,-y/d]])
}
export const jitterPatterns={
  4:pattern([[1,3],[-3,1]]),
  8:pattern([[1,-3],[-7,-1],[3,7],[-5,5]]),
  16:pattern([[1,-5],[-13,-3],[7,15],[-5,9],
              [11,-11],[-3,-13],[15,7],[-9,1]])
}
const saturate=x=>Math.max(0,Math.min(1,x))
// Reconstruct motion of static world geometry from the two camera frames
// and axial depth without a separate velocity render target.
export function continuous(a,b){
  if(!a||a.lon!==b.lon||a.lat!==b.lat)return false
  const p=a.frame,q=b.frame
  const delta=i=>Math.hypot(p[i]-q[i],p[i+1]-q[i+1],p[i+2]-q[i+2])
  // Reset for a change of preset or strength. Motion attenuation changes
  // continuously, so exclude only the high seven bits from this key.
  return (p[77]&0x1ffff)===(q[77]&0x1ffff)&&p[69]===q[69]&&delta(0)<120&&delta(4)<.23&&delta(12)<.23&&delta(16)<.06&&
    p[57]===q[57]&&p[56]===q[56]&&p[19]===q[19]&&p[3]===q[3]&&p[7]===q[7]&&q[11]>=p[11]&&q[11]-p[11]<.35
}

export async function makeTemporal(device,module,camera){
  const pipeline=await device.createRenderPipelineAsync({
    label:'Port Meridian • temporal resolve',layout:'auto',
    vertex:{module,entryPoint:'sensor'},
    fragment:{module,entryPoint:'portResolve',targets:[{format:'rgba16float'}]}
  })
  const prior=device.createBuffer({size:320,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const axes=device.createBuffer({size:64,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST})
  const basis=new Float32Array(16),previous=new Float32Array(80)
  let phase=0,age=0,jitter=false
  let last,source,history=[],views=[],groups=[],slot=0
  function reset(){
    for(const t of history)t.destroy()
    history=[];views=[];groups=[];last=source=null;slot=0
  }
  function prepare(scene,depth,frame,s,enabled,accumulate=true){
    jitter=false
    frame[53]=0
    if(!enabled){if(source)reset();return}
    if(source!==scene){
      reset()
      source=scene
      history=[0,1].map(()=>device.createTexture({size:[scene.width,scene.height],format:'rgba16float',
        usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}))
      views=history.map(renderView)
      groups=history.map((_,i)=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
        {binding:0,resource:{buffer:camera}},{binding:8,resource:renderView(depth)},
        {binding:9,resource:renderView(scene)},{binding:24,resource:{buffer:prior}},
        {binding:25,resource:views[1-i]}
      ]}))
    }
    const samples=s.taaSamples??8,historyWeight=saturate((s.taaHistory??87)/100)
    const rejection=saturate((s.taaRejection??60)/100),foliage=accumulate&&historyWeight>0&&s.foliageAA!==false
    const current={frame,lon:s.lon,lat:s.lat,samples,historyWeight,rejection,foliage}
    const valid=accumulate&&!s.cameraCut&&continuous(last,current)&&samples===last.samples&&historyWeight===last.historyWeight&&
      rejection===last.rejection&&foliage===last.foliage&&frame[73]===last.frame[73]&&historyWeight>0
    // Positive means history is valid. Keep the foliage filter active on
    // resets too, so cuts and chart changes cannot pulse the leaf coverage.
    frame[53]=foliage?(valid?2:-2):Number(valid)
    previous.set(valid?last.frame:frame)
    // Only the resolve pipeline receives this copy. Reuse its unused wind
    // vector for history limit, rejection, still-view flag and confidence.
    previous[52]=historyWeight
    previous[53]=rejection
    previous[54]=0
    previous[55]=0
    if(valid){
      const p=last.frame
      const delta=i=>Math.hypot(frame[i]-p[i],frame[i+1]-p[i+1],frame[i+2]-p[i+2])
      const shift=delta(0)/Math.max(3,Math.min(500,s.agl||3))
      const pixels=(shift+Math.max(delta(4),delta(12)))/Math.max(1e-6,frame[55])
      const sequence=jitterPatterns[samples]
      // Only a frozen Studio scene can average coverage without history clipping.
      const still=s.staticSample>0&&pixels<.001&&sequence
      if(still)phase=(s.staticSample-1)%sequence.length
      const amplitude=saturate((52-pixels)/50)**2*saturate((60000-frame[15])/28000)*saturate(historyWeight/.65)
      jitter=!!sequence&&amplitude>.01
      if(jitter){
        const [x,y]=sequence[phase]
        phase=(phase+1)%sequence.length
        // Sample at pixel centre + (x,y). Projection is a shear, so depth
        // and the unjittered camera used for reprojection stay unchanged.
        for(let i=0;i<8;i++)basis[i]=basis[i+8]=frame[i+4]
        for(let i=0;i<3;i++){
          const unit=frame[55]*frame[12+i]*amplitude
          basis[i]-=x*unit
          basis[i+4]+=y*unit
        }
        device.queue.writeBuffer(axes,0,basis)
        previous[54]=Number(pixels<.015)
      }
      age=Math.min(age+1,64)
      previous[55]=age/(age+1)
      if(still&&jitter){
        previous[54]=2
        previous[55]=1/Math.min(s.staticSample,samples)
      }
    }else{age=phase=0}
    device.queue.writeBuffer(prior,0,previous)
    last=accumulate?current:null
  }
  // Encode the two copies around just the main scene. Queue writes alone
  // would also move the shadow maps, reflections and post-processing.
  function beginScene(enc){
    if(jitter)enc.copyBufferToBuffer(axes,0,camera,16,32)
  }
  function resolve(enc){
    if(!source)return null
    if(jitter)enc.copyBufferToBuffer(axes,32,camera,16,32)
    const output=history[slot]
    const pass=enc.beginRenderPass({colorAttachments:[{view:views[slot],loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]})
    pass.setPipeline(pipeline);pass.setBindGroup(0,groups[slot]);pass.draw(3);pass.end()
    slot=1-slot
    return output
  }
  return {prepare,beginScene,resolve}
}
