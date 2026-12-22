import {configure} from './resident.mjs'
// Retain only positions and indices for picking. Intersect the actual upholstery
// and fixtures so empty space between the chair arms stays clickable.
export function picker(room,targets,vertices,indices){
 configure(room,targets)
 const src=new Float32Array(vertices),v=new Float32Array(src.length/10*3),ids=new Uint32Array(indices)
 for(let i=0,j=0;i<src.length;i+=10){v[j++]=src[i];v[j++]=src[i+1];v[j++]=src[i+2]}
 const owners=[]
 for(const t of targets)for(let i=t.start;i<t.end;i++)owners[i]=t
 const spots=targets.filter(t=>t.kind==='Spot')
 function pick(p,u,w,height=innerHeight){
   const exact=trace(p,u,w)
   if(exact?.target.kind==='Spot')return exact
   // Pad tiny cabinet fixtures in CSS pixels. Test visibility at the fixture
   // itself so a nearby opaque wall cannot be used to select through it.
   const [x,y,z,yaw,pitch,tan]=p
   const c=Math.cos(yaw),s=Math.sin(yaw),b=Math.cos(pitch),d=Math.sin(pitch)
   let nearest=Infinity,hit
   for(const t of spots){
     const [X,Y,Z]=t.pos
     const f=s*(X-x)+c*(Z-z),depth=b*f+d*(Y-y)
     if(depth<=.025)continue
     const U=(c*(X-x)-s*(Z-z))/(depth*tan),W=(b*(Y-y)-d*f)/(depth*tan)
     const distance=Math.hypot(U-u,W-w)*height/2
     const pixels=height/(2*depth*tan)
     if(distance>=nearest||distance>Math.max(26,.031*pixels+10))continue
     if(![0,.011,-.004].some(h=>trace(p,U,W+h/(depth*tan))?.target===t))continue
     nearest=distance;hit={target:t}
   }
   return hit??exact
 }
 function trace(p,u,w){
   const [x,y,z,yaw,pitch,tan]=p
   const c=Math.cos(yaw),s=Math.sin(yaw),b=Math.cos(pitch),d=Math.sin(pitch)
   const f=b-w*tan*d
   const dx=s*f+c*u*tan,dy=b*w*tan+d,dz=c*f-s*u*tan
   let near=Infinity,choice
   const possible=[]
   for(let i=0;i<room.draws.length;i++){
     const [m,start,n,X,Y,Z,A,B,C]=room.draws[i]
     const a=(X-x)/(dx||1e-12),b=(A-x)/(dx||1e-12),e=(Y-y)/(dy||1e-12),g=(B-y)/(dy||1e-12),h=(Z-z)/(dz||1e-12),l=(C-z)/(dz||1e-12)
     const entry=Math.max(.025,Math.min(a,b),Math.min(e,g),Math.min(h,l))
     if(entry<=Math.min(Math.max(a,b),Math.max(e,g),Math.max(h,l)))possible.push({i,entry,start,n})
   }
   if(!possible.some(t=>owners[t.i]))return
   possible.sort((a,b)=>a.entry-b.entry)
   for(const {i,entry,start,n} of possible){
     if(entry>near)break
     for(let j=start;j<start+n;j+=3){
       const a=ids[j]*3,b=ids[j+1]*3,c=ids[j+2]*3
       const ex=v[b]-v[a],ey=v[b+1]-v[a+1],ez=v[b+2]-v[a+2]
       const fx=v[c]-v[a],fy=v[c+1]-v[a+1],fz=v[c+2]-v[a+2]
       const hx=dy*fz-dz*fy,hy=dz*fx-dx*fz,hz=dx*fy-dy*fx
       const det=ex*hx+ey*hy+ez*hz
       if(Math.abs(det)<1e-10)continue
       const tx=x-v[a],ty=y-v[a+1],tz=z-v[a+2]
       const U=(tx*hx+ty*hy+tz*hz)/det
       if(U<0||U>1)continue
       const qx=ty*ez-tz*ey,qy=tz*ex-tx*ez,qz=tx*ey-ty*ex
       const V=(dx*qx+dy*qy+dz*qz)/det
       if(V<0||U+V>1)continue
       const dist=(fx*qx+fy*qy+fz*qz)/det
       if(dist>.025&&dist<near){near=dist;choice=owners[i]}
     }
   }
   if(choice){
     const seats=choice.places
     const place=seats?.reduce((a,b)=>Math.abs(a.z-z-dz*near)<Math.abs(b.z-z-dz*near)?a:b)
     return {target:choice,place}
   }
 }
 return {pick,owners,positions:v}
}
