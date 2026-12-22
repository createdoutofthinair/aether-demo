import binary from './render-core.mjs'
let module
export const RIDGE=1,SHADOW=2,COVER=4,PLANTS=8,REFLECT=16,WATER_VISIBLE=32
export function renderPlan(){
  module??=new WebAssembly.Module(Uint8Array.from(atob(binary),c=>c.charCodeAt(0)))
  const core=new WebAssembly.Instance(module).exports
  const camera=new Float32Array(core.memory.buffer,core.frameData(),80)
  function sun(s,dirty){
    return !!core.refreshSun(!!dirty,s.sun??-99,s.sunHeight??-99,s.bob??0,s.floor,s.x,s.z,s.agl)
  }
  function update(s,p,w,h,level,dirty,gpu,previousGpu,capture,isolated){
    camera.set(p)
    const flags=+!!s.cacheShadows+2*!!s.softShadows+4*!!s.cacheWater+8*!!capture+
      16*!!isolated?.pairedTrees+32*!!(isolated&&!isolated.water)+64*!!(isolated&&dirty)+
      128*!!s.denseGrass+256*!!s.stableTrees+512*!!s.clusterPlants+1024*!!s.detailedTrees+2048*(!isolated&&!capture)
    const mask=core.planFrame(s.time,s.lon,s.lat,s.vegetation??-1,s.terrainFlags??-1,
      level,s.yaw,s.pitch,s.bank??0,w,h,!!dirty,!!gpu,!!previousGpu,flags)
    // The old shadow map must sample its original light transform.
    if(!(mask&SHADOW)&&p[15]<160){
      for(let i=20;i<24;i++)p[i]=camera[i]
    }
    return mask
  }
  return {sun,update,plantsSubmitted:core.plantsSubmitted}
}
