// Rest coordinates are millimetres from the midpoint of the eye joints.
// Pore normals are periodic, fixed in UV space and mip filtered by the renderer.
export function poreTile(){
 const n=256,h=new Float32Array(n*n),data=new Uint8Array(n*n*4)
 let seed=2177
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 const ix=(x,y)=>(x&255)+256*(y&255)
 for(let i=0;i<6800;i++){
   const x=random()*n,y=random()*n,r=.45+.94*random(),q=.25+.9*random()
   for(let j=(y|0)-3;j<=(y|0)+3;j++)for(let k=(x|0)-3;k<=(x|0)+3;k++){
     const d=((k-x)**2+(j-y)**2*1.17)/(r*r)
     h[ix(k,j)]+=q*(.24*Math.exp(-d*.49)-1.12*Math.exp(-d*1.7))
   }
 }
 const byte=x=>Math.round(Math.min(255,Math.max(0,x)))
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const j=ix(x,y),u=h[ix(x-1,y)]-h[ix(x+1,y)],v=h[ix(x,y-1)]-h[ix(x,y+1)]
   data.set([byte(128+118*u),byte(128+118*v),byte(154+95*h[j]+33*(random()-.5)),255],j*4)
 }
 return {data,width:n,height:n}
}

export const surfaceShader=`
fn sat(x:f32)->f32{return clamp(x,0.,1.);}
fn region(x:vec2f,extent:vec2f)->f32{
 let d=x/extent;return exp(-dot(d,d));
}
fn fiberHash(x:f32)->f32{
 let q=fract(x*.1031);let a=q*(q+33.33);return fract((a+a)*a);
}
fn fiberNoise(k:f32)->f32{
 let f=fract(k);return mix(fiberHash(floor(k)),fiberHash(floor(k)+1.),f*f*(3.-2.*f));
}
// Polar fibres are periodic across the atan2 seam. Suppress subpixel strands
// when the character is seen from farther away.
fn irisStrand(angle:f32,count:f32)->f32{
 let k=fract(angle*.15915494)*count;
 let t=fract(k);
 let j=floor(k);
 return mix(fiberHash(j),fiberHash(select(j+1.,0.,j+1.>=count)),t*t*(3.-2.*t));
}
// The measured centre of each lid already includes opening and vertical
// shift. Only add the corner-relative portion of the fitted lid field.
fn lidCurve(x:f32)->vec2f{
 let corner=smoothstep(1.,14.,abs(x));
 let offset=1.85*p.lids.z*tanh(x/8.)+(.98*p.lids.w-2.5*p.lids.y)*corner;
 return vec2f(offset)+vec2f(-1.08,1.08)*p.lids.x*corner;
}
// Pigment at the lash roots follows the lid through the original blink
// and squint morphs. Coordinates are in millimetres on the bind mesh.
fn portraitLid(rest:vec3f)->vec3f{
 let mira=p.actor.x;
 let x=abs(rest.x)-mix(32.,31.,mira);
 let corner=1.-smoothstep(10.,15.4,abs(x));
 let strength=corner*smoothstep(7.,13.,rest.z)*(1.-smoothstep(20.,23.,rest.z));
 let bind=select(p.bindMargins.zw,p.bindMargins.xy,rest.x>0.);
 let change=(bind-vec2f(mix(2.47,4.09,mira),mix(-6.56,-6.08,mira)))*p.fit.x+lidCurve(x);
 let upper=mix(1.86,3.8,mira)+mix(.116,.025,mira)*x-.023*x*x+change.x;
 let lower=mix(-6.,-5.56,mira)-mix(.044,-.035,mira)*x+.013*x*x+change.y;
 let lash=exp(-pow(abs(rest.y-upper-.16)*1.12,2.));
 let crease=exp(-pow(abs(rest.y-upper-3.74-.015*x*x*p.fit.x)*.82,2.));
 let waterline=exp(-pow(abs(rest.y-lower+.28)*.78,2.));
 let dark=vec3f(.83,.9,.91)*mix(.77,.96,mira)*lash+vec3f(.24,.33,.31)*crease*(1.+.54*p.fit.x);
 return max(vec3f(.06),vec3f(1.)-strength*(dark+vec3f(.32,.54,.48)*waterline*(1.-.56*p.fit.x)));
}
fn portraitEye(rest:vec3f,view:vec3f,key:vec3f,visibility:f32,footprint:f32)->vec3f{
 let mira=p.actor.x;
 let side=sign(rest.x);
 let local=rest.xy-vec2f(side*mix(31.87,30.36,mira),mix(-1.82,-.52,mira));
 let eye=mat3x3f(select(p.rx.xyz,p.lx.xyz,side>0.),select(p.ry.xyz,p.ly.xyz,side>0.),select(p.rz.xyz,p.lz.xyz,side>0.));
 let head=mat3x3f(p.hx.xyz,p.hy.xyz,p.hz.xyz);
 // The tear film follows the lids in head space, independently of eye motion.
 let pivot=vec3f(side*p.actor.w,0.,0.);
 let rel=(transpose(head)*(eye*(rest-pivot))+pivot).xy;
 let margin=select(p.margins.zw,p.margins.xy,side>0.);
 let x=abs(rel.x)-mix(32.,30.,mira);
 let curve=lidCurve(x);
 let upper=margin.x-.020*x*x+.062*x-rel.y+curve.x;
 let lower=rel.y-(margin.y+.0125*x*x-.045*x)-curve.y;
 let aperture=(1.-sat(p.actor.y))*smoothstep(-.4,.95,upper);
 let lid=(.26+.74*smoothstep(-.4,5.1,upper))*
   mix(.49+.51*smoothstep(-.5,1.9,lower),.80+.20*smoothstep(-.6,2.,lower),p.fit.x);
 let corner=smoothstep(6.6,13.7,abs(x));
 // Refract from the convex cornea to the iris plane in local millimetres.
 let globe=normalize(vec3f(local,max(rest.z-1.6,2.)));
 let cornea=normalize(vec3f(local,max(rest.z-9.6,1.)));
 let n=normalize(mix(cornea,globe,smoothstep(5.,7.7,length(local))));
 let v=transpose(eye)*view;
 let incident=refract(-v,n,.738);
 let xy=local+incident.xy*(max(0.,rest.z-14.9)/max(.37,-incident.z));
 let r=length(xy);
 let angle=atan2(xy.y,xy.x+.00001)+side*1.17;
 let aa=clamp(.48*footprint,.046,.73);
 let pupil=mix(1.48,1.42,mira)+.97*p.features.x;
 let radius=mix(5.71,5.81,mira)+.88*p.features.y;
 let t=sat((r-pupil)/(radius-pupil));
 let wave=angle+.032*sin(9.*angle+2.7*t)+.014*sin(21.*angle-4.*t);
 let branches=irisStrand(wave,59.);
 let fibres=irisStrand(wave+.018*sin(19.*angle+3.*t),164.);
 let fine=(irisStrand(angle+.024*branches+.01*sin(4.*t+7.*angle),321.)-.5)*(1.-smoothstep(.056,.24,footprint));
 let edge=pupil+1.06+.62*branches+.25*sin(7.*angle);
 let arc=exp(-pow(abs(r-edge)*3.,2.));
 let striae=.39*(branches-.5)+.64*(fibres-.5)+fine*.64;
 let fleck=(irisStrand(wave+.009*sin(t*9.),37.)-.5)*.51;
 let lightness=.96+striae*(1.-smoothstep(.16,.68,footprint))+.18*arc+
   p.fit.x*((.30-t)*.29+fleck*(1.-smoothstep(.32,.94,footprint)));
 // Grey-green with an amber centre for Rowan. Hazel-brown for Mira.
 var pigment=mix(vec3f(.132,.154,.139),vec3f(.155,.083,.036),mira);
 var amber=mix(vec3f(.124,.075,.033),vec3f(.107,.043,.012),mira);
 // Tint only the refracted iris. Keep the original fibre contrast,
 // pupillary border, sclera, wet reflections and eyelid occlusion.
 if(p.pigment.w>0.){
   pigment=mix(pigment,p.pigment.rgb,p.pigment.w);
   amber=mix(amber,p.pigment.rgb*vec3f(.91,.76,.66),p.pigment.w);
 }
 let pigmentMix=smoothstep(edge-.8,edge+.52,r);
 let limbus=smoothstep(radius-1.14-aa,radius-.16+aa,r);
 var iris=mix(amber,pigment,pigmentMix)*lightness*(1.-.77*limbus);
 let detailGain=p.wet.z*(1.-smoothstep(.15,.55,footprint));
 let furrow=sin(93.*t+2.6*sin(8.*angle)+.9*sin(17.*angle));
 let crypt=irisStrand(angle+.047*sin(angle*11.+5.*t),83.);
 let breakup=(crypt-.5)*(.5+.5*cos(t*22.+7.*angle));
 let textureGain=(.23*arc+.61*breakup+.3*(fibres-.5)+.086*furrow*smoothstep(.55,.9,t));
 iris*=max(.15,1.+detailGain*(p.eyes.x*textureGain+.22-.64*p.eyes.y*limbus));
 iris+=vec3f(.025,.013,.004)*detailGain*p.eyes.x*arc*sat(crypt);
 iris=mix(vec3f(.002,.003,.004),iris,smoothstep(pupil-aa,pupil+aa,r));
 // Delicate episcleral vessels become visible only near the canthi.
 let vein=sin(5.*local.y+.83*sin(1.44*local.x)+1.4*sin(local.x*.72+2.1*local.y));
 let vessel=pow(sat(vein),15.)*(1.-smoothstep(.08,.38,footprint));
 let sclera=vec3f(.624,.503,.450)*mix(vec3f(1.),vec3f(.85,.54,.52),corner);
 let contact=smoothstep(0.,2.8,min(upper,lower));
 let edgeTint=mix(vec3f(.67,.65,.71),vec3f(.53,.32,.29),smoothstep(6.,14.,abs(x)));
 let white=(sclera-vec3f(.025,.096,.081)*vessel*smoothstep(5.2,12.,abs(x)))*
   mix(vec3f(1.),edgeTint*(.90+.24*contact),p.fit.x);
 let border=smoothstep(radius-.13-aa,radius+.18+aa,r);
 let cap=abs(fract(.46*local.y+.22*sin(.79*local.x+local.y)+.11*sin(1.7*local.x-.38*local.y))-.5);
 let branch=(1.-smoothstep(.002,.021+.09*footprint,cap))*corner*detailGain;
 let stroma=white*vec3f(.96,1.055,1.14)*(.49+.54*p.eyes.z)-p.eyes.w*vec3f(.011,.068,.059)*branch;
 var color=mix(iris,mix(white,max(vec3f(.035),stroma),p.wet.z),border);
 let L=transpose(eye)*key;
 let crescent=region(xy-vec2f(-1.,-3.68),vec2f(4.5,1.98))*(1.-border);
 color*=lid*(vec3f(.383,.386,.402)+p.keyColor.xyz*(.14+.48*sat(dot(globe,L)))*visibility+crescent*.37);
 // Let the lid shade the upper iris. The off-axis focus of light on the
 // iris moves opposite the key, around the pupil, away from the sclera.
 let ringLight=region(xy+normalize(L.xy+vec2f(.001,.002))*4.,vec2f(3.8,2.25));
 let irisShade=.60+.37*smoothstep(.35,5.,upper)+.61*ringLight*smoothstep(pupil,radius,r);
 color*=mix(1.,irisShade,p.fit.x*(1.-border));
 // Contact shadow from the tarsal plate, and light falloff around
 // the sphere. Keep tear-film and corneal reflections independent.
 let hood=1.-smoothstep(.2,4.6,upper);
 let roll=1.-sat(dot(globe,v));
 let shade=mix(.96-.24*hood,.86-.23*hood-.38*roll,border);
 color*=mix(1.,shade,p.fit.x);
 // Warm light from the inner lid and a fine lash shadow below the upper margin.
 let shadowReach=upper-.26*sin(2.4*x+upper*.6);
 color*=mix(vec3f(.52,.38,.35),vec3f(1.),smoothstep(-.4,1.48+aa,shadowReach));
 color+=vec3f(.09,.025,.02)*smoothstep(8.,13.,-x)*aperture;
 // A split softbox and a broad environment reflection on the wet surface.
 // Evaluate the reflections in world space so they move across the iris.
 let ray=reflect(-view,eye*n);
 let source=normalize(vec3f(key.x*(.20+.19*p.fit.x)-.111*p.fit.x,key.y*.41+.117*p.fit.x,max(.82,key.z)));
 let axis=normalize(cross(vec3f(0.,1.,0.),source));
 let lightUV=vec2f(dot(ray,axis),dot(ray,cross(source,axis)));
 let falloff=clamp(footprint*.15,.014,.17);
 let card=abs(lightUV-vec2f(.19*sign(lightUV.x),.014*sign(lightUV.x)))-vec2f(.136,.102)*(1.-.18*p.fit.x);
 let rim=length(max(card,vec2f(0.)))+min(max(card.x,card.y),0.);
 let oldBox=1.-smoothstep(-.005-falloff,.017+falloff,rim);
 let radial=length(lightUV*vec2f(1.,1.24));
 let softBox=1.-smoothstep(.037-falloff*.23,.158+falloff,radial);
 let reflection=mix(oldBox,softBox,p.fit.x)*sat(dot(ray,source));
 let streaks=sin(44.*lightUV.x+2.6*sin(lightUV.y*8.))+.55*cos(95.*lightUV.x+lightUV.y*4.);
 let bands=.72+.3*streaks*(1.-smoothstep(.1,.45,footprint));
 let reflectedFill=normalize(vec3f(.44,.16,.91)+.12*key);
 let glint=pow(sat(dot(ray,source)),10.)*.036*(1.-.97*p.fit.x)+reflection*bands*1.04+
   .34*p.fit.x*pow(sat(dot(ray,reflectedFill)),190.);
 let tear=exp(-pow(abs(lower-.43)/(.155+.77*aa),2.))*(1.-.41*corner);
 let fresnel=.022+.22*pow(1.-sat(dot(v,n)),5.);
 let windowUV=abs(lightUV+vec2f(.01,.0));
 let window=(1.-smoothstep(.115,.151+falloff,windowUV.x))*(1.-smoothstep(.06,.099+falloff,windowUV.y));
 let panes=window*smoothstep(.006,.022,abs(lightUV.x+.039))*sat(dot(ray,source));
 let glints=mix(glint,(.48*glint+.72*panes+.024*pow(sat(dot(ray,source)),14.))*p.wet.x,p.wet.z);
 color+=vec3f(.71,.84,1.)*glints*(.62+.38*visibility)*aperture;
 color+=vec3f(.66,.79,.92)*smoothstep(-.1,.48,ray.y)*fresnel*lid;
 color+=vec3f(.68,.75,.80)*tear*(.11+.4*pow(sat(cos(.51*x+.5)),8.))*aperture*(1.-.41*p.fit.x)*mix(1.,p.wet.y,p.wet.z);
 let water=exp(-pow(abs(lower-.21-.08*sin(.63*x))/(.092+.5*aa),2.));
 color+=p.wet.z*p.wet.y*aperture*water*vec3f(.19,.19,.175)*(.2+.8*pow(sat(cos(.75*x-1.)),6.));
 return color;
}
fn eyeSurface(rest:vec3f,view:vec3f,key:vec3f,visibility:f32,footprint:f32)->vec3f{
 let mira=p.actor.x;
 let side=sign(rest.x);
 let irisCenter=vec2f(side*mix(31.87,30.36,mira),mix(-1.82,-.52,mira));
 let surface=rest.xy-irisCenter;
 let rotation=mat3x3f(select(p.rx.xyz,p.lx.xyz,side>0.),select(p.ry.xyz,p.ly.xyz,side>0.),select(p.rz.xyz,p.lz.xyz,side>0.));
 // Corneal bulge and a flatter sclera. Trace a refracted ray into the iris plane.
 let globe=normalize(vec3f(surface,max(rest.z-1.6,2.)));
 let cornea=normalize(vec3f(surface,max(rest.z-9.4,1.)));
 let n=normalize(mix(cornea,globe,smoothstep(4.5,7.6,length(surface))));
 let v=transpose(rotation)*view;
 let incident=refract(-v,n,.738);
 let xy=surface+incident.xy*(max(0.,rest.z-14.9)/max(.37,-incident.z));
 let pupil=mix(2.27,2.13,mira);
 let iris=6.04;
 let radius=length(xy);
 let a=atan2(xy.y,xy.x);
 let u=clamp((radius-pupil)/(iris-pupil),0.,1.);
 let f=a+.025*sin(8.*a+7.*u)+.018*sin(19.*a-4.*u);
 let broad=fiberNoise(f*14.);
 let wisps=fiberNoise(f*48.+.47*sin(11.*u+8.*a));
 let detail=(fiberNoise(a*105.+1.8*wisps)-.5)*(1.-smoothstep(.09,.39,footprint));
 let edge=pupil+.92+.59*wisps+.21*sin(a*13.);
 let arc=exp(-pow(abs(radius-edge)*3.,2.));
 let rays=.36+.55*wisps+.52*broad+.55*detail+.24*arc;
 let ring=1.-.77*smoothstep(iris-1.01,iris-.04,radius);
 let pigment=mix(vec3f(.075,.139,.145),vec3f(.124,.049,.015),mira);
 var color=mix(pigment,vec3f(.16,.095,.034),.57*(1.-smoothstep(pupil,edge+.3,radius)));
 color*=rays*ring*(.97+.052*sin(49.*radius+wisps*4.));
 color=mix(vec3f(.003,.004,.006),color,smoothstep(pupil-.09,pupil+.11,radius));
 let white=vec3f(.56,.526,.49)*mix(vec3f(1.),vec3f(.89,.68,.67),smoothstep(8.,14.,length(surface)));
 let capillary=pow(max(0.,sin(7.*surface.y+sin(surface.x*1.8)+sin(surface.x*.9+4.*surface.y))),14.)*smoothstep(7.,15.,length(surface));
 color=mix(color,white-vec3f(.02,.07,.063)*capillary,smoothstep(iris-.17,iris+.19,radius));
 let L=transpose(rotation)*key;
 // The upper lid occludes the light and the lower iris returns a small caustic.
 let head=mat3x3f(p.hx.xyz,p.hy.xyz,p.hz.xyz);
 let pivot=vec3f(side*30.5,0.,0.);
 let rel=(transpose(head)*(rotation*(rest-pivot))+pivot).xy;
 let margin=select(p.margins.zw,p.margins.xy,side>0.);
 let x=abs(rel.x)-mix(32.,30.,mira);
 let outer=x*x;
 let upper=margin.x-.020*outer+.062*x-rel.y;
 let lower=rel.y-(margin.y+.0125*outer-.045*x);
 let tear=exp(-pow(abs(lower-.21)*4.7,2.))*(1.-smoothstep(8.,13.,abs(x)));
 let lid=(.20+.80*smoothstep(-.4,5.3,upper))*(.50+.50*smoothstep(-.4,1.7,lower));
 let corner=smoothstep(7.5,14.,abs(x));
 let under=region(surface-vec2f(1.,-3.7),vec2f(4.5,1.9))*(1.-smoothstep(5.2,6.3,radius));
 color*=lid*(vec3f(.31,.34,.41)+p.keyColor.xyz*(.15+.38*sat(dot(globe,L)))*visibility+under*.41);
 color*=mix(vec3f(1.),vec3f(.72,.46,.43),corner);
 let r=reflect(-view,rotation*n);
 let fresnel=.025+.27*pow(1.-sat(dot(v,n)),5.);
 let sky=smoothstep(-.05,.44,r.y);
 // Rectangular studio key reflection with a smaller, cooler fill reflection.
 let source=normalize(vec3f(key.x*.78,key.y*.41,max(.72,key.z)));
 let right=normalize(cross(vec3f(0.,1.,0.),source));
 let up=cross(source,right);
 let box=vec2f(dot(r,right),dot(r,up));
 let width=.039+min(.12,footprint*.16);
 let spot=(1.-smoothstep(.035,.035+width,abs(box.x)))*(1.-smoothstep(.049,.049+width,abs(box.y)))*sat(dot(r,source));
 let softbox=pow(max(0.,dot(r,source)),52.)*.096+spot*2.15;
 let fillBox=pow(max(0.,dot(r,normalize(vec3f(.69,.17,.91)))),410.)*.65;
 color+=(softbox*p.keyColor.xyz+vec3f(.75,.90,1.)*fillBox)*(.52+.48*visibility)*smoothstep(-.42,1.12,upper);
 color+=vec3f(.60,.78,1.)*sky*fresnel*lid*(.72+.48*smoothstep(-.4,.4,r.x));
 color+=vec3f(.74,.82,.86)*tear*(.11+.42*pow(max(0.,cos(.38*x+.81)),6.));
 return color;
}
// Short strands fixed to the rest mesh. Retain the averaged follicle tone
// when the hair width falls below a pixel, then fade out individual strokes.
fn whiskers(rest:vec3f,footprint:f32)->f32{
 let axis=vec2f(rest.x+.16*sign(rest.x)*rest.y,rest.y+.26*rest.z);
 let uv=axis*vec2f(1.37,.91);
 let id=floor(uv);
 let seed=id.x+id.y*397.;
 let q=fract(uv)-.5-(vec2f(fiberHash(seed),fiberHash(seed+44.))-.5)*vec2f(.64,.32);
 let x=q.x+q.y*.5*(fiberHash(seed+72.)-.5);
 let shape=region(vec2f(x,q.y),vec2f(.105+footprint*.18,.35));
 let amount=shape*(.25+.75*fiberHash(seed+17.))*.105/(.105+footprint*.18);
 return mix(amount,.067,smoothstep(.25,.68,footprint));
}

// Shared by the classic and subsurface skin paths. RGB multiplies
// diffuse colour. Alpha scales just the surface reflection.
fn portraitTint(rest:vec3f,footprint:f32,red:f32,front:f32,nose:f32)->vec4f{
 if(all(p.finish.yzw==vec3f(0.))){return vec4f(1.);}
 let a=vec2f(abs(rest.x),rest.y);
 var color=vec3f(1.);
 let lipDist=a.y+p.fit.y;
 let height=select(8.6+3.45*p.fit.w,7.35+3.3*p.fit.z,lipDist>0.);
 let lipArea=region(vec2f(a.x,lipDist),vec2f(21.,max(3.,height)))*smoothstep(15.,26.,rest.z);
 if(p.finish.y!=0. && lipArea>.001){
   // Preserve the vermilion border and prevent a second painted lip seam.
   let tint=p.finish.y*sat(lipArea*1.53)*smoothstep(.18,.50,red);
   color*=exp2(-tint*vec3f(.24,.56,.30));
 }
 if(p.finish.z!=0. && front>.001 && a.y< -42.){
   let jaw=smoothstep(56.,84.,-a.y+min(18.,a.x*.37))*(1.-smoothstep(28.,45.,abs(lipDist)));
   let moustache=region(vec2f(a.x,lipDist-11.),vec2f(19.,5.));
   let mask=front*sat(jaw+moustache)*(1.-sat(2.4*lipArea))*(1.-sat(nose*1.55));
   let amount=p.finish.z*mask;
   if(amount>0.){
     let h=whiskers(rest,footprint);
     color*=mix(vec3f(1.),vec3f(.72,.81,.89)*(1.-sat(h*1.56)),amount);
   }else{color*=1.-.32*amount;}
 }
 return vec4f(color,max(.08,1.+.84*p.finish.w*front-.44*p.finish.y*lipArea));
}
fn skinSurface(base:vec3f,coord:vec3f,n0:vec3f,n:vec3f,view:vec3f,key:vec3f,rim:vec3f,shadow:f32,oil:f32,footprint:f32,red:f32)->vec3f{
 let pos=vec2f(abs(coord.x),coord.y);
 let face=smoothstep(-65.,3.,coord.z)*(1.-smoothstep(95.,152.,abs(coord.y)));
 let cheek=region(pos-vec2f(39.,-31.),vec2f(22.,20.))*face;
 let nose=region(pos-vec2f(0.,-33.),vec2f(14.,21.))*face;
 let brow=region(pos-vec2f(0.,29.),vec2f(48.,23.))*face;
 let socket=region(pos-vec2f(31.,1.5),vec2f(18.,8.))*face;
 let lipY=mix(71.3,65.8,p.actor.x);
 let mouth=region(pos-vec2f(0.,-lipY),vec2f(24.,7.5))*face;
 let lip=sat((base.r-base.g-.108)*6.)*mouth;
 let ear=smoothstep(63.,78.,pos.x)*region(coord.yz-vec2f(-22.,-62.),vec2f(35.,38.));
 let thin=ear+.68*region(pos-vec2f(12.,-47.),vec2f(7.,6.))*face;
 let wet=sat(.53*nose+.38*brow+.46*socket+1.6*lip);
 let facing=sat(dot(n,view));
 let l=dot(n0,key);
 let h=normalize(key+view);
 let nl=dot(n,key);
 // RGB-dependent diffuse wrap, soft shadow terminator and thin tissue transmission.
 let wrap=vec3f(.49,.29,.21);
 let soft=max(vec3f(0.),(vec3f(l)+wrap)/(vec3f(1.)+wrap));
 let lit=mix(soft,vec3f(max(0.,nl)),.24);
 let attenuation=mix(vec3f(.38,.255,.21),vec3f(1.),shadow);
 let bounce=mix(vec3f(.24,.189,.176),vec3f(.36,.443,.57),sat(.52+.48*n0.y));
 let edge=sat(dot(n0,rim));
 let flush=.47*cheek+.31*nose+.35*ear;
 var diffuse=base*vec3f(1.02,.985,.99)*mix(vec3f(1.),vec3f(1.11,.86,.81),flush);
 diffuse*=mix(vec3f(1.),vec3f(.86,.61,.66),lip);
 let ao=1.-socket*.31;
 var color=diffuse*(bounce*ao+p.keyColor.xyz*lit*1.19*attenuation+vec3f(.28,.61,.86)*edge*.78);
 let adjustment=portraitTint(coord,footprint,red,face,nose);
 let trough=region(pos-vec2f(31.,-10.),vec2f(17.,8.5))*smoothstep(-12.,9.,coord.z);
 color*=adjustment.rgb*(1.+p.finish.x*trough*.65);
 let transmission=thin*(sat(dot(-key,n0))*.59+sat(dot(-rim,n0))*.26);
 color+=vec3f(.32,.048,.022)*transmission;
 // Oil film over the broader skin reflection, with fine normals stable under motion.
 let halfAngle=sat(dot(n,h));
 let smoothN=sat(dot(n0,h));
 let primary=pow(halfAngle,mix(61.,148.,wet))*(.035+.084*wet)*(.78+.36*oil);
 let broad=pow(smoothN,17.)*(.032+.014*cheek);
 color+=p.keyColor.xyz*(primary+broad)*smoothstep(-.15,.42,nl)*shadow*adjustment.w;
 let fresnel=pow(1.-facing,3.);
 color+=vec3f(.30,.52,.78)*edge*fresnel*.39;
 color+=vec3f(1.,.72,.51)*pow(1.-facing,4.)*max(0.,l)*.15;
 return color;
}
fn hairSurface(base:vec3f,n:vec3f,axis:vec3f,view:vec3f,key:vec3f,rim:vec3f,shadow:f32,coverage:f32)->vec3f{
 let h=normalize(view+key);
 let longitudinal=dot(axis,h);
 let variance=(base.r-.078)*.6;
 let first=longitudinal+.085+variance;
 let second=longitudinal-.17+variance;
 let sheen=exp(-first*first*96.);
 let scatter=exp(-second*second*39.);
 let f=sat(dot(n,key)*.72+.28);
 let edge=sat(dot(n,rim));
 let glow=1.-sat(abs(dot(n,view)));
 let tint=base/(base.r+.052);
 let light=vec3f(.26,.26,.30)+p.keyColor.xyz*f*(.17+.84*shadow)+vec3f(.23,.44,.68)*edge;
 var color=base*light;
 let highlight=(vec3f(.78,.86,1.)*sheen*.065+tint*scatter*.128);
 color+=highlight*(f*.83+.17)*(.22+.78*shadow)*coverage;
 let back=dot(axis,normalize(view+rim));
 let transmitted=pow(1.-sat(dot(n,view)),2.)*sat(-dot(key,view));
 color+=edge*vec3f(.39,.55,.80)*(.088*exp(-back*back*41.)+.13*glow*glow);
 color+=p.keyColor.xyz*(vec3f(.036)+tint*.21)*transmitted*coverage;
 return color;
}
`

