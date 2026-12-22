// Refine the posed skin in a separate vertex range. Original indices remain
// available to bindings, sparse expressions, teeth, lashes and strand roots.
export function refineSkin(device,part,start,eye){
 const ind=part.ind,n=part.pos.length/3,edges=[],seen=new Map(),adj=Array.from({length:n},()=>[])
 const triangles=new Uint32Array(ind.length*4)
 function edge(a,b){
   if(a>b)[a,b]=[b,a]
   const key=a*n+b
   if(seen.has(key))return seen.get(key)
   const id=start+n+edges.length/2
   seen.set(key,id);edges.push(a,b);adj[a].push(b);adj[b].push(a)
   return id
 }
 for(let i=0;i<ind.length;i+=3){
   const a=ind[i],b=ind[i+1],c=ind[i+2],x=edge(a,b),y=edge(b,c),z=edge(c,a)
   triangles.set([start+a,x,z,x,start+b,y,z,y,start+c,x,y,z],i*4)
 }
 const count=n+edges.length/2
 function upload(arr,usage){
   const buf=device.createBuffer({size:arr.byteLength,usage:usage|GPUBufferUsage.COPY_DST})
   device.queue.writeBuffer(buf,0,arr);return buf
 }
 const ids=new Uint32Array(11*n+edges.length*1.5)
 // Restrict silhouette relaxation to cheeks, jaw and forehead. Keep UV
 // borders and all contact regions locked to their original pose.
 const valence=new Uint16Array(n)
 for(const i of ind)valence[i]++
 for(let i=0;i<n;i++){
   const x=Math.abs(part.pos[i*3])*1000,y=(eye[1]-part.pos[i*3+1])*1000,z=(part.pos[i*3+2]-eye[2])*1000
   if(valence[i]!==adj[i].length||adj[i].length>10||z< -55||y>131||y< -84||x>73)continue
   if(y>48&&y<88&&x>12&&x<36&&z>14)ids[10*n+edges.length+i]=2
   else if(y>88||y< -32||x>28&&y>16)ids[10*n+edges.length+i]=1
 }
 adj.forEach((v,i)=>{ids.fill(i,10*i,10*i+10);ids.set(v.slice(0,10),10*i)})
 ids.set(edges,n*10)
 // Rest lengths in microns let local compression drive the wrinkle height.
 for(let i=0;i<edges.length;i+=2){
   const a=3*edges[i],b=3*edges[i+1],xyz=part.pos
   ids[11*n+edges.length+i/2]=Math.round(1e6*Math.hypot(xyz[a]-xyz[b],xyz[a+1]-xyz[b+1],xyz[a+2]-xyz[b+2]))
 }
 const ib=upload(triangles,GPUBufferUsage.INDEX),links=upload(ids,GPUBufferUsage.STORAGE)
 const amplitude=upload(new Float32Array(4),GPUBufferUsage.UNIFORM)
 const module=device.createShaderModule({code:`
 struct Vertex { x:vec4f,y:vec4f }
 @group(0) @binding(0) var<storage,read_write> v:array<Vertex>;
 @group(0) @binding(1) var<storage,read> link:array<u32>;
 @group(0) @binding(2) var<uniform> strength:vec4f;
 fn normal(i:u32)->vec3f{return normalize(vec3f(v[i].x.w,v[i].y.xy)+vec3f(1e-10));}
 @compute @workgroup_size(64) fn subdivide(@builtin(global_invocation_id) id:vec3u){
   let i=id.x;
   if(i>=${n}u){return;}
   var p:vec3f;var t:vec2f;var m:vec3f;
   if(i<${n}u){
     p=v[i].x.xyz;t=v[i].y.zw;
     let axis=normal(i);
     var sum=axis*3.;var delta=0.;var mass=.001;
     for(var j=0u;j<10u;j++){
       let k=link[i*10u+j];
       let q=normal(k);
       let f=smoothstep(.55,.93,dot(axis,q))*(1.-smoothstep(.007,.014,distance(p,v[k].x.xyz)));
       if(k!=i){sum+=q*f;delta+=dot(v[k].x.xyz-p,axis)*f;mass+=f;}
     }
     m=normalize(sum);
     let region=link[${10*n+edges.length}u+i];
     if(region==1u){p+=axis*clamp(.53*delta/mass,-.00042,.00042);}
     if(region==2u){p+=axis*clamp(.34*delta/mass,-.00019,.00019);}
   }
   v[${start}u+i]=Vertex(vec4f(p,m.x),vec4f(m.yz,t));
 }
 @compute @workgroup_size(64) fn midpoints(@builtin(global_invocation_id) id:vec3u){
   let i=id.x+${n}u;
   if(i>=${count}u){return;}
   var p:vec3f;var t:vec2f;var m:vec3f;
   {
     let k=i*2u+${n*8}u;
     let a=${start}u+link[k];let b=${start}u+link[k+1u];let u=v[a].x.xyz;let w=v[b].x.xyz;
     let na=normal(a);let nb=normal(b);
     m=normalize(na+nb+vec3f(1e-9));
     let d=w-u;
     let bow=clamp(dot(nb-na,d)*.125,-.00032,.00032);
     p=.5*(u+w)+m*bow*smoothstep(.54,.91,dot(na,nb));
     t=.5*(v[a].y.zw+v[b].y.zw);
     // Keep the relief below 40 microns at unit gain and fade across folds.
     if(link[${10*n+edges.length}u+link[k]]*link[${10*n+edges.length}u+link[k+1u]]==1u){
       let height=sin(dot(t,vec2f(641.,437.)))*sin(dot(t,vec2f(517.,-815.)));
       let restLength=f32(link[${11*n+edges.length}u+id.x])*.000001;
       let fold=smoothstep(.025,.19,1.-length(d)/max(restLength,.00001));
       let crease=sin(dot(t,vec2f(61.,932.))+.38*sin(t.x*48.));
       p+=m*(height*.000038+crease*fold*.00011)*strength.x*smoothstep(.86,.99,dot(na,nb));
     }
   }
   v[${start}u+i]=Vertex(vec4f(p,m.x),vec4f(m.yz,t));
 }`})
 const pipe=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'subdivide'}})
 const mid=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'midpoints'}})
 let group,second
 // A shared split map makes each neighbouring triangle use the exact same
 // edge midpoint. Green triangles terminate each patch without T-junctions.
 const levels=[null,{ib,length:triangles.length}],extra=[]
 const radius=new Uint8Array(count)
 for(let i=0;i<n;i++){
   const x=Math.abs(part.pos[i*3])*1000,y=(eye[1]-part.pos[i*3+1])*1000,z=(part.pos[i*3+2]-eye[2])*1000
   if(z< -10||x>68||y< -31||y>112)continue
   radius[i]=(x<38&&y>44&&y<88||x<22&&y>20&&y<48||Math.abs(x-31)<22&&Math.abs(y)<13)?3:2
 }
 for(let i=0;i<edges.length;i+=2)radius[n+i/2]=Math.min(radius[edges[i]],radius[edges[i+1]])
 let active=triangles,mask=radius
 for(let level=2;level<=3;level++){
   const cache=new Map(),output=[],pairs=[],base=mask.length
   function split(u,v){
     let a=u-start,b=v-start
     if(mask[a]<level||mask[b]<level)return 0
     if(a>b)[a,b]=[b,a]
     const key=a*base+b
     if(cache.has(key))return cache.get(key)
     const idx=start+base+pairs.length/2
     pairs.push(a,b);cache.set(key,idx);return idx
   }
   function fan(a,b,c,x,y,z){
     if(y)output.push(b,y,x,a,x,c,x,y,c)
     else if(z)output.push(a,x,z,x,b,c,x,c,z)
     else output.push(a,x,c,x,b,c)
   }
   for(let j=0;j<active.length;j+=3){
     const a=active[j],b=active[j+1],c=active[j+2]
     const x=split(a,b),y=split(b,c),z=split(c,a)
     if(x&&y&&z)output.push(a,x,z,x,b,y,z,y,c,x,y,z)
     else if(x)fan(a,b,c,x,y,z)
     else if(y)fan(b,c,a,y,z,x)
     else if(z)fan(c,a,b,z,x,y)
     else output.push(a,b,c)
   }
   if(!pairs.length){levels.push(levels.at(-1));continue}
   const size=pairs.length/2,next=new Uint8Array(base+size)
   next.set(mask)
   for(let j=0;j<size;j++)next[base+j]=Math.min(mask[pairs[2*j]],mask[pairs[2*j+1]])
   mask=next;active=new Uint32Array(output)
   const source=new Uint32Array(pairs),gpuPairs=new Uint32Array(pairs.length+2);gpuPairs[0]=start+base;gpuPairs.set(source,2)
   const stage={level,base,source,size,links:upload(gpuPairs,GPUBufferUsage.STORAGE),ib:upload(active,GPUBufferUsage.INDEX),length:active.length}
   levels.push(stage);extra.push(stage)
 }
 const detail=device.createShaderModule({code:`
 struct Vertex { x:vec4f,y:vec4f }
 @group(0) @binding(0) var<storage,read_write> v:array<Vertex>;
 @group(0) @binding(1) var<storage,read> pairs:array<vec2u>;
 @compute @workgroup_size(64) fn curve(@builtin(global_invocation_id) id:vec3u){
   let i=id.x;if(i+1u>=arrayLength(&pairs)){return;}
   let pair=pairs[i+1u]+vec2u(${start}u);
   let a=v[pair.x];let b=v[pair.y];let d=b.x.xyz-a.x.xyz;
   let na=vec3f(a.x.w,a.y.xy);let nb=vec3f(b.x.w,b.y.xy);
   let w=smoothstep(.35,.91,dot(na,nb));
   let avg=normalize(na+nb+vec3f(1e-10));
   let offset=(dot(nb,d)*nb-dot(na,d)*na)*.125;
   let pos=.5*(a.x.xyz+b.x.xyz)+w*offset*min(1.,.00016/max(1e-9,length(offset)));
   let axis=normalize(avg-.45*w*d*dot(avg,d)/max(dot(d,d),1e-10));
   let dest=pairs[0].x;
   v[dest+i]=Vertex(vec4f(pos,axis.x),vec4f(axis.yz,(a.y.zw+b.y.zw)*.5));
 }`})
 const curve=device.createComputePipeline({layout:'auto',compute:{module:detail,entryPoint:'curve'}})
 return {count:mask.length,levels,release(){for(const stage of extra){stage.ib.destroy();stage.links.destroy()}ib.destroy();links.destroy();amplitude.destroy()},
   rest(source){
     const result=new Uint8Array(mask.length*16),src=new Uint8Array(source.buffer),floats=new Float32Array(result.buffer)
     result.set(src.subarray(0,n*16))
     for(let i=0;i<edges.length;i+=2){
       const a=edges[i],b=edges[i+1],k=n+i/2
       for(let j=0;j<3;j++)floats[k*4+j]=(source[a*4+j]+source[b*4+j])*.5
       for(let j=12;j<16;j++)result[k*16+j]=(src[a*16+j]+src[b*16+j]+1)>>1
     }
     for(const {base,source,size} of extra)for(let i=0;i<size;i++){
       const a=source[i*2],b=source[i*2+1],k=base+i
       for(let j=0;j<3;j++)floats[4*k+j]=.5*(floats[4*a+j]+floats[4*b+j])
       for(let j=12;j<16;j++)result[16*k+j]=(result[16*a+j]+result[16*b+j]+1)>>1
     }
     return result
   },
   run(encoder,buffer,gain=0,level=1){
     device.queue.writeBuffer(amplitude,0,new Float32Array([gain,0,0,0]))
     group??=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer}},{binding:1,resource:{buffer:links}}]})
     const pass=encoder.beginComputePass();pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(n/64))
     second??=device.createBindGroup({layout:mid.getBindGroupLayout(0),entries:[{binding:2,resource:{buffer:amplitude}},{binding:0,resource:{buffer}},{binding:1,resource:{buffer:links}}]})
     pass.setPipeline(mid);pass.setBindGroup(0,second);pass.dispatchWorkgroups(Math.ceil((count-n)/64))
     for(const stage of extra)if(stage.level<=level){
       stage.group??=device.createBindGroup({layout:curve.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer}},{binding:1,resource:{buffer:stage.links}}]})
       pass.setPipeline(curve);pass.setBindGroup(0,stage.group);pass.dispatchWorkgroups(Math.ceil(stage.size/64))
     }
     pass.end()
     return levels[level]
   }}
}
