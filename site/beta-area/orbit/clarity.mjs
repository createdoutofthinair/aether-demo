// One camera word keeps the ten detail switches, the selected strength and
// the motion-adjusted strength. All three are exact in the existing f32.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const strength=v=>Number.isFinite(v)?clamp(Math.round(v),0,100):75
export function clarityFrame(){
  let last,lon,lat,attenuation=0
  return (s,p,mask)=>{
    const amount=s.distanceClarity?strength(s.clarityStrength):0
    if(!amount){last=null;attenuation=0;return mask}
    const dt=last?p[11]-last[11]:0
    if(last && lon===s.lon && lat===s.lat && dt>0 && dt<=.35){
      // Express motion as pixels per 60 Hz frame at a reference 1080p.
      // Include banking, pans and translation across the middle distance.
      const delta=i=>Math.hypot(p[i]-last[i],p[i+1]-last[i+1],p[i+2]-last[i+2])
      const angle=Math.max(delta(4),delta(12))+delta(0)/350
      const speed=angle*9/(Math.max(.15,p[3])*dt)
      const t=clamp((speed-1.6)/10,0,1)
      const goal=.68*t*t*(3-2*t)
      attenuation+=(goal-attenuation)*(1-Math.exp(-dt*(goal>attenuation?22:5)))
    }else if(!last||lon!==s.lon||lat!==s.lat||dt<0||dt>.35){
      attenuation=0
    }
    last=p;lon=s.lon;lat=s.lat
    const effective=Math.round(amount*(1-attenuation))
    return mask|(amount<<10)|(effective<<17)
  }
}

// The preview only updates saved preferences when a control changes.
export function clarityControls(s,$,refresh){
  const enabled=$('distanceClarity'),slider=$('clarityStrength'),value=$('clarityValue')
  const key='nerea.clarity.v1'
  const requested=new URLSearchParams(location.search).get('clarity')
  const preview=requested!==null&&/^\d{1,3}$/.test(requested)&&+requested<=100
  let stored
  try{stored=JSON.parse(localStorage.getItem(key))}catch{}
  enabled.checked=preview?+requested>0:stored?.enabled!==false
  slider.value=preview&&+requested>0?+requested:strength(stored?.amount)
  function sync(){
    slider.disabled=!enabled.checked
    s.distanceClarity=enabled.checked
    s.clarityStrength=+slider.value
    value.textContent=slider.value+'%'
  }
  enabled.onchange=slider.oninput=()=>{
    sync()
    try{
      localStorage.setItem(key,JSON.stringify({enabled:enabled.checked,amount:s.clarityStrength}))
      if(preview){
        const url=new URL(location.href)
        url.searchParams.delete('clarity')
        history.replaceState(history.state,'',url)
      }
    }catch{}
    refresh()
  }
  sync()
  return sync
}
