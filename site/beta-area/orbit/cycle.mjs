// The same chart coordinates feed land.wasm, the route map and the rider.
export const positions=['Tops','Hoods','Drops','Climb','Sprint']
export async function makeRide(earth){
  const {default:binary}=await import('./cycle-core.mjs')
  const {instance:{exports:k}}=await WebAssembly.instantiate(
    Uint8Array.from(atob(binary),c=>c.charCodeAt(0)),{env:{height:(x,z)=>earth.elevation(x,z)}})
  k.resetRide()
  const state=new Float32Array(k.memory.buffer,k.ride(0,0,0,0),12)
  const parts=new Float32Array(k.memory.buffer,k.parts(),256*16)
  let from=1,to=1,blend=1
  return {
    state,parts,angle:.32,tilt:.29,reverse:false,pose:1,
    look(dx,dy){
      this.angle+=dx
      this.tilt=Math.min(1.05,Math.max(.09,this.tilt+dy))
    },
    step(s,dt,effort=0,steer=0){
      k.ride(dt,effort,steer,this.reverse?1:0)
      this.reverse=false
      if(blend===1&&to!==this.pose){from=to;to=this.pose;blend=0}
      blend=Math.min(1,blend+dt/.82)
      this.count=k.rig(from,to,blend)
      const [x,y,z,fx,slope,fz]=state
      const heading=Math.atan2(fx,fz)
      const yaw=heading+this.angle,back=3.45*Math.cos(this.tilt)
      s.x=x-Math.sin(yaw)*back
      s.z=z-Math.cos(yaw)*back
      s.floor=earth.elevation(s.x,s.z)
      s.agl=Math.max(1.35,y+.93+3.45*Math.sin(this.tilt)-Math.cos(this.angle)*state[4]*back-s.floor)
      s.pitch=Math.atan2(y+.91-s.floor-s.agl,back)
      s.yaw=yaw
      s.bank=s.bob=0
      this.heading=heading
    }
  }
}

const code=`
@group(0) @binding(0) var<uniform> cam:array<vec4f,18>;
@group(0) @binding(1) var<storage,read> parts:array<mat4x4f>;
@group(0) @binding(2) var<uniform> chart:mat4x4f;
struct Out{@builtin(position) clip:vec4f,@location(0) n:vec3f,@location(1) color:vec3f}
@vertex fn vertex(@builtin(vertex_index) id:u32,@builtin(instance_index) index:u32)->Out{
 let m=parts[index];
 let u=f32(id%21u)*.314159265;
 let v=f32(id/21u)/12.;
 let radial=m[0].xyz*cos(u)+m[1].xyz*sin(u);
 var pos:vec3f;
 var n:vec3f;
 if(m[3].w>1.5){
   n=normalize(radial)*cos(v*6.283185)+normalize(m[2].xyz)*sin(v*6.283185);
   pos=radial+n*length(m[2].xyz);
 }else{
   let a=(v-.5)*3.14159265;
   var q=vec3f(cos(u)*cos(a),sin(a),sin(u)*cos(a));
   if(m[3].w>.5){
     q=vec3f(cos(u),clamp((v-.5)*2.4,-1.,1.),sin(u));
     if(id/21u==0u || id/21u==12u){q=vec3f(0,q.y,0);}
   }
   let axes=mat3x3f(m[0].xyz,m[1].xyz,m[2].xyz);
   pos=axes*q;
   var normal=q;
   if(m[3].w>.5 && v>0. && v<1.){normal.y=0.;}
   n=normalize(axes*(normal/max(vec3f(.00001),vec3f(dot(axes[0],axes[0]),dot(axes[1],axes[1]),dot(axes[2],axes[2])))));
 }
 let rot=mat3x3f(chart[0].xyz,chart[1].xyz,chart[2].xyz);
 let p=chart[3].xyz-cam[0].xyz+rot*((pos+m[3].xyz-vec3f(9,0,0))*.01);
 let d=dot(p,cam[3].xyz);
 let a=cam[6].w;let b=cam[7].w;
 return Out(vec4f(dot(p,cam[1].xyz)/(cam[0].w*cam[1].w),dot(p,cam[2].xyz)/cam[0].w,(b-d)*a/(b-a),d),
    rot*n,vec3f(m[0].w,m[1].w,m[2].w));
}
@fragment fn fragment(o:Out)->@location(0) vec4f{
 let n=normalize(o.n);
 let light=vec3f(.32,.36,.4)*(.8+.2*n.y)+vec3f(1.35,1.23,1.04)*max(0.,dot(n,cam[4].xyz))*cam[12].w;
 return vec4f(o.color*light*(.08+.92*smoothstep(-.19,.25,cam[4].y)),1);
}`

export function cycleRenderer(device,camera,format,depthStencil){
  const module=device.createShaderModule({code,label:'Cadence • rider'})
  const pipeline=device.createRenderPipeline({layout:'auto',depthStencil,
    vertex:{module,entryPoint:'vertex'},fragment:{module,entryPoint:'fragment',targets:[{format}]}})
  const U=GPUBufferUsage
  const buffer=(size,usage)=>device.createBuffer({size,usage:usage|U.COPY_DST})
  const parts=buffer(256*64,U.STORAGE),chart=buffer(64,U.UNIFORM)
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[camera,parts,chart].map((buffer,binding)=>({binding,resource:{buffer}}))})
  const indices=[]
  for(let j=0;j<12;j++)for(let i=0;i<20;i++){
    const a=21*j+i
    indices.push(a,a+1,a+21,a+1,a+22,a+21)
  }
  const index=buffer(indices.length*2,U.INDEX)
  device.queue.writeBuffer(index,0,new Uint16Array(indices))
  const transform=new Float32Array(16)
  return (pass,bike)=>{
    const [x,y,z,fx,slope,fz]=bike.state,R=1650000
    const scale=(R+y)/Math.hypot(R,x,z)
    const a=Math.sin(bike.heading),b=Math.cos(bike.heading),c=1/Math.hypot(1,slope)
    transform.set([a*c,slope*c,b*c,0,-a*slope*c,c,-b*slope*c,0,b,0,-a,0,
      x*scale,R*(scale-1)+.018,z*scale,1])
    device.queue.writeBuffer(chart,0,transform)
    device.queue.writeBuffer(parts,0,bike.parts,0,bike.count*16)
    pass.setPipeline(pipeline);pass.setBindGroup(0,group)
    pass.setIndexBuffer(index,'uint16');pass.drawIndexed(indices.length,bike.count)
  }
}
export const riders=new WeakMap()
