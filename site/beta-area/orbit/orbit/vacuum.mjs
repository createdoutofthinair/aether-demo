// Sweep alternating lanes, using a separate copy of the room pathfinder so
// Rowan and the cleaner can each treat the other as a moving obstacle.
export function cleaner(nav,room){
 nav.init(0,room.boxes.length)
 new Float32Array(nav.memory.buffer,nav.obstacles(),room.boxes.length*4).set(room.boxes.flat())
 nav.navigation()
 const home=[1.92,-4.54]
 let path=[],jobs=[],retry=0,mode='Docked',resume
 const bot={x:home[0],z:home[1],yaw:0,get mode(){return mode},command,step,replan(){path=[];retry=0}}
 function command(action){
   if(action==='Pause'){resume=mode;mode='Paused';return}
   if(action==='Resume'){mode=resume;path=[];return}
   jobs=[];path=[];retry=0
   if(action==='Clean'){
     for(let row=0;row<28;row++){
       const z=-4.25+.32*row
       for(let col=0;col<35;col++){
         const x=(col-17)*.32*(row%2?-1:1)
         if(nav.freeSpot(x,z))jobs.push([x,z])
       }
     }
   }
   jobs.push(home)
   mode=jobs.length>1?'Cleaning':'Returning'
 }
 function step(dt,a){
   if(mode==='Paused'||mode==='Docked'||(retry-=dt)>0)return false
   if(!path.length){
     if(jobs.length===1)mode='Returning'
     const [x,z]=jobs[0]
     const gap=Math.hypot(a.x-bot.x,a.z-bot.z)
     nav.obstacle(a.x,a.z,Math.max(0,Math.min(.85,gap-.04)))
     const n=nav.route(bot.x,bot.z,x,z)
     nav.obstacle(0,0,0)
     if(!n){
       if(jobs.length>1)jobs.shift()
       retry=.25;return false
     }
     const data=new Float32Array(nav.memory.buffer,nav.waypoints(),2*n)
     path=Array.from({length:n},(_,i)=>[data[i*2],data[2*i+1]])
   }
   const dx=path[0][0]-bot.x,dz=path[0][1]-bot.z,d=Math.hypot(dx,dz)
   const angle=Math.atan2(dx,dz)-bot.yaw
   const turn=Math.atan2(Math.sin(angle),Math.cos(angle))
   bot.yaw+=Math.sign(turn)*Math.min(Math.abs(turn),dt*2.7)
   if(Math.abs(turn)>.35&&d>.001)return true
   const k=Math.min(1,.42*dt/Math.max(.00001,d))
   const x=bot.x+dx*k,z=bot.z+dz*k
   const gap=Math.hypot(a.x-x,a.z-z)
   if(gap<.82&&gap<Math.hypot(a.x-bot.x,a.z-bot.z)){
     path=[];retry=.22;return false
   }
   bot.x=x;bot.z=z
   if(k===1){
     path.shift()
     if(!path.length)jobs.shift()
     if(!jobs.length){mode='Docked';bot.yaw=0}
   }
   return true
 }
 return bot
}

// Transform only the mobile assemblies. The wall charger remains fixed.
// Update the shared vertex stream used by the colour and shadow passes.
export function cleanerMesh(bot,room,vertices,indices,items,owners,positions){
 const start=room.draws.findIndex(([m])=>room.materials[m].name==='Dock / Touch glass')
 const draws=[]
 for(let i=start;i<room.draws.length;i++){
   const [m,first,count,,,,,top]=room.draws[i]
   if(!room.materials[m].name.startsWith('Dock /'))break
   owners[i]={label:'Robot vacuum',bot}
   if(top<.12)draws.push(i)
 }
 const ids=new Uint32Array(indices)
 let lo=Infinity,hi=0
 for(const i of draws){
   const [,first,count]=room.draws[i]
   for(let j=first;j<first+count;j++){lo=Math.min(lo,ids[j]);hi=Math.max(hi,ids[j])}
 }
 const src=vertices.slice(lo*40,(hi+1)*40),out=src.slice(0)
 const p=new Float32Array(src),v=new Float32Array(out),n=new Int16Array(src),u=new Int16Array(out)
 return (device,vb)=>{
   const c=Math.cos(bot.yaw),s=Math.sin(bot.yaw)
   for(let j=0;j<p.length;j+=10){
     const x=p[j]-1.92,z=p[j+2]+4.54
     v[j]=bot.x+c*x+s*z;v[j+2]=bot.z+c*z-s*x
     const k=3*(lo+j/10)
     positions[k]=v[j];positions[k+2]=v[j+2]
     for(const i of [j*2+10,j*2+14]){
       u[i]=c*n[i]+s*n[i+2];u[i+2]=c*n[i+2]-s*n[i]
     }
   }
   device.queue.writeBuffer(vb,lo*40,out)
   for(const i of draws){
     items.set([bot.x,.06,bot.z,.21],i*5)
     room.draws[i].splice(3,6,bot.x-.19,0,bot.z-.19,bot.x+.19,.12,bot.z+.19)
   }
 }
}
