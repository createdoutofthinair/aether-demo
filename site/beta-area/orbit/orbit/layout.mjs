// Use the same rigid transform for geometry, hit tests, seats and navigation.
const {sin,cos,hypot,min,max,PI}=Math
const slots=new Map([107,113,120,127,134,164,184,188,192,197,null,null,null,319,328,334,338,350,360,365,null,null,null,528,532,536].map((id,i)=>[id,i]))
const groups={107:[141,150,153,161],150:[153],164:[171,175,177,181,182],192:[202],319:[324,326],334:[338,344],443:[446,449,452],455:[458,461],464:[467],470:[473],540:[541,544],556:[559]}
const supports={107:[141,150,161],192:[202],264:[283,289],236:[291,300],207:[304,311,316],440:[443,455,464,470,476,482,483,488,492],523:[540,547,550,556]}
const parent=new Map()
for(const [p,ids] of Object.entries(supports))for(const id of ids)parent.set(id,+p)
const roots=new Set([...slots.keys(),369,...parent.keys()])
roots.delete(338) // The canopy always travels with the planter.
const point=({x,z,a},u,v)=>[x+cos(a)*u+sin(a)*v,z-sin(a)*u+cos(a)*v]
const inverse=({x,z,a},u,v)=>point({x:0,z:0,a:-a},u-x,v-z)
const zero=()=>({x:0,z:0,a:0})
export function shift(t,[cx,cz],dx,dz,angle){
 const [x,z]=point({x:cx+dx,z:cz+dz,a:angle},t.x-cx,t.z-cz)
 return {x,z,a:t.a+angle}
}
const rect=([x,z,X,Z])=>[[x,z],[X,z],[X,Z],[x,Z]]
const bounds=p=>[min(...p.map(a=>a[0])),min(...p.map(a=>a[1])),max(...p.map(a=>a[0])),max(...p.map(a=>a[1]))]
function hull(points){
 const p=points.sort((a,b)=>a[0]-b[0]||a[1]-b[1])
 function chain(ps){
   const q=[]
   for(const c of ps){
     while(q.length>1){
       const a=q.at(-2),b=q.at(-1)
       if((b[0]-a[0])*(c[1]-a[1])>(b[1]-a[1])*(c[0]-a[0]))break
       q.pop()
     }
     q.push(c)
   }
   q.pop();return q
 }
 return [...chain(p),...chain(p.reverse())]
}
// Positive means penetration. Check both sets of separating axes.
export function overlap(p,q){
 let depth=Infinity
 for(const poly of [p,q])for(let i=0;i<poly.length;i++){
   const [x,z]=poly[i],[u,v]=poly[(i+1)%poly.length],l=hypot(u-x,v-z)
   if(!l)continue
   const nx=(z-v)/l,nz=(u-x)/l
   let a=Infinity,b=-Infinity,c=Infinity,d=-Infinity
   for(const [x,z] of p){const t=x*nx+z*nz;a=min(a,t);b=max(b,t)}
   for(const [x,z] of q){const t=x*nx+z*nz;c=min(c,t);d=max(d,t)}
   depth=min(depth,b-c,d-a)
   if(depth<-.02)return depth
 }
 return depth
}
export function layout({room,structure,api,nav,device,avatar,bot}){
 const {vb,edit}=structure.viewerData()
 const {indices,vertices,positions,items,owners}=edit
 const ids=new Uint32Array(indices),source=new Float32Array(vertices),normals=new Int16Array(vertices)
 const original=room.boxes.map(b=>b.slice())
 const all=new Map(),links=new Map(),parts=new Map()
 for(const [k,v] of Object.entries(groups))for(const id of v)if(!roots.has(id))links.set(id,+k)
 const root=id=>links.get(id)??id
 const family=id=>[id,...(groups[id]??[])]
 for(const item of structure.catalog){
   const id=item.start
   if(!roots.has(root(id))&&![207,236,264,440,523,377,430,505,494].includes(id))continue
   const ds=room.draws.slice(id,item.end)
   const box=[3,5,6,8].map(j=>(j<6?min:max)(...ds.map(d=>d[j])))
   const low=min(...ds.map(d=>d[4])),high=max(...ds.map(d=>d[7]))
   const obj={...item,id,t:zero(),box,low,high,poly:rect(box),owner:owners[id]}
   all.set(id,obj)
   if(!roots.has(root(id)))continue
   let first=Infinity,last=0
   for(let j=id;j<item.end;j++){
     const [,f,n]=room.draws[j]
     let lo=Infinity,hi=0
     for(let k=f;k<f+n;k++){lo=min(lo,ids[k]);hi=max(hi,ids[k])}
     parts.set(j,[lo,hi]);first=min(first,lo);last=max(last,hi)
   }
   obj.first=first
   obj.out=new Float32Array((last-first+1)*10)
   new Uint8Array(obj.out.buffer).set(new Uint8Array(vertices,40*first,obj.out.byteLength))
   const extremes=[]
   for(let j=0;j<20;j++){
     const c=cos(j*PI/10),s=sin(j*PI/10)
     let best=-Infinity,at=first
     for(let k=first;k<=last;k++){
       const dot=source[k*10]*c+source[k*10+2]*s
       if(dot>best){best=dot;at=k}
     }
     extremes.push([source[at*10],source[at*10+2]])
   }
   obj.poly=hull(extremes)
   obj.seats=obj.owner.places?.map(p=>({...p}))
 }
 const get=id=>all.get(id)
 const polygon=(o,t=o.t)=>o.poly.map(([x,z])=>point(t,x,z))
 const idsFor=selection=>[...new Set([...selection].flatMap(family))]
 const snapshot=selection=>new Map(idsFor(selection).map(id=>[id,get(id).t]))
 const center=selection=>{
   const [x,z,X,Z]=bounds([...selection].flatMap(id=>polygon(get(id))))
   return [(x+X)/2,(z+Z)/2]
 }
 function apply(changes){
   for(const [id,t] of changes){
     const o=get(id),c=cos(t.a),s=sin(t.a),out=o.out,sn=new Int16Array(out.buffer)
     o.t=t
     for(let i=0,k=o.first;i<out.length;i+=10,k++){
       const x=source[k*10],z=source[k*10+2]
       positions[3*k]=out[i]=c*x+s*z+t.x
       positions[3*k+2]=out[i+2]=c*z-s*x+t.z
       for(let j=10;j<=14;j+=4){
         const u=normals[k*20+j],v=normals[k*20+j+2]
         sn[i*2+j]=max(-32767,min(32767,Math.round(c*u+s*v)))
         sn[i*2+j+2]=max(-32767,min(32767,Math.round(c*v-s*u)))
       }
     }
     device.queue.writeBuffer(vb,o.first*40,out)
     for(let j=id;j<o.end;j++){
       const [lo,hi]=parts.get(j),d=room.draws[j]
       let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
       for(let k=lo*3;k<=hi*3;k+=3){x=min(x,positions[k]);X=max(X,positions[k]);z=min(z,positions[k+2]);Z=max(Z,positions[k+2])}
       d[3]=x;d[5]=z;d[6]=X;d[8]=Z
       items.set([(x+X)/2,(d[4]+d[7])/2,(z+Z)/2,hypot(X-x,d[7]-d[4],Z-z)/2],j*5)
     }
     if(slots.has(id)){
       const index=slots.get(id)
       const b=bounds(polygon(o))
       room.boxes[index]=[b[0]-.085,b[1]-.085,b[2]+.085,b[3]+.085]
       if(!t.x&&!t.z&&!t.a)room.boxes[index]=original[index].slice()
     }
     o.seats?.forEach((seat,i)=>{
       const [x,z]=point(t,seat.x,seat.z),[standX,standZ]=point(t,seat.standX,seat.standZ)
       Object.assign(o.owner.places[i],{x,z,standX,standZ,yaw:seat.yaw+t.a,rotation:t.a})
     })
     if(o.owner.light!=null)edit.light(o.owner.light,t)
   }
   structure.resetLOD()
 }
 function sync(){
   for(const a of [api,nav]){
     for(const [id,index] of slots){
       if(!id)continue
       const {x,z,a:yaw}=get(id).t
       a.placeObstacle(index,x,z,yaw)
     }
     a.navigation()
   }
   bot.replan()
 }
 function check(changes){
   for(const [id,t] of changes){
     if((!roots.has(id)&&id!==338)||changes.has(parent.get(id)))continue
     const o=get(id),p=polygon(o,t),old=polygon(o)
     const support=get(parent.get(id))
     if(support){
       const [x,z,X,Z]=support.box
       for(const [u,v] of p){
         const [a,b]=inverse(support.t,u,v)
         if((support.id===107?hypot(a,b)>.505:a<x-.002||a>X+.002||b<z-.002||b>Z+.002))return 'Keep on '+support.title
       }
     }else{
       for(const [u,v] of p)if(hypot(max(0,Math.abs(u)-4.65),max(0,Math.abs(v)-3.65))>1.12)return 'Wall clearance'
       for(const [a,r,label] of [[avatar.state,.28,'Rowan'],[bot,.22,'Vacuum']]){
         if((id!==338||a===avatar.state)&&overlap(p,rect([a.x-r,a.z-r,a.x+r,a.z+r]))>0)return 'Leave room for '+label
       }
     }
     for(const b of all.values()){
       if(changes.has(b.id)||!roots.has(b.id)&&links.has(b.id)||b===support||b.high<=o.low+.006||o.high<=b.low+.006)continue
       if(support&&parent.get(b.id)!==support.id)continue
       const q=polygon(b),gap=overlap(p,q)
       if(gap>-.008&&gap>max(-.008,overlap(old,q))+.00001)return 'Blocked by '+b.title
     }
   }
   return ''
 }
 return {get,root,idsFor,polygon,center,apply,check,sync,snapshot,parent,movable:id=>roots.has(root(id)),bounds}
}
