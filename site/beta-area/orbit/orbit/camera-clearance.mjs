// All positions in Orbit metres. The lens needs clearance even when its
// centre is inside the room. Include the internal divider and built-ins.
export function cameraClearance(room){
 const walls=[]
 for(const [m,,,x,y,z,X,Y,Z] of room.draws){
   if(!/^(Partition|Bookshelf|Cabinet|Column|Display|Terminal|Bar) \//.test(room.materials[m].name))continue
   walls.push([[x-.13,y-.13,z-.13],[X+.13,Y+.13,Z+.13]])
 }
 function shell(p){
   const dx=Math.max(0,Math.abs(p[0])-4.65),dz=Math.max(0,Math.abs(p[2])-3.65)
   return dx*dx+dz*dz<=1.17**2&&p[1]>=.22&&p[1]<=3.21
 }
 function distance(from,to){
   const delta=to.map((v,i)=>v-from[i])
   let limit=1
   if(!shell(to)){
     let lo=0,hi=1
     for(let i=0;i<16;i++){
       const t=(lo+hi)/2
       if(shell(from.map((v,j)=>v+t*delta[j])))lo=t
       else hi=t
     }
     limit=lo
   }
   for(const [min,max] of walls){
     let enter=0,exit=limit
     for(let i=0;i<3;i++){
       if(Math.abs(delta[i])<1e-8){
         if(from[i]<min[i]||from[i]>max[i])exit=-1
       }else{
         const a=(min[i]-from[i])/delta[i],b=(max[i]-from[i])/delta[i]
         enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b))
       }
       if(enter>exit)break
     }
     if(enter<=exit&&exit>0&&enter>0)limit=Math.max(0,enter-.0005)
   }
   return limit
 }
 let reach=1
 function constrain(from,eye,dt,reset=false){
   const safe=distance(from,eye)
   // Retract immediately. Ease outward when clearing an edge.
   reach=reset||safe<=reach?safe:safe+(reach-safe)*Math.exp(-6*dt)
   if(reach>.9999&&safe===1)reach=1
   return eye.map((v,i)=>from[i]+(v-from[i])*reach)
 }
 return {distance,constrain}
}
