// The packed tree prefix has eleven nine-sided sections and seven root tubes.
// Replace only that prefix. Leave all crown vertices and impostor pages intact.
export const stemPrefix=(11*9+7*5)*6
const levels=[-.033,-.006,.009,.027,.057,.105,.17,.25,.34,.44,.55,.67,.79,.91,1]
const sides=16
export function woodDetails(species){
  const vertices=[]
  const wood=species===2?[1.37,1.46,1.54]:[.86,.8,.82]
  const sub=(a,b)=>a.map((x,i)=>x-b[i])
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
  const unit=v=>{const len=Math.hypot(...v);return v.map(x=>x/len)}
  const trunk=t=>[.024*Math.sin(6*t)*t,t,.041*t*t]
  const phase=species*.91
  const rings=levels.map(t=>Array.from({length:sides},(_,j)=>{
    const a=2*Math.PI*j/sides+phase
    const lobe=(j%3===0&&j!==15?1:.08)*(.76+.24*Math.sin(j*13+phase))
    const grain=.044*Math.sin(5*a+4*t)+.028*Math.cos(3*a-7*t)
    const flare=(.008+.063*lobe)*Math.exp(-Math.max(0,t)*48)
    const r=.019*(1.12-t)**1.11*(1+grain)+flare
    const [x,y,z]=trunk(t)
    return [x+r*Math.cos(a),y,z+r*Math.sin(a)]
  }))
  const vertex=(k,j)=>{
    const ring=rings[k],i=j%sides
    const along=sub(rings[Math.min(k+1,rings.length-1)][i],rings[Math.max(0,k-1)][i])
    const across=sub(ring[(i+1)%sides],ring[(i+sides-1)%sides])
    const normal=unit(cross(along,across))
    const t=levels[k],ao=1-.23*Math.exp(-Math.max(t,0)*45)
    return [...ring[i],j/sides,...normal,0,...wood.map(x=>x*ao),t*6]
  }
  for(let k=0;k<levels.length-1;k++)for(let j=0;j<sides;j++){
    const a=vertex(k,j),b=vertex(k,j+1),c=vertex(k+1,j),d=vertex(k+1,j+1)
    vertices.push(...a,...c,...b,...c,...d,...b)
  }
  // Taper old branch scars into the stem, with a closed weathered end.
  for(let i=0;i<2;i++){
    const t=.093+.042*i+.007*species,a=phase+i*2.4
    const origin=trunk(t),axis=unit([Math.cos(a),.31+.25*Math.sin(a),Math.sin(a)])
    const u=unit(cross(axis,[0,1,0])),v=cross(axis,u)
    const point=(j,h,r)=>{
      const theta=2*Math.PI*(j%5)/5
      const n=u.map((x,k)=>x*Math.cos(theta)+v[k]*Math.sin(theta))
      const p=origin.map((x,k)=>x+h*axis[k]+n[k]*r)
      return [...p,j/5,...(r?n:axis),0,...wood,h*27]
    }
    for(let j=0;j<5;j++){
      const l=point(j,.009,.009),r=point(j+1,.009,.009)
      const p=point(j,.025,.005),q=point(j+1,.025,.005)
      const b=point(j,.046,.002),c=point(j+1,.046,.002)
      vertices.push(...l,...r,...p,...p,...r,...q,...p,...q,...b,...b,...q,...c,...b,...c,...point(j,.047,0))
    }
  }
  return new Float32Array(vertices)
}
export function extendTrees(data,additions=Array.from({length:4},(_,i)=>woodDetails(i))){
  const ranges=new Uint32Array(data,0,28)
  const extra=additions.reduce((n,a)=>n+a.byteLength,0)-4*stemPrefix*48
  const result=new ArrayBuffer(data.byteLength+extra)
  const table=new Uint32Array(result,0,28)
  const bytes=new Uint8Array(result)
  let cursor=112
  for(let i=0;i<14;i++){
    const skip=i<4?stemPrefix:0
    const size=(ranges[2*i+1]-skip)*48
    table[2*i]=(cursor-112)/48
    bytes.set(new Uint8Array(data,112+(ranges[i*2]+skip)*48,size),cursor)
    cursor+=size
    if(i<4){
      // A cached stem may be a view into a single four-species buffer.
      const {buffer,byteOffset,byteLength}=additions[i]
      bytes.set(new Uint8Array(buffer,byteOffset,byteLength),cursor)
      cursor+=additions[i].byteLength
    }
    table[2*i+1]=(cursor-112)/48-table[2*i]
  }
  bytes.set(new Uint8Array(data,cursor-extra),cursor)
  return result
}

// A periodic height field generated once per atlas. R stores brightness,
// GB store signed slopes. Box-filter slopes before normalizing in the shader.
export function barkTile(){
  const field=new Float32Array(65536)
  const smooth=t=>t*t*(3-2*t)
  const hash=(x,y)=>{
    let n=Math.imul(x+231,374761393)+Math.imul(y+71,668265263)
    n=Math.imul(n^(n>>>13),1274126177)
    return ((n^(n>>>16))>>>0)/4294967296
  }
  function noise(x,y,w,h){
    const a=Math.floor(x*w),b=Math.floor(y*h),f=smooth(x*w-a),g=smooth(y*h-b)
    const row=j=>hash(a&(w-1),j)*(1-f)+hash((a+1)&(w-1),j)*f
    return row(b&(h-1))*(1-g)+row((b+1)&(h-1))*g
  }
  for(let i=0;i<65536;i++){
    const x=(i&255)/256,y=(i>>8)/256
    const u=x+.048*noise(x,y,8,4)+.011*noise(x,y,32,16)
    const plate=noise(u,y,32,8),grain=noise(u,y,128,32)
    const crack=Math.max(0,1-Math.abs(plate+.11*(grain-.5)-.45)*9)
    field[i]=.53+.25*(plate-.5)+.19*(grain-.5)+.13*(hash(i&255,i>>8)-.5)-.32*crack
  }
  const bytes=new Uint8ClampedArray(65536*4)
  for(let i=0;i<65536;i++){
    const x=i&255,row=i&65280
    bytes[4*i]=255*field[i]
    bytes[4*i+1]=128+155*(field[row+((x+1)&255)]-field[row+((x-1)&255)])
    bytes[4*i+2]=128+155*(field[(i+256)&65535]-field[(i-256)&65535])
    bytes[4*i+3]=255
  }
  return bytes
}
