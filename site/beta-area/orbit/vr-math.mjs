// WebXR uses metres, +Y up, -Z forward. The flight rig uses +Z forward.
// Calibrate once from the viewer (never an eye), keeping gravity vertical.
export function origin(m){
  const n=Math.hypot(m[8],m[10])
  return {x:m[12],y:m[13],z:m[14],sin:n>1e-5?-m[8]/n:0,cos:n>1e-5?m[10]/n:1}
}
export function localEye(m,o){
  const rotate=(x,y,z)=>[x*o.cos-z*o.sin,y,x*o.sin+z*o.cos]
  return {
    right:rotate(m[0],m[1],-m[2]),up:rotate(m[4],m[5],-m[6]),
    forward:rotate(-m[8],-m[9],m[10]),
    position:rotate(m[12]-o.x,m[13]-o.y,o.z-m[14])
  }
}
// Render the smallest shared symmetric frustum containing both asymmetric
// eye frusta. The compositor crops each eye at its own optical centre.
export function stereoPlan(views,scale){
  let x=0,y=0,density=0
  for(const {projectionMatrix:p,width,height} of views){
    if(!(p[0]>0&&p[5]>0&&width>0&&height>0))throw Error('Invalid headset projection')
    x=Math.max(x,(1+Math.abs(p[8]))/p[0])
    y=Math.max(y,(1+Math.abs(p[9]))/p[5])
    density=Math.max(density,width*p[0],height*p[5])
  }
  density=Math.min(scale*density,3072/Math.max(x,y))
  const align=n=>Math.max(16,Math.ceil(n/8)*8)
  const w=align(density*x),h=align(density*y)
  const tan=Math.max(y,x*h/w)
  return {w,h,tan,aspect:w/h}
}
export function makeEye(view,center,plan){
  const p=view.projectionMatrix
  const x=1/(p[0]*plan.tan*plan.aspect),y=1/(p[5]*plan.tan)
  return {...localEye(view.transform.matrix,center),...plan,crop:[x,y,x*p[8],y*p[9]]}
}
// Rotate the headset basis into the existing camera. Preserve packed .w
// fields (time, altitude, viewport, rendering flags) and the pilot's pose.
export function applyEye(p,offset,eye,positionIndex=-1){
  if(!eye)return
  const vector=([x,y,z])=>[0,1,2].map(i=>x*p[offset+i]+y*p[offset+i+4]+z*p[offset+i+8])
  const [r,u,f,t]=[eye.right,eye.up,eye.forward,eye.position].map(vector)
  for(let i=0;i<3;i++){
    p[offset+i]=r[i];p[offset+i+4]=u[i];p[offset+i+8]=f[i]
    if(positionIndex>=0)p[positionIndex+i]+=t[i]
  }
  return t
}
export function eyeOrbit(cam,eye){
  if(!eye)return cam
  applyEye(cam,0,eye)
  cam[7]=eye.tan
  return cam
}
export function orbitalEye(camera,eye,lon,lat){
  const cam=camera.slice(),offset=applyEye(cam,0,eye)
  cam[7]=eye.tan
  if(camera.relative){
    const c=Math.cos(lon),s=Math.sin(lon),u=Math.cos(lat),v=Math.sin(lat)
    const [east,north,up]=offset,k=up*u-north*v
    cam.relative=[east*c+k*s,north*u+up*v,k*c-east*s].map((x,i)=>x+camera.relative[i])
    cam.relative.body=camera.relative.body
  }
  return cam
}
// A short slow spell can lower the linear scale, but sustained headroom is
// required before allocating larger targets. A single stall cannot cause churn.
export function resolutionGovernor(initial=.7){
  let scale=initial,start=0,frames=0,good=0
  return (time,hz=90)=>{
    if(!start||time-start>2500){start=time;frames=0;good=0}
    else{
      frames++
      if(time-start<1000)return Math.round(scale*100)/100
      const ratio=1000*frames/((time-start)*hz)
      if(ratio<.87){scale=Math.max(.45,scale-.1);good=0}
      else if(ratio>.97&&++good>=4){scale=Math.min(1,scale+.05);good=0}
      else if(ratio<=.97)good=0
      start=time;frames=0
    }
    return Math.round(scale*100)/100
  }
}
