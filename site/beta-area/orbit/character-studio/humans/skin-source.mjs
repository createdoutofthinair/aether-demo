// Per-portrait material estimates in the head island of the template atlas.
// All controls use percentages. No fitted positions or source photos are changed.
export const sourceControls={
 textureMix:['Portrait texture',100],delight:['Remove lighting',64],sourceTone:['Pigment contrast',100],
 sourceLines:['Crease detail',85],sourceFine:['Fine detail',92],sourceNormal:['Normal strength',65],
 sourceHeight:['Displacement',40],sourceRough:['Roughness variation',70],sourceScatter:['Scatter variation',70]
}
export const sourceKeys=Object.keys(sourceControls)
export const sourceDefaults=Object.fromEntries(sourceKeys.map(k=>[k,sourceControls[k][1]/100]))
export const sourceValues=(state={})=>sourceKeys.map(k=>state[k]??sourceDefaults[k])
export const legacySource=[1,0,1,1,1,0,0,0,0]
const cache=new WeakMap()
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
// Sliding box passes approximate a Gaussian without a radius-dependent inner loop.
function blur(a,tmp,w,h,r){
 for(let y=0;y<h;y++){
   const k=y*w
   let sum=0
   for(let x=-r;x<=r;x++)sum+=a[k+clamp(x,0,w-1)]
   for(let x=0;x<w;x++){
     tmp[k+x]=sum/(2*r+1)
     sum+=a[k+Math.min(w-1,x+r+1)]-a[k+Math.max(0,x-r)]
   }
 }
 for(let x=0;x<w;x++){
   let sum=0
   for(let y=-r;y<=r;y++)sum+=tmp[x+w*clamp(y,0,h-1)]
   for(let y=0;y<h;y++){
     a[x+w*y]=sum/(2*r+1)
     sum+=tmp[x+w*Math.min(h-1,y+r+1)]-tmp[x+w*Math.max(0,y-r)]
   }
 }
}
export function portraitTone(image,part,eye){
 const {width:W,height:H,data}=image,{pos,uv}=part
 const patches=[[],[],[]]
 for(let j=0;j<pos.length/3;j++){
   const x=Math.abs(pos[3*j])*1000,y=(pos[3*j+1]-eye[1])*1000,z=(pos[3*j+2]-eye[2])*1000
   if(z< -18||uv[2*j]<.7||uv[2*j+1]>.78||!((x>21&&x<54&&y< -14&&y> -41)||(y>31&&y<52&&x<38)))continue
   const k=4*(Math.floor(uv[2*j]*W)+W*Math.floor(uv[2*j+1]*H))
   if(data[k+3]>230&&data[k]>data[k+2]&&data[k+1]>20)
     for(let c=0;c<3;c++)patches[c].push(data[k+c])
 }
 return patches.map((a,i)=>(a.sort((x,y)=>x-y)[a.length>>1]??[183,128,100][i])/255)
}
export function skinSource(image,part,eye){
 if(cache.has(image))return cache.get(image)
 const {width:W,height:H,data}=image
 const x0=Math.floor(W*.6875),y0=Math.floor(H*.375)
 const width=W-x0,height=Math.ceil(H*.8125)-y0,n=width*height
 const tone=portraitTone(image,part,eye)
 const baseLuma=255*(.25*tone[0]+.625*tone[1]+.125*tone[2])
 const luma=new Float32Array(n),tmp=new Float32Array(n)
 for(let y=0,j=0;y<height;y++)for(let x=0;x<width;x++,j++){
   const k=4*((y+y0)*W+x+x0)
   luma[j]=clamp(data[k]*.25+data[k+1]*.625+data[k+2]*.125,.48*baseLuma,1.52*baseLuma)
 }
 const blurred=(a,r)=>{const b=a.slice();for(let j=0;j<2;j++)blur(b,tmp,width,height,Math.max(1,Math.round(r*W/4096)));return b}
 const fine=blurred(luma,2),mid=blurred(fine,13),light=blurred(mid,42)
 const bands=new Uint8ClampedArray(n*4),surface=new Uint8ClampedArray(n*4)
 for(let j=0;j<n;j++){
   const k=4*j,f=luma[j]-fine[j],m=fine[j]-mid[j]
   const confidence=clamp(1-Math.abs(m)/42,0,1)*clamp(1-Math.abs(f)/25,0,1)
   bands[k]=light[j];bands[k+1]=128+3*m;bands[k+2]=128+5*f
   bands[k+3]=128+confidence*m*6
   const slope=(d)=>clamp((luma[j-d]-luma[j+d]||0)*.009,-.19,.19)*confidence
   surface[k]=128+500*slope(1);surface[k+1]=128+500*slope(width)
   surface[k+2]=128+confidence*(4*Math.abs(f)-2.5*m-5)
   const p=4*((y0+Math.floor(j/width))*W+x0+j%width)
   surface[k+3]=128+confidence*3*((data[p]-data[p+1])-(tone[0]-tone[1])*255)
 }
 const result={tone,bands:{width,height,data:bands},surface:{width,height,data:surface}}
 cache.set(image,result)
 return result
}

