// Metres, +Z along the lane. Physics and scenery share the same edges.
export const rail=3,vault=7,wall=11,edge=15,height=2.21,duration=9
export const stops={'Run-up':0,'Jump':.61,'Vault':1.93,'Grab':3.24,'Pull-up':4.32,'Mantle':5.04,'Drop':6.84,'Land':7.62}
export function track(t){
 return Object.keys(stops).filter(k=>t>=stops[k]).pop()
}
// Map metres of extra runway to time, keeping each action at its own speed.
export function plan({rail,railTop,vault,vaultTop,wall,height,edge}){
 const extra=[(rail-3)/3,(vault-7)/3,(wall-11)/3,(edge-15)/3.19]
 const keys=[[0,0],[.5,extra[0]],[1.5,extra[0]],[1.86,extra[1]],[2.86,extra[1]],[3.32,extra[2]],[6.06,extra[2]],[6.8,extra[3]],[duration,extra[3]]]
 const axis=keys.map(([t,d])=>t+d)
 if(axis.some((t,i)=>i&&t<=axis[i-1]))throw Error('Insufficient runway')
 function map(t,reverse){
   const src=reverse?axis:keys.map(k=>k[0]),dst=reverse?keys.map(k=>k[0]):axis
   let i=1
   while(i<src.length-1&&t>src[i])i++
   return dst[i-1]+(dst[i]-dst[i-1])*(t-src[i-1])/(src[i]-src[i-1])
 }
 const spec={rail,railTop,vault,vaultTop,wall,height,edge}
 const boxes=[[-.84,railTop-.084,rail-.047,.84,railTop,rail+.047],[-.76,0,vault-.14,.76,vaultTop,vault+.14],[-.92,0,wall,.92,height,edge]]
 return {...spec,boxes,mesh:build(spec),duration:axis.at(-1),phase:t=>map(t,true),at:t=>map(t,false)}
}
export function build({rail,railTop,vault,vaultTop,wall,height,edge,boxes,ladder,rails=[]}){
const v=[],ind=[]
function box(x,y,z,w,h,d,c){
 for(let a=0;a<3;a++)for(const s of [-1,1]){
   const b=(a+1)%3,k=(a+2)%3,i=v.length/8
   for(const [u,t] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
     const n=[0,0,0],q=[x,y,z],r=[w,h,d]
     n[a]=s;q[a]+=s*r[a]/2;q[b]+=s*u*r[b]/2;q[k]+=t*r[k]/2
     v.push(...q,...n,(c+.5)/8,.5)
   }
   ind.push(i,i+1,i+2,i,i+2,i+3)
 }
}
for(let z=-3;z<=edge+7;z++){
 box(0,-.083,z,4,.16,.997,0)
 for(const s of [-1,1]){
   box(1.48*s,0,z,.029,.008,.997,3)
   box(1.62*s,0,z,.18,.009,.034,5)
   box(1.97*s,.03,z,.06,.09,.994,4)
 }
 if(z%2===0)for(let i=-3;i<=3;i++)box(.046*i,.003,z-.044*Math.abs(i),.047,.008,.065,3)
}
if(!boxes){
for(const s of [-1,1])box(s*.78,(railTop-.055)/2,rail,.064,railTop-.055,.12,1)
box(0,railTop-.042,rail,1.68,.084,.093,2)
for(let i=-3;i<=3;i++)box(i*.195,railTop-.042,rail,.072,.086,.096,5)
}
function block(z,d,h,w){
 box(0,h/2,z+d/2,w,h,d,1)
 box(0,h-.055,z+d/2,w+.014,.102,d+.012,4)
 box(0,h-.016,z+d/2,w+.022,.03,d+.022,2)
 for(let i=0;i<d;i++)for(let s of [-1,1]){
   const a=Math.min(1,d-i)
   box(s*(w/2+.006),h*.46,z+i+a/2,.016,h*.72,a*.91,0)
   box(s*(w/2+.018),h*.46,z+i+a/2,.014,h*.48,.032,3)
   box(s*(w/2-.07),h+.003,z+i+a/2,.05,.007,a*.91,3)
 }
 for(let i=-2;i<=2;i++)box(i*.25,h-.08,z-.008,.095,.028,.009,5)
}
if(boxes){
 for(const [x,y,z,X,Y,Z] of boxes){
   if(y>0){
     box((x+X)/2,(y+Y)/2,(z+Z)/2,X-x,Y-y,Z-z,2)
     if(!ladder)for(const a of [x+.06,X-.06])box(a,y/2,(z+Z)/2,.064,y,.12,1)
   }else if(Math.abs(x+X)>.01)box((x+X)/2,Y/2,(z+Z)/2,X-x,Y,Z-z,1)
   else block(z,Z-z,Y,X-x)
 }
}else{
block(vault-.14,.28,vaultTop,1.52)
block(wall,edge-wall,height,1.84)
for(let i=0;i<4;i++)box(0,.38+i*.36,wall-.021,.94,.055,.05,4)
}
for(const {x,a,b} of rails){
 const dy=b.y-a.y,dz=b.z-a.z,len=Math.hypot(dy,dz),offset=v.length
 box(x,0,0,.082,.08,len+.012,1)
 for(let j=offset;j<v.length;j+=8){
   for(const k of [j+1,j+4]){
     const y=v[k],z=v[k+1]
     v[k]=(y*dz+z*dy)/len
     v[k+1]=(z*dz-y*dy)/len
   }
   v[j+1]+=(a.y+b.y)*.5
   v[j+2]+=(a.z+b.z)*.5
 }
}
return {v:new Float32Array(v),ind:new Uint16Array(ind),pos:new Float32Array(v.length/8*3)}
}
export const lanes=[
 plan({rail,railTop:.475,vault,vaultTop:.84,wall,height,edge}),
 plan({rail:4.08,railTop:.59,vault:10.24,vaultTop:.93,wall:16.4,height:2.06,edge:22.7}),
 plan({rail:3.58,railTop:.51,vault:8.25,vaultTop:.78,wall:13.12,height:2.13,edge:18.25})
]
export const course=lanes[0].mesh
const colors=[[42,59,71],[81,108,124],[244,154,64],[112,234,216],[21,33,45],[201,214,220]]
export const paint={width:8,height:1,data:new Uint8Array([...colors,colors[0],colors[0]].flatMap(c=>[...c,255]))}
