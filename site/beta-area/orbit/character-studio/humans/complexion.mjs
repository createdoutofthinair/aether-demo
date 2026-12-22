// Fixed in the neutral head frame. Skin edits never change a portrait's seed.
export const skinControls={
 poreDensity:['Pore density',100],poreDepth:['Pore depth',85],poreVariation:['Irregularity',75],
 microLines:['Fine creases',65],melanin:['Pigmentation',55],oilFilm:['Oiliness',40],
 skinRelief:['Regional relief',100],vellus:['Peach fuzz',70],
 expressionLines:['Wrinkles',85],compression:['Compression',75]
}
export const skinKeys=Object.keys(skinControls)
export const skinDefaults=Object.fromEntries(skinKeys.map(k=>[k,skinControls[k][1]/100]))
export function skinUniforms(s=skinDefaults){const values=skinKeys.map(k=>s[k]??skinDefaults[k]);values.splice(7,0,0);return [...values,0]}
const cache=new WeakMap()
export function reliefTile(image){
 if(cache.has(image))return cache.get(image)
 const N=512,len=N*N,data=new Uint8ClampedArray(len*4)
 const folds=new Float32Array(len),spots=new Float32Array(len),holes=new Float32Array(len)
 let seed=1279
 for(let i=0;i<image.data.length;i+=1543)seed=Math.imul(seed^image.data[i],16777619)>>>0
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const at=(x,y)=>(x&511)+N*(y&511)
 // Tapered arcs, grouped along two crossing orientations. Wrap all marks.
 for(let i=0;i<1600;i++){
   const x=N*rand(),y=N*rand(),a=(rand()-.5)*1.1+(i%3?0:1.28)
   const c=Math.cos(a),s=Math.sin(a),bend=(rand()-.5)*7,L=5+rand()*22,w=.6+rand()*.65,g=.15+.85*rand()
   for(let j=-Math.ceil(L+4);j<=L+4;j++)for(let k=-Math.ceil(L+4);k<=L+4;k++){
     const u=((k-x%1)*c+(j-y%1)*s)/L
     if(Math.abs(u)>=1)continue
     const v=((j-y%1)*c-(k-x%1)*s-bend*u*u)/w
     if(Math.abs(v)<2.7)folds[at(Math.floor(x)+k,Math.floor(y)+j)]-=g*(1-u*u)**2*Math.exp(-v*v)
   }
 }
 for(let i=0;i<13000;i++){
   const x=rand()*N,y=rand()*N,pore=i<10500
   const r=pore?.65+rand()**2*1.25:1+rand()**3*16
   const gain=pore?.28+.72*rand():(rand()-.52)*.64
   for(let j=Math.floor(y-2*r);j<y+2*r;j++)for(let k=Math.floor(x-2*r);k<x+2*r;k++){
     const d=((k-x)**2+.84*(j-y)**2)/(r*r)
     if(d>4)continue
     const idx=at(k,j),v=gain*(Math.exp(-d)-.01832)
     if(pore)holes[idx]=Math.max(holes[idx],v)
     else spots[idx]+=v
   }
 }
 const mean=spots.reduce((a,b)=>a+b)/len
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
   const i=at(x,y)
   data[i*4]=128+109*(folds[at(x-1,y)]-folds[at(x+1,y)])
   data[i*4+1]=128+109*(folds[at(x,y-1)]-folds[at(x,y+1)])
   data[i*4+2]=255*holes[i]
   data[i*4+3]=128+180*(spots[i]-mean)
 }
 const tile={data,width:N,height:N}
 cache.set(image,tile)
 return tile
}

export const complexionShader=`
@group(0) @binding(9) var reliefMap:texture_2d<f32>;
struct Complexion { normal:vec3f, colour:vec3f, gloss:f32, rough:f32 }
fn complexion(q:vec3f,n:vec3f,dx:vec3f,dy:vec3f,foot:f32)->Complexion{
 let clear=Complexion(vec3f(0.),vec3f(1.),0.,0.);
 if(p.actor.z<.5 || foot>=.92 || p.material.z<=0. || p.rim.w<=0.){return clear;}
 let a=vec2f(abs(q.x),q.y);
 let face=smoothstep(-78.,-46.,q.z)*(1.-smoothstep(68.,82.,a.x))*(1.-smoothstep(76.,107.,abs(q.y)));
 let eye=region(a-vec2f(31.,0.),vec2f(17.,10.));
 let lip=region(a-vec2f(0.,-mix(71.,66.,p.actor.x)),vec2f(24.,10.));
 let nose=region(a-vec2f(0.,-29.),vec2f(14.,21.));
 let forehead=region(a-vec2f(0.,35.),vec2f(48.,27.));
 let cheek=region(a-vec2f(27.,-26.),vec2f(26.,20.));
 let lateral=smoothstep(35.,60.,a.x);
 let gain=face*p.material.z*p.rim.w*mix(1.,p.side.x,lateral)*(1.-smoothstep(.32,.92,foot))*(1.-sat(.95*eye+lip));
 if(gain<.001){return clear;}
 let axis=vec2f(q.z+84.,q.x);
 let t=normalize(vec3f(axis.x,0.,-axis.y));
 let du=t*84./length(axis);
 let uv=vec2f(84.*atan2(axis.y,axis.x),q.y);
 let sx=vec2f(dot(dx,du),dx.y)/48.;
 let sy=vec2f(dot(dy,du),dy.y)/48.;
 let broad=textureSampleGrad(reliefMap,samp,uv/113.,sx*.425,sy*.425);
 let warp=vec2f(sin(.14*q.y+.06*uv.x),sin(.11*uv.x-.08*q.y));
 let st=(uv+p.pores.z*warp)/48.;
 let cell=textureSampleGrad(reliefMap,samp,st,sx,sy);
 let variation=(broad.a-.5)*p.pores.z;
 let density=p.pores.x*(.68+.56*nose+.33*cheek+.2*forehead+.42*variation);
 let pore=max(0.,cell.b-max(0.,.43-.39*density))*min(1.45,density);
 let depth=gain*p.pores.y*(pore-.033*min(1.,density));
 let crease=(cell.rg-vec2f(128./255.))*p.pores.w*(.23+.39*forehead+.29*eye+.21*lateral);
 let stepUV=vec2f(1./512.,0.);
 let grad=vec2f(textureSampleGrad(reliefMap,samp,st+stepUV,sx,sy).b-textureSampleGrad(reliefMap,samp,st-stepUV,sx,sy).b,
                textureSampleGrad(reliefMap,samp,st+stepUV.yx,sx,sy).b-textureSampleGrad(reliefMap,samp,st-stepUV.yx,sx,sy).b);
 let slope=gain*(crease+.215*grad*p.pores.y*min(1.45,density));
 let world=mat3x3f(p.hx.xyz,p.hy.xyz,p.hz.xyz)*(t*slope.x+vec3f(0.,slope.y,0.));
 let tone=(cell.a-.5+.68*(broad.a-.5))*gain*p.material.x;
 let colour=vec3f(1.)+tone*vec3f(.245,.39,.45)-depth*vec3f(.28,.35,.36);
 let oil=gain*p.material.y*(.18+.82*nose+.56*forehead+.15*cheek+.32*variation);
 return Complexion(world-n*dot(n,world),clamp(colour,vec3f(.48),vec3f(1.35)),sat(oil),clamp(.055*depth-.115*oil+.055*tone,-.12,.1));
}
`
