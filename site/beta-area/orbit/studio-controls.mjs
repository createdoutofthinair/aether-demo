import {CameraMotion} from './camera.mjs'

const defaults={profile:'gamesir',deadzone:12,sensitivity:10,invert:false}
function read(k){try{return localStorage.getItem(k)}catch{return null}}
function save(k,v){try{localStorage.setItem(k,v)}catch{}}
export function axes(pad,cfg){
 const dz=cfg.deadzone/100
 const axis=i=>{
   const v=pad.axes[i]||0
   return Math.sign(v)*Math.max(0,Math.abs(v)-dz)/(1-dz)
 }
 const curve=v=>v*(.38+.62*Math.abs(v))*cfg.sensitivity/10
 const held=i=>Number(!!pad.buttons[i]?.pressed)
 const lt=pad.buttons[6]?.value||0,rt=pad.buttons[7]?.value||0
 return {side:axis(0)+held(15)-held(14),forward:-axis(1)+held(12)-held(13),
   turn:curve(axis(2)),tilt:curve(axis(3))*(cfg.invert?1:-1),run:held(4)||held(5)||held(10),lt,rt}
}
export function studioControls(s,draw,walking,availableFilters=null){
 const $=id=>document.getElementById(id)
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 const camera=new CameraMotion()
 const cfg={...defaults}
 try{Object.assign(cfg,JSON.parse(read('nerea-controller')))}catch{}
 const group=document.createElement('div')
 group.innerHTML=`<label>Cinematic look<input id="cinematic" type="checkbox"></label>
 <details id="lens"><summary>Cinematic filters</summary></details>
 <details><summary>Camera &amp; controller</summary>
 <label for="smooth">Camera smoothing <output></output></label><input id="smooth" type="range" min="0" max="100">
 <p id="padState">Connect a controller and press a button.</p>
 <label for="profile">Controller layout</label><select id="profile"><option value="gamesir">GameSir / Xbox</option><option value="playstation">PlayStation</option><option value="switch">Nintendo Switch</option></select>
 <label for="deadzone">Deadzone <output></output></label><input type="range" id="deadzone" min="5" max="30">
 <label for="sensitivity">Sensitivity <output></output></label><input type="range" id="sensitivity" min="5" max="20">
 <label>Invert vertical look<input id="invert" type="checkbox"></label>
 <p>${walking?'Left stick or D-pad to walk, right stick to look. Hold a bumper or L3 to run. Start toggles walk mode.':'Orbit with either stick. Triggers zoom. Start fits the building.'} Press Y, Triangle or Switch X for night. Use View or Select for cinematic look.</p>
 <p>Controller, smoothing and filter settings are shared with the game.</p></details>`
 ;($('night').closest('.switches')||$('night').closest('label')).after(group)
 const filters={cinematic:'',bloom:'Soft bloom',grade:'Filmic colour',vignette:'Vignette',adapt:'Auto exposure',flare:'Lens flare',scattering:'Light scattering',grain:'Fine grain'}
 for(const [name,label] of Object.entries(filters)){
   if(label && availableFilters && !availableFilters.includes(name))continue
   if(label)$('lens').insertAdjacentHTML('beforeend',`<label>${label}<input type="checkbox" id="${name}"></label>`)
   const el=$(name),stored=read('nerea.'+name)
   s[name]=el.checked=stored===null?(name!=='grain'):stored==='1'
   el.oninput=()=>{
     s[name]=el.checked;save('nerea.'+name,+el.checked)
     $('lens').hidden=!s.cinematic;draw()
   }
 }
 $('lens').hidden=!s.cinematic
 const smooth=$('smooth')
 smooth.value=read('nerea.smoothing')??(reduced?0:60)
 for(const name of ['smooth','profile','deadzone','sensitivity','invert']){
   const el=$(name)
   if(name==='invert')el.checked=cfg.invert
   else if(name!=='smooth')el.value=cfg[name]
   const label=()=>{if(el.type==='range')el.previousElementSibling.querySelector('output').value=name==='sensitivity'?(el.value/10).toFixed(1)+'×':el.value+'%'}
   label()
   el.oninput=()=>{
     label()
     if(name==='smooth')save('nerea.smoothing',el.value)
     else{
       cfg[name]=name==='invert'?el.checked:name==='profile'?el.value:+el.value
       save('nerea-controller',JSON.stringify(cfg))
     }
   }
 }
 let prev=[],active
 const idle={side:0,forward:0,turn:0,tilt:0,lt:0,rt:0,run:false}
 function poll(action){
   let pad,blocked=false
   try{pad=Array.from(navigator.getGamepads?.()??[]).find(p=>p&&p.connected!==false)}catch{blocked=true}
   const status=pad?.id||(blocked?'Controller blocked. Open Studio in a separate tab.':'Connect a controller and press a button.')
   if($('padState').textContent!==status)$('padState').textContent=status
   if(!pad||document.hidden||!document.hasFocus()){
     if(active)camera.reset()
     active=false;prev=[];return idle
   }
   active=true
   const edge=i=>pad.buttons[i]?.pressed&&!prev[i]
   if(edge(9))action()
   if(edge(8))$('cinematic').click()
   if(edge(cfg.profile==='switch'?2:3))$('night').click()
   prev=pad.buttons.map(b=>b.pressed)
   return axes(pad,cfg)
 }
 return {poll,camera,reduced,get amount(){return smooth.valueAsNumber/100}}
}
