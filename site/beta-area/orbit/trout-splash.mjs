// Signed depths are positive below water. Interpolate the actual crossing,
// then leave the disturbance at that point while the fish swims away.
export function crossing(events,a,x,z,depth,time,dt,earth){
 if(a.lastDepth!==undefined && (a.lastDepth>0)!==(depth>0)){
  const t=a.lastDepth/(a.lastDepth-depth)
  const u=a.lastX+(x-a.lastX)*t,v=a.lastZ+(z-a.lastZ)*t
  const y=earth.elevation(u,v),k=(1650000+y)/Math.hypot(1650000,u,v)
  events.push({x:u*k,z:v*k,y:(k-1)*1650000,start:time-dt*(1-t),entry:depth>0,
   scale:a.scale,seed:a.phase*83,heading:a.heading})
 }
 a.lastDepth=depth;a.lastX=x;a.lastZ=z
}
export function spray(group,p,emit){
 const height=2*p[3]/p[55]
 const light=.13+.87*Math.min(1,Math.max(0,p[17]*4))
 for(const e of group.events){
  const t=group.now()-e.start
  const x=e.x-p[0],y=e.y-p[1],z=e.z-p[2]
  const dot=(i,x,y,z)=>x*p[i]+y*p[i+1]+z*p[i+2]
  const d=dot(12,x,y,z)
  if(d<.1||d>40||t<0||t>1.6)continue
  const scale=e.scale*(e.entry?1.18:.82)
  function bead(dx,dy,dz,r,alpha,stretch=1,dark=0){
   const X=x+dx,Y=y+dy+.022,Z=z+dz,D=dot(12,X,Y,Z)
   if(D<.08||alpha<.015)return
   const h=1/(D*p[3]),u=dot(4,X,Y,Z)*h/p[7],v=dot(8,X,Y,Z)*h
   if(Math.abs(u)>1.1||Math.abs(v)>1.1)return
   const radius=Math.max(1.65/height,r*h)
   const biased=Math.max(p[27],D-.035)
   emit(u,v,(p[31]-biased)*p[27]/((p[31]-p[27])*biased),radius/p[7],radius*stretch,alpha,light,dark)
  }
  // Broken, flared crown. Lobes separate into individual ballistic drops.
  const life=e.entry?.29:.19
  if(t<life){
   const f=t/life
   for(let j=0;j<52;j++){
    const a=6.283185*j/52+e.seed
    const lobe=.61+.21*Math.sin(7*a)+.18*Math.cos(11*a+e.seed)
    const h=scale*lobe*1.04*f*(1-f)
    if(lobe<f*.58)continue
    for(let k=0;k<6;k++){
     const v=k/5,r=scale*(.052+.17*f+.053*v*v)
     bead(Math.cos(a)*r,h*v,Math.sin(a)*r,.016*scale,(1-f)*(.26+.36*v),1.35,1-v)
    }
   }
  }
  if(t>.72)continue
  for(let i=0;i<28;i++){
   const a=i*2.39996+e.seed,rand=.5+.5*Math.sin(i*37.18+e.seed)
   const v=(.94+1.86*rand)*scale
   const rise=v*t-4.905*t*t
   if(rise<0)continue
   const r=.038+(.34+.99*(1-rand))*t*scale
   const trail=t*(e.entry?.25:-.51)
   const X=Math.cos(a)*r+Math.cos(e.heading)*trail,Z=Math.sin(a)*r+Math.sin(e.heading)*trail
   bead(X,rise,Z,(.006+.009*(1-rand))*scale,.82,1+Math.abs(v-9.81*t)*.46)
  }
 }
}
export function paintSpray(group,p,w,h,rgba,depth){
 spray(group,p,(u,v,z,rx,ry,alpha,light,dark)=>{
  const X=(1+u)*w/2,Y=(1-v)*h/2,R=rx*w/2,S=ry*h/2
  for(let y=Math.max(0,Math.ceil(Y-S));y<=Math.min(h-1,Y+S);y++)
   for(let x=Math.max(0,Math.ceil(X-R));x<=Math.min(w-1,X+R);x++){
    const k=x+y*w
    if(depth[k]>z*(p[31]-p[27])/(p[27]*p[31])+1/p[31])continue
    const a=alpha*Math.max(0,1-((x-X)/R)**2-((y-Y)/S)**2)
    for(let i=0;i<3;i++)rgba[k*4+i]=rgba[k*4+i]*(1-a)+a*light*(dark?18+18*i:216+i*19)
   }
 })
}


// Software river: reconstruct the impact plane per pixel, sample the
// existing river colour along its perturbed normal and add grazing light.
export function bendRiver(group,p,w,h,rgba){
 if(!group.events.length)return
 const source=rgba.slice(),f=h*.5/p[3]
 for(const e of group.events){
  const t=group.now()-e.start,x=e.x-p[0],y=e.y-p[1],z=e.z-p[2]
  const dot=i=>x*p[i]+y*p[i+1]+z*p[i+2]
  const d=dot(12)
  if(d<.4||d>30||y>=0)continue
  const X=w*.5+f*dot(4)/d,Y=h*.5-f*dot(8)/d
  const force=e.scale*(e.entry?1.18:.82)
  const radius=.045+(.98*t-.21*t*t)*Math.sqrt(force)
  const bound=(radius+.32)*f*1.65/d
  for(let j=Math.max(0,Math.floor(Y-bound));j<Math.min(h,Y+bound);j++){
   const v=(h*.5-j)/f
   for(let i=Math.max(0,Math.floor(X-bound));i<Math.min(w,X+bound);i++){
    const u=(i-w*.5)/f,D=y/(p[13]+u*p[5]+v*p[9])
    if(D<=0)continue
    const a=D*(p[12]+u*p[4]+v*p[8])-x,b=D*(p[14]+u*p[6]+v*p[10])-z
    const r=Math.sqrt(a*a+b*b)
    if(r>radius+.32||r<.001)continue
    const grain=.5+.24*Math.sin(a*121+b*79)+.26*Math.cos(b*183-a*37)
    const q=(r-radius+.014*(grain-.5)+.011*Math.sin((11*b+6*a)/r+4*t))/(.052+.035*t)
    const wave=Math.sin(q*3.2)*Math.exp(-q*q*.32-1.72*t)*force*Math.min(1,(1.6-t)*2.5)
    const foam=Math.exp(-r*r/(.008+.10*t)-4.5*t)*force*grain
    if(Math.abs(wave)+foam<.009)continue
    const nx=(a*p[4]+b*p[6])/r,nz=(a*p[12]+b*p[14])/r
    const sx=Math.max(0,Math.min(w-1,Math.round(i+nx*wave*10)))
    const sy=Math.max(0,Math.min(h-1,Math.round(j-nz*wave*6)))
    const k=4*(i+j*w),m=4*(sx+sy*w)
    const light=Math.max(.12,Math.min(1,.32+p[17]*1.6))
    const reflect=wave*(nz*75-nx*26)+Math.max(0,wave*nz)**3*115+foam*166
    for(let c=0;c<3;c++)rgba[k+c]+=source[m+c]-source[k+c]+reflect*light
   }
  }
 }
}
