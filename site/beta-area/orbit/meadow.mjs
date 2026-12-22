import {meadowResponse} from './meadow-response.mjs'
// One immutable 72-triangle blade mesh. The first 12 triangles survive
// into the middle band. A second indirect draw uses a prefix of the rest.
export const grassTiers={
  Performance:{reach:5.8,blades:24,ms:1.0},
  Balanced:{reach:9,blades:48,ms:1.65},
  Ultra:{reach:11,blades:48,ms:2.35},
  Cinematic:{reach:13,blades:48,ms:3.5}
}
const limit=(v,a,b)=>Math.max(a,Math.min(v,b))
export function bladeMesh(){
  const data=new Float32Array(216*12),points=[]
  let seed=90321,offset=0
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  // Best-candidate disk sampling. Each prefix distributes roots evenly
  // across the tuft so a shorter draw still covers the same footprint.
  for(let id=0;id<48;id++){
    let best=-1,x,z
    for(let k=0;k<32;k++){
      const a=rand()*6.283185,r=Math.sqrt(rand())*.82
      const u=Math.cos(a)*r,v=Math.sin(a)*r
      let nearest=4
      for(const [px,pz] of points)nearest=Math.min(nearest,(px-u)**2+(pz-v)**2)
      if(nearest>best){best=nearest;x=u;z=v}
    }
    points.push([x,z])
    const curved=id>=12&&id<24,angle=Math.atan2(z,x)+(rand()-.5)*2.1
    const dx=Math.cos(angle),dz=Math.sin(angle)
    const h=(curved?.76:.54)+rand()*.36-.14*(x*x+z*z)
    const lean=(.12+rand()*.26)*h,shade=.86+rand()*.27
    const width=(curved?.013:.009)+.0035*rand()
    function add(t,edge){
      const k=t*t*lean
      const light=shade*(.635+.418*t)
      // UV stores signed half width and blade rank for view-dependent
      // taper. The unexpanded spine and its normal stay in model space.
      data.set([x+dx*k,t===0?-.086:h*t,z+dz*k,edge*width,
        dx*.53,.848,dz*.53,13,light*.51,light*.684,light*.228,id],offset)
      offset+=12
    }
    if(curved){
      add(0,-1);add(0,1);add(.53,-.68)
      add(.53,-.68);add(0,1);add(.53,.68)
      add(.53,-.68);add(.53,.68);add(1,0)
    }else{add(0,-1);add(0,1);add(1,0)}
  }
  return data
}
export function installBlades(data,table){
  if(table[25]!==216)throw Error('Unexpected grass mesh layout')
  new Float32Array(data,112+table[24]*48,216*12).set(bladeMesh())
}
// Input to the adaptive controller is an asynchronous, timestamped GPU
// sample. Camera motion, loading and JavaScript stalls never drive it.
const measurements=new WeakMap()
export function grassCost(times){
  return (times['Dense blades']??0)+(times.Grass??0)+(times['Place dense grass']??0)
}
export function grassTiming(state,times){
  const ms=grassCost(times)
  if(ms>0&&Number.isFinite(ms))measurements.set(state,ms)
}
export function meadowFrame(){
  const params=new Float32Array(64)
  params.set(meadowResponse,12)
  let budget=1,goal=1,average=0,previous=0,mode,anchorX,anchorZ,lastType
  return (s,eye,rider,now=performance.now())=>{
    const settings=grassTiers[s.grassQuality]??grassTiers.Balanced
    const dt=Math.min(.1,Math.max(0,(now-previous)/1000))
    previous=now
    const adapt=s.profile!=='matched'&&s.grassAdaptive!==false&&!s.cruiseLOD&&s.denseGrass&&s.agl<22
    const sample=measurements.get(s)
    measurements.delete(s)
    if(mode!==settings||!adapt){
      mode=settings;budget=goal=1;average=0
    }else if(sample){
      average=average?.65*average+.35*sample:sample
      if(average>settings.ms*1.12)goal=Math.max(.42,goal-.115)
      if(average<settings.ms*.77)goal=Math.min(1,goal+.055)
    }
    budget+=(goal-budget)*(1-Math.exp(-dt*2.7))
    const density=limit(Number(s.grassDensity??100)/100,.25,1)
    const count=Math.max(12,settings.blades*density*budget)
    params.set([count,settings.reach*Math.sqrt(budget),density,budget])
    // Swept interaction from the previous to the current contact point.
    // Origin changes and teleports start a fresh stroke.
    const type=rider?2:s.grassActor==='walk'?1:
      ['fly','down','up'].includes(s.grassActor)&&s.agl<14?3:0
    const x=rider?rider.state[0]:eye[0],z=rider?rider.state[2]:eye[2]
    const radius=[0,.47,.59,4.7][type]
    const strength=type===3?.85*limit(1-s.agl/14,0,1)**2:
      type===1?.79*limit((2.42-s.agl)/.64,0,1):type===2?.94:0
    if(lastType!==type||Math.hypot(anchorX-x,anchorZ-z)>8){anchorX=x;anchorZ=z}
    params.set([x,z,anchorX,anchorZ,radius,strength,type,0],4)
    anchorX=x;anchorZ=z;lastType=type
    return params
  }
}
export function meadowBuffer(device){
  const field=device.createBuffer({label:'Grass density and contact',size:256,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  device.queue.writeBuffer(field,0,new Float32Array([48,9,1,1,0,0,0,0,0,0,0,0,...meadowResponse]))
  return field
}

// Both the flight settings and Terrain Studio edit the same saved profile.
// A URL preview is temporary until the user adjusts a control.
export function meadowControls(s,$,refresh){
  const menu=$('grassQuality'),amount=$('grassDensity'),auto=$('grassAdaptive')
  let saved={}
  try{saved=JSON.parse(localStorage.getItem('nerea.meadow.v1'))||{}}catch{}
  const requested=new URLSearchParams(location.search).get('grass')
  const known=name=>Object.hasOwn(grassTiers,name)
  if(known(requested))s.denseGrass=true
  menu.value=known(requested)?requested:known(saved.quality)?saved.quality:'Balanced'
  amount.value=known(requested)?100:(saved.density??100)
  auto.checked=saved.adaptive!==false
  function apply(save){
    s.grassDensity=amount.valueAsNumber
    s.grassQuality=menu.value
    s.grassAdaptive=auto.checked
    $('grassAmount').textContent=amount.value+'%'
    const tier=grassTiers[menu.value]
    $('grassNote').textContent='Up to '+Math.max(12,Math.ceil(tier.blades*s.grassDensity/100))+
      ' blades per clump · '+tier.reach+' m fine detail'+(auto.checked?' · '+tier.ms+' ms target':'')
    if(!save)return
    try{
      localStorage.setItem('nerea.meadow.v1',JSON.stringify({quality:menu.value,density:s.grassDensity,adaptive:auto.checked}))
      if(requested){
        const url=new URL(location.href)
        url.searchParams.delete('grass')
        history.replaceState(history.state,'',url)
      }
    }catch{}
    refresh()
  }
  menu.onchange=auto.onchange=amount.oninput=()=>apply(true)
  apply(false)
  return ()=>apply(false)
}
