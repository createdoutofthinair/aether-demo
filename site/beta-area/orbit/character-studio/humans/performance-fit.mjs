// Summary of the low-jaw smile frames in Face Cap's sample take.
// https://github.com/mrdoob/three.js/blob/dev/examples/models/gltf/facecap.glb
// Only aggregate ratios are used. No recording or reference mesh at runtime.
export const reference={smile:.737,jaw:.027,lift:.141,cheek:.361,squint:.09,dimple:.285,roll:.176,lower:.09}
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
export function measure(scores,baseline={}){
 const read=k=>clamp(((scores[k]||0)-(baseline[k]||0))/Math.max(.25,1-(baseline[k]||0)),0,1)
 const both=k=>(read(k+'Left')+read(k+'Right'))*.5
 return {smile:both('mouthSmile'),jaw:read('jawOpen'),lift:both('mouthUpperUp'),cheek:both('cheekSquint'),squint:both('eyeSquint'),dimple:both('mouthDimple'),roll:read('mouthRollLower'),lower:both('mouthLowerDown')}
}
export function fitSmile(samples){
 const good=samples.filter(s=>s&&s.jaw<.15&&s.smile>.4&&Object.keys(reference).every(k=>Number.isFinite(s[k])&&s[k]>=0&&s[k]<=1))
 if(good.length<5)return null
 const threshold=Math.min(.55,Math.max(...good.map(s=>s.smile))*.83)
 const selected=good.filter(s=>s.smile>=threshold)
 if(selected.length<5)return null
 const fit={}
 for(const k of Object.keys(reference)){
   const a=selected.map(s=>s[k]).sort((a,b)=>a-b),mid=a.length>>1
   fit[k]=.5*(a[mid]+a[(a.length-1)>>1])
 }
 return {fit,count:selected.length}
}
export function smilePose(p){
 return {'mouth-corner-puller':clamp(p.smile,.43,.79),'mouth-elevation':clamp(p.lift,.04,.32),'mouth-open':clamp(p.jaw,0,.13),'eye-slit':clamp(p.squint*.65,.015,.15)}
}
// Sparse delta fields in bind space. Positive X is the actor's left.
// Each pair is a sculpt and a coefficient, rather than a second full mesh.
export function sculpt(model,fit,seam){
 const v=model.parts[0].v,e=model.r.at['eye.L']
 const masks=Array.from({length:12},()=>[])
 const bell=(a,b)=>Math.max(0,1-a*a-b*b)**3
 for(let j=0;j<v.length;j+=8){
   const side=v[j]>0?0:1,sign=side?-1:1
   const x=Math.abs(v[j])*1000/fit.scale,y=(e[1]-v[j+1])*1000,z=(v[j+2]-e[2])*1000
   if(z< -6||y<9||y>seam+39||x>67)continue
   const d=y-seam,front=clamp((z-3)/16,0,1)
   function point(index,w,a,b,c){
     if(w>.001)masks[index*2+side].push(j,sign*a*w*.001,b*w*.001,c*w*.001)
   }
   // Lift towards the zygoma, then gather the tissue below the lower lid.
   point(0,bell((x-37)/26,(y-31)/21),.9,3.8,2.3)
   point(0,bell((x-34)/21,(y-16)/7),.2,1.35,.8)
   // Buccinator insertion and the adjacent cushion outside the corner.
   point(1,bell((x-29)/7,(d+4)/9)*front,.28,.8,-2.2)
   point(1,bell((x-34)/11,(d+8)/13)*front,.8,.72,1.75)
   // Roll the lower vermilion inward without displacing the lip seam.
   point(2,bell(x/26,(d-6)/5)*front,0,-1.15,-2.1)
   point(3,bell((x-10)/18,(d+4)/6)*front,.12,3.8,1.4)
   point(1,bell((x-23)/14,d/12)*front,-2.5,-1.15,.42)
   // Open vowel and downturn shapes. Leave the meeting point fixed.
   point(4,bell((x-24)/14,(d-2)/13)*front,-1.2,-1.1,1.45)
   point(5,bell((x-22)/15,(d-5)/16)*front,-1.7,-2.05,.85)
   point(5,bell(x/18,(d-15)/11)*front,0,2.1,1.65)
 }
 const deltas=masks.map(a=>new Float32Array(a))
 function weights(f){
   const values=new Float32Array(12)
   for(const [i,s] of ['left','right'].entries()){
     const smile=f.get('mouth-corner-puller-'+s),sad=f.get('mouth-depression-'+s)
     const ratio=smile/Math.max(.4,f.profile.smile),open=1-(f.seal||0)
     const amounts=[Math.min(.76,ratio*f.profile.cheek)*(f.cheek??1),Math.min(.6,ratio*f.profile.dimple),open*Math.min(.55,ratio*f.profile.roll),open*f.get('mouth-elevation-'+s),open*f.jaw*f.jaw,sad]
     for(let q=0;q<amounts.length;q++){
       values[q*2+i]=amounts[q]*(f.response??1)
     }
   }
   return values
 }
 function apply(live,f){
   const values=weights(f)
   for(let i=0;i<12;i++){
       const a=deltas[i],gain=values[i]
       if(!gain)continue
       for(let j=0;j<a.length;j+=4){
         const k=a[j];live[k]+=a[j+1]*gain;live[k+1]+=a[j+2]*gain;live[k+2]+=a[j+3]*gain
       }
   }
 }
 return {apply,deltas,weights}
}

