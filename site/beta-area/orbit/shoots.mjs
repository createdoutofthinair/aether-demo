// Folded leaves at the ends of the existing lateral shoots. Store their
// attachment in the colour slot so they can contract without drifting.
export function shoots(data,species){
  const ranges=new Uint32Array(data,0,28)
  const src=new Float32Array(data,112+48*ranges[2*species],12*ranges[2*species+1])
  const out=[],pine=species<2
  let seed=783+species*127
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const move=(a,b,s)=>a.map((x,i)=>x+b[i]*s)
  const unit=v=>{const len=Math.hypot(...v);return v.map(x=>x/len)}
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
  const mid=(a,b)=>a.map((x,i)=>(x+b[i])*.5)

  for(let i=0;i<src.length;i+=36){
    if(src[i+7]<1||src[i+7]>4)continue
    // Each shoot starts immediately after a three-sided terminal limb.
    // Recover its end ring from the baked triangles, then grow a fork.
    if(i<216||src[i-12+7]!==0)continue
    const base=[0,1,2].map(k=>(src[i-12+k]+src[i-84+k]+src[i-156+k])/3)
    const start=[0,1,2].map(k=>(src[i-72+k]+src[i-144+k]+src[i-216+k])/3)
    const main=unit(move(base,start,-1))
    const branchSide=unit(cross(main,[0,1,0]))
    const axis=unit(move(main,branchSide,(rand()<.5?-1:1)*(.51+rand())))
    const side=unit(cross(axis,[0,1,0]))
    const lift=cross(side,axis)
    const span=(pine?.029:.056)*(.74+.52*rand())
    const end=move(base,axis,span)
    const stem=(a,s,r)=>{
      const theta=s*2*Math.PI/3
      const n=move(side.map(x=>x*Math.cos(theta)),lift,Math.sin(theta))
      return [...move(a,n,r),1,...n,15.125,...base,0]
    }
    for(let j=0;j<3;j++){
      const a=stem(base,j,.0011),b=stem(base,j+1,.0011)
      const c=stem(end,j,.00026),d=stem(end,j+1,.00026)
      out.push(...a,...b,...c,...b,...d,...c)
    }
    for(let k=0;k<(pine?9:5);k++){
      const origin=move(base,axis,span*(.14+.86*(k+1)/(pine?9:5)))
      const sign=k%2?1:-1
      const dir=unit(move(move(axis,side,sign*(.55+rand())),lift,rand()-.65))
      const across=unit(cross(dir,move(lift,side,rand()-.5)))
      const n=unit(cross(across,dir))
      const length=(pine?.006:.012)*(.68+.69*rand())
      const w=length*(pine?.085:.31)
      const tip=move(origin,dir,length)
      const ridge=move(mid(origin,tip),n,w*.34)
      const tone=.78+.38*rand()
      const vertex=(p,f,q)=>[...p,tone*q,...unit(move(n,across,f*.36)),15.25,...base,pine?1:0]
      for(const f of [-1,1]){
        const edge=move(mid(origin,tip),across,w*f)
        const l=vertex(origin,f,.76),r=vertex(edge,f,.98),t=vertex(tip,f,1.14)
        if(pine)out.push(...l,...r,...t)
        else{
          const c=vertex(ridge,f,1.07)
          out.push(...l,...r,...c,...c,...r,...t)
        }
      }
    }
  }
  return new Float32Array(out)
}

// Only nearby trees enter this small additional instance stream. Keep a
// guard band outside the shader fade for asynchronous terrain updates.
export function shootPass(device,data,buffer,build=shoots){
  const groups=Array.from({length:4},(_,m)=>{
    const mesh=build(data,m),vertices=buffer(mesh.byteLength)
    device.queue.writeBuffer(vertices,0,mesh)
    return {vertices,count:mesh.length/12,instances:buffer(128*32),records:new Float32Array(128*8),used:0}
  })
  function update(p,arrays,countFor){
    groups.forEach((g,m)=>{
      const a=arrays[m],size=countFor(m)*8
      let end=0
      for(let i=0;i<size&&end<g.records.length;i+=8){
        if(build!==shoots){
          const form=Math.floor(a[i+6]/2)
          if(form!==1&&form!==4&&form!==5)continue
        }
        const x=a[i]-p[0],z=a[i+2]-p[2],r=a[i+3]*2.05+6
        if(x*x+z*z+p[15]*p[15]>r*r)continue
        for(let j=0;j<8;j++)g.records[end++]=a[i+j]
      }
      g.used=end/8
      if(end)device.queue.writeBuffer(g.instances,0,g.records,0,end)
    })
  }
  function draw(pass){
    let calls=0
    for(const g of groups)if(g.used){
      pass.setVertexBuffer(0,g.vertices)
      pass.setVertexBuffer(1,g.instances)
      pass.draw(g.count,g.used)
      calls++
    }
    return calls
  }
  return {update,draw,groups}
}
