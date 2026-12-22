// All positions in Orbit metres. The lens needs clearance even when its
// centre is inside the room. Include the internal divider and built-ins.
export function cameraClearance(room){
 const walls=[]
 // Keep live draw references so the camera follows the edited layout.
 const furniture=room.draws.filter(([m])=>/^(Orbit|Crescent|Ottoman|Reading|Footrest|Table|Side|Bench|Daybed|Stool|Console|Fountain|Planter|Garden|Dock) \//.test(room.materials[m].name))
 for(const [m,,,x,y,z,X,Y,Z] of room.draws){
   if(!/^(Partition|Bookshelf|Cabinet|Column|Display|Terminal|Bar) \//.test(room.materials[m].name))continue
   walls.push([[x-.13,y-.13,z-.13],[X+.13,Y+.13,Z+.13]])
 }
 function shell(p){
   const dx=Math.max(0,Math.abs(p[0])-4.65),dz=Math.max(0,Math.abs(p[2])-3.65)
   return dx*dx+dz*dz<=1.17**2&&p[1]>=.22&&p[1]<=3.21
 }
 function distance(from,to,follow=false){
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
   if(follow&&delta[1]<.5){
     const length=Math.hypot(delta[0],delta[2])
     for(const d of furniture){
       if(d[7]+.1<Math.min(from[1],to[1]))continue
       let entry=0,exit=limit
       for(let j=0;j<3;j++){
         const low=d[3+j]-.1-from[j],high=d[6+j]+.1-from[j],step=delta[j]
         if(Math.abs(step)<1e-8){
           if(low>0||high<0){exit=-1;break}
         }else{
           entry=Math.max(entry,(step>0?low:high)/step)
           exit=Math.min(exit,(step>0?high:low)/step)
         }
         if(entry>exit)break
       }
       // Allow the chair supporting Rowan to surround the focus point.
       if(entry<=exit&&entry*length>.45)limit=Math.max(0,entry-.002)
     }
   }
   return limit
 }
 let reach=1
 function constrain(from,eye,dt,reset=false,follow=false){
   const safe=distance(from,eye,follow)
   // Retract immediately. Ease outward when clearing an edge.
   reach=reset||safe<=reach?safe:safe+(reach-safe)*Math.exp(-6*dt)
   if(reach>.9999&&safe===1)reach=1
   return eye.map((v,i)=>from[i]+(v-from[i])*reach)
 }
 return {distance,constrain}
}
