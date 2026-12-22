import {rig} from './rig.mjs'
const type={5126:Float32Array,5121:Uint8Array,5123:Uint16Array,5125:Uint32Array}
export function unpack(buffer){
 const n=new DataView(buffer).getUint32(12,true)
 const g=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,n)))
 const data=new Uint8Array(buffer,n+28)
 const view=(i,T=Uint8Array)=>{const a=g.bufferViews[i];return new T(buffer,n+28+a.byteOffset,a.byteLength/T.BYTES_PER_ELEMENT)}
 const read=i=>view(g.accessors[i].bufferView,type[g.accessors[i].componentType])
 const parts=g.meshes.map((m,i)=>{
   const p=m.primitives[0],a=p.attributes,mat=g.materials[i]
   const tex=mat.pbrMetallicRoughness.baseColorTexture.index
   const image=g.images[g.textures[tex].source].bufferView
   const pos=read(a.POSITION),normal=read(a.NORMAL),uv=read(a.TEXCOORD_0)
   const targets=[]
   for(const [j,t] of (p.targets||[]).entries()){
     for(const k of ['POSITION','NORMAL']){
       const s=g.accessors[t[k]].sparse
       if(s)targets.push({key:m.extras.targetNames[j],offset:k==='POSITION'?0:3,indices:view(s.indices.bufferView,Uint16Array),delta:view(s.values.bufferView,Float32Array)})
     }
   }
   const v=new Float32Array(pos.length/3*8)
   for(let j=0;j<v.length/8;j++){
     v.set(pos.subarray(j*3,j*3+3),j*8)
     v.set(normal.subarray(j*3,j*3+3),j*8+3)
     v.set(uv.subarray(j*2,j*2+2),j*8+6)
   }
   const skin=new Float32Array(v.length),joints=read(a.JOINTS_0),weights=read(a.WEIGHTS_0)
   for(let j=0;j<joints.length;j++){let off=(j>>2)*8+j%4;skin[off]=joints[j];skin[off+4]=weights[j]}
   return {name:m.name,v,live:v.slice(),skin,image,tex:view(image),targets,ind:read(p.indices),pos,uv,normal}
 })
 const r=rig(g)
 const boot=parts.find(p=>p.name==='Boots')
 r.sole=[]
 if(boot)for(let i=0;i<boot.v.length;i+=8){
   if(boot.v[i+1]<.058)r.sole.push([boot.v[i],boot.v[i+1],boot.v[i+2],16*boot.skin[i]])
 }
 return {g,data,parts,r}
}
export function deform(part,f){
 const {v,live,targets}=part
 if(!targets.length)return v
 live.set(v)
 for(const {key,indices,delta,offset} of targets){
   const w=f.get(key)
   if(!w)continue
   for(let j=0;j<indices.length;j++){
     const off=indices[j]*8+offset
     for(let k=0;k<3;k++)live[off+k]+=delta[3*j+k]*w
   }
 }
 return live
}
export function editor(model){
 const g=structuredClone(model.g),chunks=[model.data]
 let len=model.data.length
 function append(data,replace){
   const v=replace??g.bufferViews.length
   g.bufferViews[v]={buffer:0,byteOffset:len,byteLength:data.byteLength}
   chunks.push(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
   len+=data.byteLength
   if(len%4){chunks.push(new Uint8Array(4-len%4));len+=4-len%4}
   return v
 }
 function finish(){
   g.buffers[0].byteLength=len
   const text=new TextEncoder().encode(JSON.stringify(g)),n=(text.length+3)&~3
   const bytes=new Uint8Array(n+28+len)
   new Uint32Array(bytes.buffer,0,5).set([0x46546c67,2,bytes.length,n,0x4e4f534a])
   bytes.fill(32,20,20+n);bytes.set(text,20)
   new Uint32Array(bytes.buffer,n+20,2).set([len,0x004e4942])
   let offset=n+28
   for(const c of chunks){bytes.set(c,offset);offset+=c.length}
   return bytes
 }
 return {g,append,finish}
}
