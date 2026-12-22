import {performance as acting} from './conversation.mjs?v=248'
// AetherHuman.1 uses metres, Y up, +Z forward. All bind axes are parallel.
export const add=(a,b)=>a.map((x,i)=>x+b[i]), sub=(a,b)=>a.map((x,i)=>x-b[i])
export const mul=(a,s)=>a.map(v=>v*s),unit=a=>mul(a,1/(Math.hypot(...a)||1))
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
export const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
const {sin,cos,PI,max,min,sqrt}=Math
const ident=[0,0,0,1], conjugate=([x,y,z,w])=>[-x,-y,-z,w]
export function times([x,y,z,w],[a,b,c,d]){
 return [w*a+x*d+y*c-z*b,w*b+y*d+z*a-x*c,w*c+z*d+x*b-y*a,w*d-x*a-y*b-z*c]
}
export function rotate(q,v){return times(times(q,[...v,0]),conjugate(q)).slice(0,3)}
export function aim(a,b){
 a=unit(a);b=unit(b)
 const w=1+dot(a,b)
 if(w<1e-12)return [...unit(cross(a,Math.abs(a[0])<.8?[1,0,0]:[0,1,0])),0]
 return unit([...cross(a,b),w])
}
export const turn=(x=0,y=0,z=0)=>times(times([0,sin(y/2),0,cos(y/2)],[sin(x/2),0,0,cos(x/2)]),[0,0,sin(z/2),cos(z/2)])
export function rig(g){
 const joints=g.skins[0].joints, names=joints.map(i=>g.nodes[i].name),parents=names.map(()=>-1)
 const rest={},at={}
 for(const i of joints){
   const n=g.nodes[i]
   for(const c of n.children||[])parents[c]=i
   rest[n.name]=n.translation
   at[n.name]=add(n.translation,at[names[parents[i]]]||[0,0,0])
 }
 return {names,parents,rest,at}
}
export const spin=(axis,r)=>[...mul(unit(axis),sin(r/2)),cos(r/2)]
export const orth=(v,d)=>unit(sub(v,mul(d,dot(v,d))))
// One stride, periodic Hermite samples. Columns are ankle travel, clearance,
// shoe pitch, opposing shoulder swing, elbow flexion. Heel strike at phase 0.
const stride=[
 [.29,.009,-.10,-.58,1.36],[.125,0,0,-.55,1.31],
 [-.04,0,0,-.39,1.22],[-.205,.008,.05,-.13,1.19],
 [-.37,.054,.33,.13,1.23],[-.515,.121,.68,.39,1.33],
 [-.626,.217,1.00,.60,1.45],[-.66,.319,1.21,.69,1.52],
 [-.58,.413,1.35,.65,1.56],[-.43,.451,1.34,.53,1.55],
 [-.237,.416,1.13,.37,1.48],[-.042,.337,.86,.16,1.43],
 [.153,.25,.56,-.08,1.4],[.318,.17,.27,-.28,1.38],
 [.424,.103,.015,-.44,1.39],[.422,.05,-.12,-.55,1.39]]
