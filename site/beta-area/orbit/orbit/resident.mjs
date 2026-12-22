import {handContacts} from '../humans/hand-contact.mjs'
import {pose,turn,unit,dot,aim,times,rotate,sub,orth} from '../humans/rig.mjs'
import {chain,joint,inv} from '../humans/limb-ik.mjs'
const {sin,cos,hypot,atan2,PI}=Math
const mix=(a,b,t)=>a+(b-a)*t
const clamp=x=>Math.min(1,Math.max(0,x))
const smooth=x=>clamp(x)**2*(3-2*clamp(x))
const wrap=x=>atan2(sin(x),cos(x))
const blend=(a,b,t)=>unit(a.map((x,i)=>mix(x,b[i]*(dot(a,b)<0?-1:1),t)))
// Seat surface, hip offset along the local forward axis and standing clearance.
const fit={
 Orbit:[.39,.115,.61],Crescent:[.48,-.02,.58],Reading:[.493,.03,.62],
 Daybed:[.36,.1,.52],Bench:[.484,.025,.5],Ottoman:[.45,0,.51],Stool:[.738,0,.46]
}
const names={Orbit:'Lounge chair',Crescent:'Crescent sofa',Reading:'Reading chair',Daybed:'Daybed',Bench:'Window bench',Stool:'Bar stool',Ottoman:'Ottoman',Lamp:'Reading lamp',Sconce:'Wall sconce',Chandelier:'Pendant',TableLamp:'Bar lamp',Uplight:'Uplight',Spot:'Cabinet light'}
export function configure(room,targets){
 const fixtures=[0,9,10,11,13,14,15,16,17,18,19,20,21,22,23,24,25]
 for(const t of targets){
   const {kind,pos:[x,y,z],forward:[u,,v]}=t
   t.label=names[kind]
   if(!fit[kind]){
     const distance=i=>hypot(room.lights[i*16]-x,room.lights[i*16+1]-y,room.lights[i*16+2]-z)
     t.light=fixtures.sort((a,b)=>distance(a)-distance(b))[0]
     fixtures.shift()
     t.level=1
     continue
   }
   const [height,offset,reach]=fit[kind]
   let yaw=atan2(u,v)
   if(kind==='Stool')yaw=0
   if(kind==='Ottoman')yaw=z>0?0:PI
   if(kind==='Reading')yaw=-1.95
   t.places=(kind==='Crescent'?[-.82,0,.82]:[0]).map(side=>{
     const angle=yaw-side*.19
     const X=x+offset*u+side*v-.19*side**2,Z=z+offset*v-side*u
     return {kind,x:X,z:Z,height,yaw:angle,reach,standX:X+reach*sin(angle),standZ:Z+reach*cos(angle)}
   })
 }
 return targets
}
export function resident(api){
 api.navigation()
 const body=new Float32Array(api.memory.buffer,api.joints(),6)
 const state={x:0,z:-3.15,yaw:0,time:0,distance:0,walk:0,phase:'idle',progress:0,recline:0,body}
 const a=state
 let route=[],seat,queued,elapsed=0,speed=0,standing=false,bar=false,swivel=0
 const enter=phase=>{a.phase=phase;elapsed=0}
 function request(s,faceBar=false){
   if(s===seat&&a.phase==='seated'&&s.kind==='Stool'){bar=faceBar;return true}
   if(['seated','lying','reclining','sitting','rising'].includes(a.phase)){
     queued=s===seat?null:[s,faceBar]
     if(a.phase!=='rising')enter('rising')
     return true
   }
   const n=api.route(a.x,a.z,s.standX,s.standZ)
   if(!n)return false
   const data=new Float32Array(api.memory.buffer,api.waypoints(),2*n)
   route=Array.from({length:n},(_,i)=>[data[i*2],data[2*i+1]])
   seat=s;bar=faceBar;enter('walking');return true
 }
 function stand(){
   queued=null
   if(['seated','sitting','reclining','lying'].includes(a.phase))enter('rising')
   else if(a.phase!=='rising'){route=[];enter('idle')}
 }
 function update(dt,mx,mz){
   a.time+=dt;elapsed+=dt
   let dx=mx,dz=mz,dist=hypot(mx,mz),auto=false
   if(dist&&a.phase!=='idle'&&a.phase!=='rising')stand()
   if(a.phase==='walking'){
     auto=true
     while(route.length){
       dx=route[0][0]-a.x;dz=route[0][1]-a.z;dist=hypot(dx,dz)
       if(dist>.00001)break
       route.shift()
     }
     if(!route.length){enter('turning');dist=0}
   }
   let moved=0
   if(dist>0&&['idle','walking'].includes(a.phase)){
     const angle=atan2(dx,dz),error=wrap(angle-a.yaw)
     a.yaw+=Math.sign(error)*Math.min(Math.abs(error),dt*5.7)
     const goal=(auto&&route.length===1?Math.min(1.38,Math.sqrt(4*dist)):1.38)*clamp(1.45-Math.abs(error))
     speed=mix(speed,goal,1-Math.exp(-9*dt))
     const stride=Math.min(speed*dt,dist)
     const x=a.x+dx*stride/dist,z=a.z+dz*stride/dist
     if(api.freeSpot(x,z)){moved=stride;a.x=x;a.z=z}
     else if(!auto){
       if(api.freeSpot(x,a.z)){moved=Math.abs(x-a.x);a.x=x}
       if(api.freeSpot(a.x,z)){moved+=Math.abs(z-a.z);a.z=z}
     }else if(!request(seat,bar))stand()
   }else speed=0
   a.walk=mix(a.walk,clamp(moved/(dt||1)/1.02),1-Math.exp(-15*dt))
   a.distance+=moved
   if(a.phase==='turning'){
     const angle=wrap(seat.yaw-a.yaw)
     a.yaw+=Math.sign(angle)*Math.min(Math.abs(angle),4*dt)
     if(Math.abs(angle)<.015&&elapsed>.24){a.yaw=seat.yaw;enter('sitting')}
   }
   const bed=seat?.kind==='Daybed'
   const swivelGoal=bar&&a.phase==='seated'?1:0
   if(seat?.kind==='Stool'&&(swivel>0||swivelGoal)){
     swivel=clamp(swivel+(swivelGoal?dt:-dt)/1.35)
     a.yaw=seat.yaw+PI*smooth(swivel)*(seat.x< -3.4?-1:1)
   }
   if(a.phase==='rising'&&swivel>0){
     // Return knees to the open aisle before standing.
   }else if(a.phase==='reclining'||(a.phase==='rising'&&a.recline>0)){
     a.recline=clamp(a.recline+(a.phase==='rising'?-dt:dt)/1.55)
     if(a.recline===1)enter('lying')
   }else if(a.phase==='sitting'||a.phase==='rising'){
     a.progress=clamp(a.progress+(a.phase==='rising'?-dt/.98:dt/1.15))
     if(a.progress===1)enter(bed?'reclining':'seated')
     if(!a.progress){enter('idle');if(queued){const next=queued;queued=null;request(...next)}}
   }
   a.sit=smooth(a.progress);a.seat=seat
   if(a.sit||a.phase==='rising'){
     a.x=mix(seat.standX,seat.x,a.sit);a.z=mix(seat.standZ,seat.z,a.sit)
     if(seat.kind==='Stool'){
       a.x+=.10*sin(seat.rotation??0)*smooth(swivel)
       a.z+=.10*cos(seat.rotation??0)*smooth(swivel)
     }
     if(bed){
       const t=smooth(a.recline||0)
       const r=seat.rotation??0
       a.x+=(-.035*cos(r)+.105*sin(r))*t;a.z+=(.035*sin(r)+.105*cos(r))*t
       a.yaw=seat.yaw+wrap(PI/2+r-seat.yaw)*t
     }
   }
   const height=seat?.height??0
   const hip=mix(.974,height+.096,a.sit)
   const lean=.035+.42*sin(a.progress*PI)-a.sit*.115
   api.solve(dt,hip+.023,lean,a.sit>.96?height+.091:0,!standing)
   standing=true
   return moved>0||a.walk>.004||swivel!==swivelGoal||!['idle','seated','lying'].includes(a.phase)||elapsed<.75
 }
 return {state,request,update,stand,get facingBar(){return bar}}
}

