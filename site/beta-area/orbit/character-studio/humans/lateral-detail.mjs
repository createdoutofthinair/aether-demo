// The pore texture already has a full mip chain. Its unused fourth channel
// holds broad tone variation and occasional follicles at a different scale.
// The periodic field is generated once and reused across Studio refits.
let field
export function skinToneTile(){
 if(field)return field
 const n=256,values=new Float32Array(n*n)
 let seed=1279919
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 function mark(x,y,r,ratio,amount){
   const b=r*ratio
   for(let j=Math.floor(y-2*b);j<=y+2*b;j++)for(let i=Math.floor(x-2*r);i<=x+2*r;i++){
     const d=((i-x)/r)**2+((j-y)/b)**2
     if(d<4)values[(i&255)+256*(j&255)]+=amount*(Math.exp(-d)-.0183156)
   }
 }
 for(let i=0;i<590;i++)mark(rand()*n,rand()*n,2+9*rand(),.72+.65*rand(),(rand()-.5)*.49)
 for(let i=0;i<2900;i++){
   const x=rand()*n,y=rand()*n,r=.39+1.12*rand()**3
   mark(x,y,r,.86+rand()*.63,-(.12+.68*rand()**3))
   if(i%11===0)mark(x+.82*r,y+.36*r,1.52*r,1.1,-.17)
 }
 const mean=values.reduce((a,b)=>a+b)/values.length
 field=Uint8ClampedArray.from(values,v=>127.5+155*(v-mean))
 return field
}

export const lateralShader=`
// Wrap the skin around the head in bind-space millimetres. Project the
// pore slopes into the tangent plane of the *animated* skin. Explicit
// gradients permit an early return on other materials and distant faces.
struct SideSkin { slope:vec3f, tint:vec3f, roughness:f32 }
fn sideSkin(rest:vec3f,n:vec3f,dx:vec3f,dy:vec3f,foot:f32)->SideSkin{
 let flat=SideSkin(vec3f(0.),vec3f(1.),0.);
 if(p.side.x<=0. || foot>.96 || p.actor.z<.5 || abs(rest.x)<35.){return flat;}
 let x=abs(rest.x);
 let side=smoothstep(35.,56.,x)*(1.-smoothstep(70.,86.,x))*
   smoothstep(-82.,-49.,rest.z)*(1.-smoothstep(2.,21.,rest.z))*
   smoothstep(-104.,-66.,rest.y)*(1.-smoothstep(42.,85.,rest.y));
 let eye=region(vec2f(x-37.,rest.y),vec2f(13.,10.))*smoothstep(-22.,4.,rest.z);
 let amount=side*(1.-.88*eye)*p.side.x*p.rim.w*(1.-smoothstep(.38,.96,foot));
 if(amount<.001){return flat;}
 let pt=vec2f(rest.z+76.,rest.x);
 let axis=normalize(pt);
 let tangent=vec3f(axis.x,0.,-axis.y);
 let u=76.*atan2(pt.y,pt.x);
 let warp=u*.147+rest.y*.084;
 let coord=vec2f(u+.62*sin(rest.y*.127),rest.y+1.57*sin(u*.072)+.49*sin(warp));
 let du=tangent*76./length(pt);
 let duv=vec2f(dot(dx,du),dx.y);
 let dvv=vec2f(dot(dy,du),dy.y);
 let rot=mat2x2f(.906,.423,-.423,.906);
 let period=vec2f(33.,38.);
 let fine=textureSampleGrad(detail,samp,coord/period,duv/period,dvv/period);
 let wide=textureSampleGrad(detail,samp,rot*coord/73.,rot*duv/73.,rot*dvv/73.);
 // Remove the DC offset of the two encoded height bands. The alpha tile
 // modulates their intensity in patches so the skin isn't evenly granular.
 let dc=vec3f(.0039,.0039,.18257);
 let a=fine.rgb*2.-vec3f(1.)-dc;
 let b=wide.rgb*2.-vec3f(1.)-dc;
 let blotch=wide.a-.5;
 let gain=amount*(1.-.82*blotch);
 let g=.152*a.xy+.076*(transpose(rot)*b.xy);
 let plane=mat3x3f(p.hx.xyz,p.hy.xyz,p.hz.xyz)*(tangent*g.x+vec3f(0.,g.y,0.));
 let slope=plane-n*dot(n,plane);
 let value=clamp(.325*a.z+.221*b.z,-.26,.15);
 let warmth=blotch+.33*(fine.a-.5);
 let tint=vec3f(1.)+gain*value*vec3f(.76,1.,1.02)+amount*warmth*vec3f(.22,.37,.45);
 return SideSkin(gain*slope,max(tint,vec3f(.23)),gain*clamp(-value*.22,-.04,.05));
}
`
