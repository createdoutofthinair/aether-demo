import {turn,times,aim,unit,sub,add,mul,handPose,rotate,orth} from './rig.mjs'
export const inv=([x,y,z,w])=>[-x,-y,-z,w]
export function joint(r,p,n){
 let i=r.names.indexOf(n),pos=[0,0,0],q=turn()
 while(i>0){
   const name=r.names[i]
   pos=add(r.rest[name],rotate(p.q[name],pos))
   q=times(p.q[name],q)
   i=r.parents[i]
 }
 return [add(p.root,rotate(p.q.root,pos)),times(p.q.root,q)]
}
export function chain(r,p,sign,arm,target,pole,grip=1){
 const side=n=>n+(sign>0?'.L':'.R'),axis=(a,b)=>sub(r.at[side(b)],r.at[side(a)])
 const [a,b,c]=arm?['upperarm01','lowerarm01','wrist']:['upperleg01','lowerleg01','foot']
 const [start,rot]=joint(r,p,side(a)),parent=times(rot,inv(p.q[side(a)]))
 const dest=rotate(inv(parent),sub(target,start)),d=unit(dest)
 const top=axis(a,b),low=axis(b,c),A=Math.hypot(...top),B=Math.hypot(...low)
 const l=Math.max(.08,Math.min(A+B-.003,Math.hypot(...dest))),h=(A*A-B*B+l*l)/(2*l)
 const mid=add(mul(d,h),mul(orth(pole,d),Math.sqrt(Math.max(0,A*A-h*h))))
 const end=sub(mul(d,l),mid),U=aim(top,mid),L=aim(low,end)
 p.q[side(a)]=U;p.q[side(b)]=times(inv(U),L)
 if(arm)handPose(p.q,axis,side,sign,L,end,grip,0,0,0,0)
 else p.q[side(c)]=times(inv(L),turn(0,sign*.055))
}