export const sourceShader=`
@group(0) @binding(12) var bandsMap:texture_2d<f32>;
@group(0) @binding(13) var responseMap:texture_2d<f32>;
fn faceUV(uv:vec2f)->vec2f{return (uv-vec2f(.6875,.375))/vec2f(.3125,.4375);}
fn skinZone(q:vec3f,uv:vec2f)->f32{
 let a=abs(q.xy);
 return smoothstep(.70,.735,uv.x)*(1.-smoothstep(.76,.80,uv.y))*smoothstep(-76.,-38.,q.z)*
   (1.-smoothstep(66.,82.,a.x))*(1.-smoothstep(77.,105.,q.y))*smoothstep(-125.,-100.,q.y);
}
fn reliefPosition(x:vec3f,n:vec3f,uv:vec2f,q:vec3f)->vec3f{
 if(p.eye.w!=0. || p.maps.z<=0. || p.source.x<=0. || p.base.w==0.){return x;}
 let area=skinZone(q,uv);
 if(area<=0.){return x;}
 let safe=smoothstep(12.,23.,length(vec2f(abs(q.x)-31.,q.y)))*
  smoothstep(13.,24.,length(vec2f(q.x*.54,q.y+68.)))*smoothstep(12.,24.,length(vec2f(q.x,q.y+40.)));
 let dims=textureDimensions(bandsMap,2);
 let ix=vec2i(clamp(faceUV(uv),vec2f(0.),vec2f(.9999))*vec2f(dims));
 let h=textureLoad(bandsMap,ix,2).a-128./255.;
 return x+n*(.00036*h*p.maps.z*p.source.x*area*safe);
}
// Match the side of the head to the portrait's measured pigmentation. Work
// in bind space so coverage doesn't shift with the view, pose or light.
fn portraitSideTone(col:vec3f,q:vec3f,uv:vec2f)->vec3f{
 if(p.actor.z<.5 || p.base.r<.01){return col;}
 let x=abs(q.x);
 // Wrap from the cheeks around the temples and under the jaw. Do not
 // terminate at the widest point of the head or at a UV island boundary.
 let wrap=smoothstep(26.,56.,x-0.48*q.z);
 let neck=smoothstep(78.,121.,-q.y)*(1.-smoothstep(-36.,12.,q.z));
 let head=smoothstep(-216.,-119.,q.y)*(1.-smoothstep(49.,91.,q.y))*smoothstep(-177.,-105.,q.z);
 let eye=1.-smoothstep(1.,1.68,length(vec2f((x-30.)/15.,(q.y-5.)/14.)));
 let area=max(wrap,neck)*head*(1.-eye*smoothstep(-36.,-6.,q.z));
 if(area<=0.){return col;}
 // Use the original albedo mip as a low-frequency estimate. Retain the
 // signed local residual so correcting exposure doesn't flatten stubble.
 let lod=max(0.,log2(f32(textureDimensions(img).x)/128.));
 let low=textureSampleLevel(img,samp,uv,lod).rgb;
 let weights=vec3f(.25,.625,.125);
 let value=dot(weights,low);
 let tone=dot(weights,p.base.rgb);
 let skin=smoothstep(.43,.88,value/max(.05,tone));
 // The lateral atlas lacks the vascular colour of the photographed cheek.
 let flush=smoothstep(-105.,-52.,q.y)*(1.-smoothstep(27.,67.,q.y));
 let pigmentGoal=p.base.rgb*mix(vec3f(.96,.926,.91),vec3f(.93,.88,.875),flush);
 // Limit exposure as a single scalar to avoid hue shifts when one channel clips.
 let delta=pigmentGoal-low;
 let exposure=dot(weights,delta);
 let correction=delta+vec3f(clamp(exposure,-.215,.025)-exposure);
 return clamp(col+area*skin*correction*.91,vec3f(.001),vec3f(1.));
}
struct SourceSkin{rgb:vec3f,normal:vec2f,rough:f32,scatter:f32,debug:vec3f}
fn sourceSkin(col:vec3f,uv:vec2f,q:vec3f,du:vec2f,dv:vec2f)->SourceSkin{
 let area=skinZone(q,uv)*p.base.w;
 if(area<=0.){return SourceSkin(portraitSideTone(col,q,uv),vec2f(0.),0.,1.,col);}
 let st=faceUV(uv);let scale=vec2f(3.2,2.285714);
 let b=textureSampleGrad(bandsMap,samp,st,du*scale,dv*scale);
 let m=textureSampleGrad(responseMap,samp,st,du*scale,dv*scale)-vec4f(128./255.);
 let weights=vec3f(.25,.625,.125);
 let a=vec2f(abs(q.x),q.y);
 let lips=region(a-vec2f(0.,-mix(71.,66.,p.actor.x)),vec2f(25.,9.));
 let socket=region(a-vec2f(31.,0.),vec2f(18.,10.));
 let cheek=region(a-vec2f(38.,-27.),vec2f(24.,20.));
 let protect=1.-sat(.84*lips+.65*socket);
 let baseLuma=dot(p.base.rgb,weights);
 let gain=exp2(clamp(log2(max(.05,baseLuma)/max(.05,b.x)),-.34,.34)*p.source.y*protect);
 let grain=(b.z-128./255.)*.2;
 let crease=(b.y-128./255.)/3.;
 let lipMask=1.-smoothstep(.48,1.05,length(vec2f(a.x/25.,(q.y+mix(71.,66.,p.actor.x))/10.)));
 let plainTone=p.base.rgb*(vec3f(1.)+cheek*vec3f(.028,-.02,-.018)-socket*.18)+lipMask*vec3f(.012,-.103,-.063);
 let low=col-vec3f(crease+grain);
 let corrected=mix(p.base.rgb,low*gain,p.source.z)+(p.source.w*crease+p.maps.x*grain)*gain;
 let blended=mix(col,clamp(mix(plainTone,corrected,p.source.x),vec3f(.01),vec3f(1.)),area);
 let strength=area*p.source.x*protect;
 let slope=m.xy*.51*p.maps.y*strength;
 let rough=m.z*.34*p.extra.x*strength;
 let scatter=1.+m.w*.86*p.extra.y*strength;
 var channelView=blended;
 if(p.extra.z==2.){channelView=vec3f(.5+slope*3.,1.);}
 if(p.extra.z==3.){channelView=vec3f(.51+rough*2.);}
 if(p.extra.z==4.){channelView=vec3f(.5+(b.w-128./255.)*strength*p.maps.z);}
 if(p.extra.z==5.){channelView=vec3f(scatter*.5);}
 if(p.extra.z==6.){channelView=vec3f(b.x);}
 return SourceSkin(portraitSideTone(blended,q,uv),slope,rough,scatter,channelView);
}
`
