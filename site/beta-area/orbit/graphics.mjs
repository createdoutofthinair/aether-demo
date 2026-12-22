import {meadowControls} from './meadow.mjs'
const names=['layeredAir','contactAO','gusts','canopyGlass','volumeShade','denseGrass','detailedTrees','livingBark', 'barkRelief', 'forestLitter', 'epiphytes', 'canopyShade', 'branchWind']
const presets={Performance:[],Balanced:['layeredAir','gusts','canopyGlass','denseGrass'],High:names}
// graphics.z packs wind (1), dense grass (2) detailed trees (4), bark (8), relief (16), litter (32), epiphytes (64), shading (128), wind (256), distant relief (512), normal/flow/cavity maps (1024–4096).
export function graphicsOptions(s){
  // graphics.x keeps layered air in bit 0 and the cinematic switches in bits 1–8.
  return [+!!s.layeredAir+2*(s.cinematicMask??0)+(s.approachGrain&&s.agl>12000&&s.agl<22000?524288:0),+!!s.contactAO,+!!s.gusts+2*!!s.denseGrass+4*!!s.detailedTrees
    +8*!!s.livingBark+16*!!s.barkRelief+32*!!s.forestLitter+64*!!s.epiphytes+128*!!s.canopyShade+256*!!s.branchWind+512*((s.terrainFlags??1)&1)+1024*(s.distantFlags??0)
    +((s.landingLights&&s.night&&s.agl<12000)?524288:0),+!!s.volumeShade]
}
export function graphicsSettings(s,$,refresh){
  const menu=$('graphicsPreset')
  const sync=()=>{
    menu.value=Object.keys(presets).find(key=>names.every(n=>s[n]===presets[key].includes(n)))??'Custom'
    for(const n of names)$(n).checked=s[n]
    if($('grassControls'))$('grassControls').hidden=!s.denseGrass
  }
  const save=shadeChanged=>{
    sync()
    // A preview link selects High until the user picks their own settings.
    try{
      const url=new URL(location.href)
      if(url.searchParams.get('graphics')==='high'||url.searchParams.has('grass')){
        url.searchParams.delete('grass')
        url.searchParams.delete('graphics')
        history.replaceState(history.state,'',url)
      }
    }catch{}
    try{localStorage.setItem('nerea.graphics.v4',JSON.stringify(names.filter(n=>s[n])))}catch{}
    refresh(shadeChanged)
  }
  let active=presets.Balanced
  try{
    const current=localStorage.getItem('nerea.graphics.v4')
    const v3=localStorage.getItem('nerea.graphics.v3')
    const previous=localStorage.getItem('nerea.graphics.v2')
    const stored=JSON.parse(current??v3??previous??localStorage.getItem('nerea.graphics'))
    if(Array.isArray(stored)){
      const oldHigh=!current&&names.slice(0,v3?7:previous?6:5).every(n=>stored.includes(n))
      active=oldHigh?presets.High:stored
    }
  }catch{}
  if(new URLSearchParams(globalThis.location?.search).get('graphics')==='high')active=presets.High
  for(const n of names){
    s[n]=active.includes(n)
    $(n).onchange=()=>{s[n]=$(n).checked;save(n==="volumeShade")}
  }
  menu.onchange=()=>{
    for(const n of names)s[n]=presets[menu.value].includes(n)
    save(true)
  }
  if($('grassQuality'))meadowControls(s,$,()=>save(false))
  sync()
}