// Add the same corrective channels to exported GLBs. Existing clips keep
// their original tracks with zeroes inserted for the additional targets.
export function bakeCorrectives(model,fit,g,append){
 const mesh=g.meshes[0],prim=mesh.primitives[0],n=mesh.weights.length
 const seam=fit.lip?1000*(model.r.at['eye.L'][1]-(model.parts[0].pos[fit.lip.a*3+1]+model.parts[0].pos[fit.lip.b*3+1])*.5):68
 const shapes=sculpt(model,fit,seam),count=model.parts[0].v.length/8
 const expanded=new Set()
 for(const anim of g.animations)for(const {sampler,target} of anim.channels){
   if(target.path!=='weights'||g.nodes[target.node].mesh!==0)continue
   const ref=anim.samplers[sampler]
   if(expanded.has(ref))continue
   expanded.add(ref)
   const acc=g.accessors[ref.output],view=g.bufferViews[acc.bufferView]
   if(acc.componentType!==5126||acc.count%n||view.byteStride||acc.sparse)throw Error('Unsupported source morph track')
   const src=new Float32Array(model.data.buffer,model.data.byteOffset+(view.byteOffset||0)+(acc.byteOffset||0),acc.count)
   const dest=new Float32Array(src.length/n*(n+12))
   for(let j=0;j<src.length/n;j++)dest.set(src.subarray(j*n,(j+1)*n),j*(n+12))
   ref.output=g.accessors.push({bufferView:append(dest),type:'SCALAR',componentType:5126,count:dest.length})-1
 }
 for(const [i,d] of shapes.deltas.entries()){
   const indices=[],values=[],min=[0,0,0],max=[0,0,0]
   for(let k=0;k<d.length;k+=4){
     const idx=d[k]/8
     if(indices.at(-1)!==idx){indices.push(idx);values.push(0,0,0)}
     for(let q=0;q<3;q++)if(q!==1||!fit.lip||idx!==fit.lip.a&&idx!==fit.lip.b)values[values.length-3+q]+=d[k+1+q]
   }
   if(!indices.length){indices.push(0);values.push(0,0,0)}
   const data=new Float32Array(values)
   data.forEach((v,j)=>{min[j%3]=Math.min(v,min[j%3]);max[j%3]=Math.max(v,max[j%3])})
   const sparse={count:indices.length,indices:{componentType:5123,bufferView:append(new Uint16Array(indices))},values:{bufferView:append(data)}}
   const POSITION=g.accessors.push({componentType:5126,type:'VEC3',count,min,max,sparse})-1
   const normal=normalDelta(model.parts[0],indices,data)
   const NORMAL=g.accessors.push({componentType:5126,type:'VEC3',count,sparse:{count:normal.ids.length,indices:{componentType:5123,bufferView:append(normal.ids)},values:{bufferView:append(normal.delta)}}})-1
   prim.targets.push({POSITION,NORMAL});mesh.weights.push(0)
   mesh.extras.targetNames.push('corrective-'+['cheek','dimple','roll','lift','vowel','downturn'][i>>1]+(i%2?'-right':'-left'))
 }
 for(const node of g.nodes)if(node.mesh===0&&node.weights)node.weights.push(...new Array(12).fill(0))
 return shapes.weights
}
function normalDelta({pos,ind},indices,values){
 const moved=pos.slice()
 indices.forEach((v,j)=>{for(let k=0;k<3;k++)moved[3*v+k]+=values[3*j+k]})
 function normals(v){
   const sum=new Float32Array(v.length)
   for(let j=0;j<ind.length;j+=3){
     const a=3*ind[j],b=3*ind[j+1],c=3*ind[j+2]
     const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2],u=v[c]-v[a],w=v[c+1]-v[a+1],h=v[c+2]-v[a+2]
     for(let q=j;q<j+3;q++){
       const k=3*ind[q]
       sum[k]+=y*h-z*w;sum[k+1]+=z*u-x*h;sum[k+2]+=x*w-y*u
     }
   }
   for(let j=0;j<sum.length;j+=3){
     const len=Math.hypot(sum[j],sum[j+1],sum[j+2])||1
     for(let k=0;k<3;k++)sum[j+k]/=len
   }
   return sum
 }
 const a=normals(pos),b=normals(moved),ids=[],delta=[]
 for(let j=0;j<a.length;j+=3)if(a[j]!==b[j]||a[j+1]!==b[j+1]||a[j+2]!==b[j+2]){
   ids.push(j/3);delta.push(b[j]-a[j],b[j+1]-a[j+1],b[j+2]-a[j+2])
 }
 if(!ids.length){ids.push(0);delta.push(0,0,0)}
 return {ids:new Uint16Array(ids),delta:new Float32Array(delta)}
}