function gait(theta){
 const f=(theta/(2*PI)%1+1)%1*stride.length,j=Math.floor(f),x=f-j
 return stride[j%16].map((b,k)=>{
   const a=stride[(j+15)%16][k],c=stride[(j+1)%16][k],d=stride[(j+2)%16][k]
   return b+.5*x*(c-a+x*(2*a-5*b+4*c-d+x*(3*(b-c)+d-a)))
 })
}
// Orient the palm from the actual metacarpals. Solve thumb side separately
// from direction so raising the arm never reverses the finger curl axis.
export function handPose(q,axis,side,sign,B,lower,grip,gesture,point,wave,beat){
 const d=unit(axis('wrist','finger3-1'))
 const radial=orth(axis('finger5-1','finger2-1'),d)
 const inward=mul(cross(d,radial),sign)
 const dir=unit(lower)
 const R=orth([0,dir[2],-dir[1]],dir)
 const A=aim(d,dir),thumb=rotate(A,radial)
 const angle=Math.atan2(dot(dir,cross(thumb,R)),dot(thumb,R))
 const hand=times(spin(dir,angle+sign*(.095+gesture*.64+wave*1.45+.06*beat)),A)
 const raw=times(conjugate(B),times(hand,spin(radial,-sign*(.045+gesture*.085))))
 // Pass pronation down the forearm instead of collapsing the wrist.
 const axisArm=unit(axis('lowerarm01','wrist'))
 const twist=2*Math.atan2(dot(axisArm,raw),raw[3])
 const roll=Math.atan2(sin(twist),cos(twist))
 q[side('lowerarm01')]=times(q[side('lowerarm01')],spin(axisArm,.37*roll))
 q[side('lowerarm02')]=spin(axisArm,.46*roll)
 q[side('wrist')]=times(spin(axisArm,-.83*roll),raw)
 for(let f=2;f<=5;f++){
   const k='finger'+f+'-',straight=unit(axis(k+'1',k+'2'))
   const spread=(3.25-f)*(.043+.047*wave+.026*gesture)
   const pad=unit(add(d,mul(radial,spread)))
   const tight=grip*(.87+.09*(f-2))
   const amount=max(0,tight+(f===2?-tight:1.04-tight)*point)
   const curl=a=>spin(radial,-sign*a)
   const m=aim(straight,pad)
   q[side(k+'1')]=times(curl(.055+amount*.87),m)
   const segment=rotate(m,unit(axis(k+'2',k+'3')))
   const adjust=times(conjugate(m),times(curl(.06+amount*1.12),times(aim(segment,pad),m)))
   q[side(k+'2')]=adjust
   q[side(k+'3')]=curl(.04+amount*.60)
 }
 const thumbAim=unit(add(mul(d,.54),add(mul(inward,.68),mul(radial,.34-grip*.52))))
 q[side('finger1-1')]=aim(axis('finger1-1','finger1-2'),thumbAim)
 q[side('finger1-2')]=spin(inward,sign*(.15+.45*grip))
 q[side('finger1-3')]=spin(inward,sign*(.16+.30*grip))
}
export const clips={'Idle':5,'Walk':1.12,'Run':.72,'Talk':4,'Listen':4,'Explain':5,'Greet':3,'Nod':2,'Disagree':2,'Look around':6,'Point':3,'Crouch':3,'Breathe':5,'Bind pose':1}
export function pose(r,clip,time,g=9.81,options={}){
 const relief=1-Math.min(1,g/9.81)
 const t=time/clips[clip]*2*PI,u=sin(t),v=cos(t),wave=(1-v)/2
 const run=clip==='Run',walk=clip==='Walk',travel=run||walk,talk=clip==='Talk'||clip==='Explain'
 const dialogue=talk||clip==='Listen'||clip==='Idle'
 const act=dialogue?acting(clip,time,options):null
 const {at,names,rest}=r
 const q=Object.fromEntries(names.map(n=>[n,ident])),root=rest.root.slice()
 if(clip==='Bind pose')return {q,root}
 const crouch=clip==='Crouch'?wave:0
 const breath=travel?0:u*(clip==='Breathe'?.04:.012)
 q.spine04=turn((run?.215:walk?.046:.02)+crouch*(.41-.095*relief),run?-.115*cos(t-.26):walk?-.084*v:sin(t)*.036,travel?u*.031:sin(t)*.012)
 q.spine02=turn(-breath-.025,travel?-.044*v:0)
 q.neck02=turn(run?-.16+.021*sin(2*t):-crouch*.24+breath*.4)
 const headX=clip==='Nod'?wave*sin(t*2)*.24:clip==='Listen'?wave*(.1+.08*sin(2*t)):talk?.04*sin(3*t):.019*v
 q.head=turn(headX,clip==='Look around'?.82*u:clip==='Disagree'?wave*sin(t*2)*.55:travel?.135*cos(t-.15):.055*sin(2*t),clip==='Listen'?wave*.12:talk?u*.05:0)
 if(act){
   // Compensate shoulder motion through the neck. No cyclic head rotation.
   const breathing=.006*sin(1.38*time)+.002*sin(1.91*time)
   q.spine04=turn(.02+act.pitch*.4,act.yaw*.4,act.roll*.4)
   q.spine02=turn(-.025-breathing+act.pitch*.6,act.yaw*.6,act.roll*.6)
   q.neck02=conjugate(times(q.spine04,q.spine02))
   q.head=turn(act.nod,0,act.tilt)
 }
 const drop=(run?.065+.041*sin(2*t):walk?.044+.022*cos(2*t):.012-.007*relief)+.32*crouch
 root[1]-=drop
 root[0]+=act?0:travel?(run?.014:.029)*sin(t):(.015-.006*relief)*u
 root[2]-=crouch*.14
 for(const sign of [-1,1]){
   const suffix=sign>0?'.L':'.R'
   const side=name=>name+suffix,axis=(a,b)=>sub(at[side(b)],at[side(a)])
   const phase=t+(sign<0?PI:0),s=sin(phase),c=cos(phase)
   // Resolve knee bend from each base's segment lengths and ankle path.
   const thigh=axis('upperleg01','lowerleg01'),shin=axis('lowerleg01','foot')
   const a=Math.hypot(...thigh),b=Math.hypot(...shin),leg=a+b
   const step=run?gait(phase):null
   const forward=run?step[0]*leg:walk?c*.32*leg:.01
   const lift=run?max(0,step[1])*leg:walk?max(0,-s)**2*.115:0
   const dest=[sign*.015-root[0],thigh[1]+shin[1]+drop+lift,forward-root[2]+thigh[2]+shin[2]]
   // Soft IK keeps the knee from snapping straight as the foot reaches for contact.
   const reach=Math.hypot(...dest),soft=leg*.05
   const d=run&&reach>leg-soft?leg-soft+soft*.64*(1-Math.exp((leg-soft-reach)/(soft*.64))):min(leg-.0001,reach)
   const axisY=unit(dest)
   const z=unit(sub([0,0,1],mul(axisY,axisY[2])))
   const h=(a*a-b*b+d*d)/(2*d),knee=add(mul(axisY,h),mul(z,sqrt(max(0,a*a-h*h))))
   const Q=aim(thigh,knee),K=aim(shin,sub(mul(axisY,d),knee))
   q[side('upperleg01')]=Q
   q[side('lowerleg01')]=times(conjugate(Q),K)
   q[side('foot')]=times(conjugate(K),turn(run?step[2]:walk?max(0,-s)*(.34-.33*c)-max(0,c)**6*.11:0))
   // Arm directions are solved in the shoulder frame, preserving forearm twist.
   const primary=sign<0
   let flex=run?step[3]-.24:walk?-c*.45:.018*s+crouch*(.58-.14*relief),spread=run?.18:.188+(travel?0:.044*relief)
   let bend=run?step[4]:walk?.32-.16*c:.19+.024*v+.065*relief
   let open=0,out=run?-.13-.245*sin(flex):.02
   if(act){flex=.04;spread=.18;bend=.22;open=act.arms}
   if(clip==='Greet'&&primary){spread+=.66*wave;flex+=.95*wave;bend+=1.43*wave;out=.33*wave*sin(3*t);open=wave}
   if(clip==='Point'&&primary){flex+=1.21*wave;bend-=.055*wave;open=wave}
   const upper=[sign*sin(spread),-cos(flex)*cos(spread),sin(flex)*cos(spread)]
   const lower=[sign*out,-cos(flex+bend),sin(flex+bend)]
   if(clip==='Greet'&&primary)lower[1]+=.55*wave
   if(act&&open){
     const idx=sign>0?3:6
     const blend=(v,i)=>unit(v.map((x,k)=>x+(act.mix[i+k]-x)*open))
     const a=blend(upper,idx),b=blend(lower,idx+6)
     // Keep elbow outside the ribcage and the hand in front of the torso.
     a[0]=sign*max(.17,sign*a[0]);a[2]=max(-.12,a[2])
     // Redirect wide mocap sweeps towards the listener instead of a lateral reach.
     const wide=max(0,sign*a[0]-.45)
     a[0]-=sign*wide*.79;a[1]-=wide*.85;a[2]+=wide*.35
     b[0]-=sign*(max(0,sign*b[0]-.22)*.86+wide*.75)
     b[2]=max(.13,b[2]);b[0]=sign*max(-.59,sign*b[0])
     upper.splice(0,3,...unit(a));lower.splice(0,3,...unit(b))
   }
   const A=aim(axis('upperarm01','lowerarm01'),upper),B=aim(axis('lowerarm01','wrist'),lower)
   q[side('upperarm01')]=A
   q[side('lowerarm01')]=times(conjugate(A),B)
   const grip=run?.91+.04*sin(phase-.4):walk?.46+.05*c:act?.32-.22*open:.32-.22*open+.035*sin(2*t+.45*sign)
   handPose(q,axis,side,sign,B,lower,grip,talk?open:0,clip==='Point'&&primary?wave:0,clip==='Greet'&&primary?wave:0,act?0:s)
 }
 if(travel&&r.sole?.length){
   // Correct the pelvis against the actual boot geometry, preserving swing and flight.
   const m=palette(r,{q,root},{jaw:0,tongue:0},0)
   let bottom=Infinity
   for(const [x,y,z,j] of r.sole)bottom=min(bottom,x*m[j+1]+y*m[j+5]+z*m[j+9]+m[j+13])
   const cycle=(t/PI%1+1)%1
   root[1]-=bottom
   if(run){
     // Blend from the stance solution to a continuous airborne pelvis arc.
     const flight=rest.root[1]-.026-.064*(1-cos((cycle-.737)*2*PI))
     const gap=flight-root[1],width=.025
     root[1]+=gap>=width?gap:gap<=-width?0:(gap+width)**2/(4*width)
   }
 }
 // A delayed swing and lift follow the stride and head turn. The same
 // weights drive dense locks and the underlying tail in all playback paths.
 const sway=run?.68*sin(t-.76):walk?.37*sin(t-.59):clip==='Look around'?-.59*cos(t):clip==='Disagree'?-.48*wave*sin(t*2-.82):.105*sin(t-.48)
 const lift=run?.56+.35*sin(t*2-1.17):walk?.16+.105*sin(t*2-.84):clip==='Nod'?.3*wave*(1+sin(t*2-.5)):.038+.027*cos(2*t)
 return act?{q,root,sway:-act.tilt*2,lift:Math.abs(act.nod)}:{q,root,sway,lift}
}
export function motionWeights(f,p){
 return {get:n=>n==='tail-sway'?(p.sway||0):n==='tail-lift'?(p.lift||0):f.get(n)}
}
export {face,expressions} from './emotions.mjs?v=247'
// Shortest arc, with an optional angular travel budget in radians.
export function interpolateRotation(a,b,t,limit=Infinity){
 const d=dot(a,b),sign=d<0?-1:1
 const theta=Math.acos(Math.min(1,Math.abs(d)))
 if(!theta||t<=0)return a
 const angle=Math.min(theta*t,limit*.5)
 if(angle>=theta)return b
 const denom=sin(theta),u=sin(theta-angle)/denom,v=sign*sin(angle)/denom
 return [a[0]*u+b[0]*v,a[1]*u+b[1]*v,a[2]*u+b[2]*v,a[3]*u+b[3]*v]
}