// Align the palm's long axis with the thigh and the thumb toward the midline.
// Solve in the parent frame after the elbow and forearm twist have been posed.
function restPalm(r,p,side,direction){
 const name=n=>n+(side>0?'.L':'.R')
 const wrist=name('wrist')
 const long=sub(r.at[name('finger3-1')],r.at[wrist])
 const radial=sub(r.at[name('finger2-1')],r.at[name('finger5-1')])
 const d=unit(direction),q=aim(long,d)
 const roll=aim(orth(rotate(q,radial),d),orth([-side,0,0],d))
 const parent=times(joint(r,p,wrist)[1],inv(p.q[wrist]))
 p.q[wrist]=times(inv(parent),times(roll,q))
}
export function animate(r,a){
 const {walk,distance,body,sit,seat}=a
 const p=pose(r,'Idle',a.time*.63),stride=pose(r,'Walk',distance/1.32*1.12)
 for(const n of r.names)p.q[n]=blend(p.q[n],stride.q[n],walk)
 const rest=(1-walk)*(1-sit),tuck=a.recline||0
 const breath=sin(a.time*(tuck?1.12:1.43)+.12*sin(a.time*.61))
 const sway=.013*sin(a.time*.83)+.005*sin(a.time*1.38)
 p.root=[stride.root[0]*walk+rest*sway,mix(body[0],stride.root[1],walk),0]
 p.q.spine02=times(p.q.spine02,turn(.012*breath*(1-walk),0,-sway*rest))
 p.q.head=times(p.q.head,turn(.008*breath,.034*(1-tuck)*sin(a.time*.87),0))
 if(rest>.001){
   for(const side of [-1,1]){
     const old={...p.q}
     chain(r,p,side,false,[side*.19,.093,.083],[side*.04,0,1])
     for(const n of r.names)if(p.q[n]!==old[n])p.q[n]=blend(old[n],p.q[n],rest)
   }
 }
 if(sit>0||a.phase==='rising'){
   const t=a.recline||0,back=smooth((t-.1)/.9)
   p.q.root=turn(-1.435*back)
   p.q.spine04=turn(mix(body[1],.035,back)+.009*breath,.012*sin(.71*a.time)*(1-back))
   p.q.neck02=turn(mix(body[2],.24,back))
   for(const side of [-1,1]){
     const high=seat.kind==='Stool'
     const foot=[side*.159,r.at['foot.L'][1]+(high?.22*sit:0),.075+(high?.24:seat.reach-.065)*sit]
     const lift=smooth(t*1.65+side*.08*t*(1-t))
     foot[1]=mix(foot[1],.444,lift)+.18*sin(PI*t)
     foot[2]=mix(foot[2],.85,smooth(t))
     const old={...p.q}
     chain(r,p,side,false,foot,[side*.07,0,1])
     const ankle='foot'+(side>0?'.L':'.R')
     p.q[ankle]=times(p.q[ankle],turn(-.16*back))
     const handY=mix(.134+(high?-.07:0),.20,back)+.18*sin(PI*t)
     chain(r,p,side,true,[side*(.165+.13*sin(PI*t)),p.root[1]+handY,mix(.30,.045,back)],[side*.54,-1,-.38],.15)
     restPalm(r,p,side,[-side*.1,high?-.45:-.085,1])
     const weight=smooth(a.progress*3)
     for(const n of r.names)if(p.q[n]!==old[n])p.q[n]=blend(old[n],p.q[n],weight)
   }
 }
 // Give the arm swing a continuous clearance envelope before contact IK.
 for(const side of [-1,1]){
   const upper='upperarm01'+(side>0?'.L':'.R')
   p.q[upper]=times(turn(0,0,side*(.055+.10*walk)*(1-smooth(a.progress||0))),p.q[upper])
 }
 handContacts(r,p)
 p.root[0]+=a.x;p.root[2]+=a.z;p.q.root=times(turn(0,a.yaw),p.q.root)
 return {p}
}
