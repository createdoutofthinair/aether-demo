import {joint,inv,chain} from './limb-ik.mjs'
import {add,sub,mul,dot,unit,times,rotate} from './rig.mjs'

// AetherHuman pose space, metres. Tapered capsules include trouser clearance.
// Project the entire hand as one rigid group to preserve grasp and palm roll.
export function handContacts(r,p,{thigh=.107,knee=.078,ankle=.05,padding=.005,solve=true,iterations=9}={}){
 const at=n=>joint(r,p,n)[0]
 const legs=[]
 for(const suffix of ['.L','.R']){
   const hip=at('upperleg01'+suffix),mid=at('lowerleg01'+suffix),end=at('foot'+suffix)
   legs.push([hip,sub(mid,hip),thigh,knee],[mid,sub(end,mid),knee,ankle])
 }
 let worst=0
 for(const sign of [-1,1]){
   const suffix=sign>0?'.L':'.R',name=n=>n+suffix
   const [wrist,rotation]=joint(r,p,name('wrist'))
   const points=[[wrist,.037]]
   for(let f=1;f<=5;f++){
     const pos=i=>at(name('finger'+f+'-'+i))
     const a=pos(1),b=pos(2),c=pos(3)
     points.push([mul(add(a,wrist),.5),.031],[a,.024],[b,.017],[c,.014],[add(c,mul(sub(c,b),.72)),.012])
   }
   let shift=[0,0,0]
   for(let pass=0;pass<5;pass++){
     let depth=0,normal
     for(const [a,d,r0,r1] of legs)for(const [pt,radius] of points){
       const v=sub(add(pt,shift),a)
       const t=Math.max(0,Math.min(1,dot(v,d)/Math.max(1e-8,dot(d,d))))
       const delta=sub(v,mul(d,t))
       const overlap=radius+padding+r0+(r1-r0)*t-Math.hypot(...delta)
       if(overlap>depth){depth=overlap;normal=unit(delta)}
     }
     worst=Math.max(worst,depth)
     if(!solve||depth<.0002)break
     shift=add(shift,mul(normal,depth))
   }
   if(!Math.hypot(...shift))continue
   const elbow=at(name('lowerarm01')),upper=name('upperarm01'),lower=name('lowerarm01')
   const [start,q]=joint(r,p,upper)
   const pole=rotate(inv(times(q,inv(p.q[upper]))),sub(elbow,start))
   const before={...p.q}
   chain(r,p,sign,true,add(wrist,shift),pole)
   const u=p.q[upper],l=p.q[lower]
   Object.assign(p.q,before,{[upper]:u,[lower]:l})
   const parent=times(joint(r,p,name('wrist'))[1],inv(p.q[name('wrist')]))
   p.q[name('wrist')]=times(inv(parent),rotation)
 }
 if(solve&&worst>.0002&&iterations>1)
   handContacts(r,p,{thigh,knee,ankle,padding,iterations:iterations-1})
 return worst
}