// Keep the world transforms in double precision until GPU output. Only
// scratch space is shared. Callers may retain the returned palette.
const workspaces=new WeakMap()
export function palette(r,p,f,t){
 const {at,names,parents,rest}=r
 const matrix=new Float32Array(names.length*16)
 let world=workspaces.get(r)
 if(!world){world=new Float64Array(names.length*12);workspaces.set(r,world)}
 for(let i=0;i<names.length;i++){
   const n=names[i],j=i*12,k=parents[i]*12,m=i*16
   let q=jointRotation(n,p,f,t)
   const angles=p.offsets?.[n]
   if(angles)q=times(q,turn(...angles.map(a=>a*Math.PI/180)))
   const [x,y,z,w]=q
   const a=1-2*(y*y+z*z),b=2*(x*y-w*z),c=2*(x*z+w*y)
   const d=2*(x*y+w*z),e=1-2*(x*x+z*z),g=2*(y*z-w*x)
   const h=2*(x*z-w*y),l=2*(y*z+w*x),o=1-2*(x*x+y*y)
   const glide=n==="jaw"&&f.correctives!==false?Math.min(1,f.jaw||0)**2:0
   const local=glide?add(rest[n],[0,-.002*glide,.005*glide]):rest[n],origin=at[n]
   for(let axis=0;axis<3;axis++){
     const row=k+axis*4,dst=j+axis*4
     const A=i?world[row]:+(axis===0),B=i?world[row+1]:+(axis===1),C=i?world[row+2]:+(axis===2)
     const pos=i?world[row+3]+A*local[0]+B*local[1]+C*local[2]:p.root[axis]
     const X=A*a+B*d+C*h,Y=A*b+B*e+C*l,Z=A*c+B*g+C*o
     world[dst]=X;world[dst+1]=Y;world[dst+2]=Z;world[dst+3]=pos
     matrix[m+axis]=X;matrix[m+4+axis]=Y;matrix[m+8+axis]=Z
     matrix[m+12+axis]=pos-X*origin[0]-Y*origin[1]-Z*origin[2]
   }
   matrix[m+15]=1
 }
 return matrix
}

export function jointRotation(n,p,f,t){
   let q=p.q[n]
   if(n==='jaw')q=turn(.30*f.jaw)
   if(n==='tongue02')q=turn(-f.tongue)
   if(n==='eye.L'||n==='eye.R'){
     const fix=Math.tanh(12*sin(t*1.91+.14*sin(3.43*t)))
     const glance=Math.tanh(10*sin(t*.79-.19))
     const converge=n==='eye.L'?-.022:.022
     q=f.still?turn(0,converge):turn(.013*cos(t*1.67)+.009*glance,.016*fix+.032*glance+converge)
   }
   return q
}
