// Sample the same district grid as routeAt(). Keep a guard band around each
// 3 m cell so stones that change residency are already fully faded.
const R=1650000,maxStones=512,words=15*12
function hash(x,z){
  let h=Math.imul(x,0x1f123bb5)^Math.imul(z,0x5f356495)
  h=Math.imul(h^(h>>>16),0x7feb352d)
  return ((h^(h>>>15))>>>0)/4294967296
}
function gravelPatch(data,earth,cx,cz,out,previous,cache){
  // Cell coordinates repeat modulo 64, larger than the 47-sample patch.
  // Cache rejected samples too. Moving one cell needs only six new rows.
  const reuse=previous && previous.lon===cache.lon && previous.lat===cache.lat &&
    previous.flags===cache.flags && previous.complete
  const indices=cache.indices
  cache.complete=false
  let cursor=0
  if(!data[8]||data[8]===6)return 0
  for(let i=cx*6-23;i<=cx*6+23;i++)for(let j=cz*6-23;j<=cz*6+23;j++){
    const slot=(i&63)*64+(j&63)
    if(reuse && Math.abs(i-previous.cx*6)<=23 && Math.abs(j-previous.cz*6)<=23){
      const offset=indices[slot]=previous.indices[slot]
      if(offset>=0){
        out.set(previous.out.subarray(offset,offset+words),cursor)
        indices[slot]=cursor
        cursor+=words
        if(cursor+words>out.length)return cursor
      }
      continue
    }
    indices[slot]=-1
    const u=(i+hash(i+422,j))*.5,v=(j+hash(j+973,i))*.5
    if(Math.abs(u)>=1344||Math.abs(v)>=1344)continue
    const index=4*(3+84*Math.floor(v/32+42)+Math.floor(u/32+42))
    let edge=4,distance=0,kind=0
    for(let k=data[index]*4;k<data[index+1]*4;k+=8){
      const x=u-data[k],z=v-data[k+1],dx=data[k+2],dz=data[k+3]
      const t=Math.max(0,Math.min(1,(x*dx+z*dz)*data[k+6]))
      const d=Math.hypot(x-dx*t,z-dz*t)
      if(d-data[k+4]<edge){distance=d;edge=d-data[k+4];kind=data[k+5]}
    }
    if(!kind||edge>1.05||data[8]===4&&kind===3)continue
    const rim=Math.abs(edge)<.67
    const cluster=hash(i>>2,j>>2)
    if(hash(i-71,j+83)>(rim?.42:distance<.57?.17:.085)*(.58+cluster))continue
    const inv=R/(data[1]*u+data[5]*v+data[10]*R)
    const x=(data[0]*u+data[4]*v+data[9]*R)*inv,z=(data[2]*u+data[6]*v+data[11]*R)*inv
    const h=earth.elevation(x,z)
    if(h<1.4)continue
    indices[slot]=cursor
    const k=(R+h)/Math.hypot(R,x,z)
    const seed=hash(i,j+19),r=.033+seed**2*(rim?.112:.066)
    const angle=hash(i+7,j+1)*6.283
    function vertex(a,tip){
      const dx=tip?.17:Math.cos(a),dz=tip?.09:Math.sin(a)*.81
      const dy=tip?.58+.38*seed:-.44
      const nx=Math.cos(a),nz=Math.sin(a)
      out.set([x*k+r*dx,(k-1)*R+r*dy,z*k+r*dz,seed,
        tip?0:nx,tip?1:.32,tip?0:nz,1.25,dx*r,dy*r,dz*r,tip?1:.51],cursor)
      cursor+=12
    }
    for(let m=0;m<5;m++){
      vertex(angle+(m+1)*Math.PI*.4,false)
      vertex(angle+m*Math.PI*.4,false)
      vertex(angle,true)
    }
    if(cursor+words>out.length)return cursor
  }
  cache.complete=true
  return cursor
}
export function roadside(device,earth){
  let previous,scratch,buffer,count=0
  const patch=()=>({out:new Float32Array(words*maxStones),indices:new Int32Array(64*64)})
  return (pass,s)=>{
    s.gravelCount=0
    if(!s.roadGravel||s.agl>=10||s.cruiseLOD)return
    const a=new Float32Array(earth.memory.buffer,earth.routeTable(),4*earth.routeRows())
    if(!a[8]||a[8]===6)return
    const k=R/(a[9]*s.x+a[10]*R+a[11]*s.z)
    const cx=Math.round((a[0]*s.x+a[2]*s.z+a[3])*k/3)
    const cz=Math.round((a[4]*s.x+a[6]*s.z+a[7])*k/3)
    if(Math.abs(cx)>452||Math.abs(cz)>452)return
    if(!previous||previous.cx!==cx||previous.cz!==cz||previous.lon!==s.lon||
        previous.lat!==s.lat||previous.flags!==s.terrainFlags){
      scratch??=patch()
      Object.assign(scratch,{cx,cz,lon:s.lon,lat:s.lat,flags:s.terrainFlags})
      const {out}=scratch
      count=gravelPatch(a,earth,cx,cz,out,previous,scratch)
      if(count){
        buffer??=device.createBuffer({size:out.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST})
        device.queue.writeBuffer(buffer,0,out,0,count)
        s.uploadBytes+=count*4
      }
      const old=previous
      previous=scratch
      scratch=old
    }
    if(count){
      pass.setVertexBuffer(0,buffer)
      pass.draw(count/12)
      s.drawCalls++
      s.gravelCount=count/words
    }
  }
}
