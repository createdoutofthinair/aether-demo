// Centred, nested clipmaps. Child and parent share the same world grid.
// Keep the sub-cell offset in double precision until it is less than two
// cells. Each parent cuts its hole at the child's actual snapped centre.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const unit=a=>{const d=Math.hypot(...a);return a.map(v=>v/d)}
export function gridPlan(x,z,agl,quality,uniforms){
  const base=Math.min(12,Math.max(quality<1?1:0,Math.floor(Math.log2(Math.max(1,agl/7)))))
  const count=17-base,step=.0625*2**base
  for(let i=0;i<count;i++){
    const pitch=step*2**i,span=2*pitch
    uniforms.set([Math.floor(x/span)*span-x,Math.floor(z/span)*span-z,pitch,agl*.19/pitch],72+4*i)
  }
  return {x:Math.floor(x/step),z:Math.floor(z/step),count,indices:6*(9216+6912*(count-1))}
}
export function terrainGrid(){
  let last,key,x=0,z=0,east
  return (body,n,localEast,agl,quality,u)=>{
    if(last&&key===body.id&&dot(last,n)>.995){
      // Parallel transport keeps the grid from spinning under the pilot
      // at a pole. Chord increments stay continuous through ±180 degrees.
      const offset=n.map((v,i)=>(v-last[i])*body.radius)
      const tilt=dot(east,n)/(1+dot(n,last))
      east=unit(east.map((v,i)=>v-tilt*(last[i]+n[i])))
      x+=dot(offset,east);z+=dot(offset,cross(n,east))
    }else{
      east=localEast;x=z=0
    }
    last=n;key=body.id
    u.set(east,4);u.set(cross(n,east),8)
    return gridPlan(x,z,agl,quality,u)
  }
}
