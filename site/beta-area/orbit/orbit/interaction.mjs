export function interaction(structure,avatar,pose,select,invalidate,clearance){
 const hint=document.querySelector('#hint'),action=document.querySelector('#action')
 const label=action.querySelector('span'),button=action.querySelector('button')
 const swivel=document.createElement('button')
 action.append(swivel)
 swivel.onclick=()=>sit(a.seat,!avatar.facingBar)
 const a=avatar.state
 let timer,current,focus=true,az=0,tilt=.32,radius=2.6,turnTo=null,prior='',cursor
 let transition=null
 const hide=()=>{cursor=null;clearTimeout(timer);timer=null;hint.hidden=true;current=null}
 const later=()=>{clearTimeout(timer);timer=setTimeout(hide,current?.target.kind==='Spot'?550:210)}
 hint.onpointerenter=()=>{clearTimeout(timer);timer=null}
 hint.onpointerleave=later
 function follow(){
   if(!focus)transition={from:pose.slice(),t:0}
   focus=true;select.value='follow';az=pose[3];tilt=.32;invalidate()
 }
 function sit(place,bar=false){
   hide()
   if(!avatar.request(place,bar)){label.textContent='Path blocked';action.hidden=false;button.hidden=true;prior='blocked';return}
   if(!focus)follow()
   invalidate()
 }
 button.onclick=()=>{avatar.stand();hide();invalidate()}
 function change(t,level){
   structure.light(t,level);invalidate()
   for(const b of hint.querySelectorAll('button'))b.classList.toggle('active',+b.value===level)
 }
 function direct(hit,x,y){
   if(!hit)return
   const {target:t,place}=hit
   if(t.climate)return ['Room lights',()=>openClimate(x,y)]
   if(t.bot){
     const cmd=t.bot.mode==='Docked'?'Clean':t.bot.mode==='Paused'?'Resume':'Pause'
     return [cmd,()=>{t.bot.command(cmd);invalidate()}]
   }
   if(place){
     const here=a.seat===place&&['seated','lying'].includes(a.phase)
     return here?['Stand up',()=>button.click()]:[place.kind==='Daybed'?'Lie down':'Sit down',()=>sit(place)]
   }
   if(t.light!=null)return [t.level?'Switch off':'Switch on',()=>change(t,t.level?0:1)]
   if(t.display)return [structure.playing?'Stop TV':'Watch TV',()=>document.getElementById(structure.playing?'close':'watch').click()]
 }
 function contextActions(x,y){
   const hit=pick(x,y),buttons=[]
   const add=(label,run,on=false)=>buttons.push({label,run,on})
   const t=hit?.target,place=hit?.place
   if(place?.kind==='Stool'){
     add('Face bar',()=>sit(place,true));add('Face room',()=>sit(place))
   }
   if(t?.light!=null)for(const [name,value] of [['Off',0],['Dim',.32],['On',1]])add(name,()=>change(t,value),t.level===value)
   if(t?.bot&&t.bot.mode!=='Docked')add('Dock',()=>{t.bot.command('Dock');invalidate()})
   if(a.phase!=='idle')add(['walking','turning'].includes(a.phase)?'Cancel walk':'Stand up',()=>button.click())
   return {item:t?.item,buttons}
 }
 function show(hit,x,y){
   const cmd=direct(hit,x,y)
   if(!cmd){if(!hint.hidden&&!timer)later();return}
   clearTimeout(timer);timer=null
   if(current?.target===hit.target&&current.place===hit.place&&hint.lastChild?.textContent===cmd[0])return
   current=hit
   const title=document.createElement('b'),b=document.createElement('button')
   title.textContent=hit.target.label
   b.textContent=cmd[0];b.onclick=()=>{hide();cmd[1]()}
   hint.replaceChildren(title,b)
   hint.hidden=false
   hint.style.left=x+'px';hint.style.top=y+'px'
 }
 function pick(x,y){return structure.pick(pose,(2*x-innerWidth)/innerHeight,1-2*y/innerHeight)}
 function openClimate(x,y){
   hide();cursor=null
   Object.assign(structure.climate,{open:true,x,y})
 }
 function hover(e){
   if(structure.climate.open)return
   cursor=[e.clientX,e.clientY]
   if(hover.wait)return
   hover.wait=true
   requestAnimationFrame(()=>{
     hover.wait=false
     if(cursor)show(pick(...cursor),...cursor)
   })
 }
 function camera(dt,dx,dy){
   if(!focus)return
   if(dx||dy){turnTo=null;az+=dx*.004}
   const h=1.04-.23*a.sit
   // Clamp the orbit angle itself so reversing the drag responds immediately.
   tilt=Math.min(1.05,Math.max(Math.asin((.25-h)/radius),tilt+dy*.004))
   if(turnTo!==null){
     const err=Math.atan2(Math.sin(turnTo-az),Math.cos(turnTo-az))
     az+=Math.sign(err)*Math.min(1.45*dt,Math.abs(err)*(1-Math.exp(-3.2*dt)))
     if(Math.abs(err)<.003)turnTo=null
   }
   const {sin,cos}=Math
   const d=radius*cos(tilt)
   const y=Math.min(3.14,h+radius*sin(tilt))
   const eye=[a.x-d*sin(az),y,a.z-d*cos(az)]
   pose.set([...eye,az,Math.atan2(h-y,d),.58])
   if(transition){
     const t=transition.t=Math.min(1,transition.t+dt/1.35)
     const k=t*t*t*(10+t*(-15+6*t))
     for(let i=0;i<6;i++)pose[i]=transition.from[i]*(1-k)+pose[i]*k
     // Keep the moving camera above the coffee table and chair backs.
     pose[1]+=.55*Math.sin(Math.PI*t)
     if(t===1)transition=null
   }
   const safe=clearance.constrain([a.x,h,a.z],Array.from(pose.subarray(0,3)),dt,false,true)
   if(!transition){
     // When there is no space behind Rowan, look over his head instead of
     // collapsing the lens into his torso. Leave movement yaw unchanged.
     const reach=Math.hypot(safe[0]-a.x,safe[2]-a.z)
     const low=Math.max(0,Math.min(1,(.32-tilt)/.32))
     const limit=1.75-.8*low*low*(3-2*low)
     const t=Math.max(0,Math.min(1,(limit-reach)/(limit-.53)))
     const lift=t*t*(3-2*t)
     safe[1]+=lift*(2.88-safe[1])
     pose[4]=Math.atan2(h-safe[1],reach+.92*lift)
   }
   pose.set(safe)
 }
 return {
   contextActions,follow,hover,hide,later,camera,currentItem:()=>current?.target.item,
   get following(){return focus},
   free(){focus=false;transition=turnTo=null;hide()},
   zoom(delta){if(focus){radius=Math.min(4,Math.max(1.4,radius+delta*.002));invalidate()}},
   click(e){
     const x=e.clientX,y=e.clientY
     const cmd=direct(pick(x,y),x,y)
     hide();cmd?.[1]()
   },
   update(dt,forward,right){
     const x=focus?Math.sin(az)*forward+Math.cos(az)*right:0
     const z=focus?Math.cos(az)*forward-Math.sin(az)*right:0
     const active=avatar.update(dt,x,z)
     swivel.hidden=a.phase!=='seated'||a.seat?.kind!=='Stool'
     swivel.textContent=avatar.facingBar?'Face room':'Face bar'
     if(prior!==a.phase){
       prior=a.phase
       action.hidden=prior==='idle'
       label.textContent=({walking:'Walking to seat',turning:'Turning',sitting:'Sitting down',seated:'Seated',reclining:'Lying down',lying:'Resting',rising:'Standing up'})[prior]||''
       button.textContent=['walking','turning'].includes(prior)?'Cancel':'Stand up'
       button.hidden=prior==='rising'
       if(prior==='turning'&&focus){
         const yaw=a.seat.yaw
         const options=[yaw+2.25,yaw-2.25]
         const clearance=q=>Math.min(5.8-Math.abs(a.x-2.25*Math.sin(q)),4.8-Math.abs(a.z-2.25*Math.cos(q)))
         turnTo=a.seat.kind==="Daybed"?0:options.sort((a,b)=>clearance(b)-clearance(a))[0]
       }
     }
     if(active||turnTo!==null){cursor=null;hide()}
     return active||turnTo!==null||transition!==null
   }
 }
}
