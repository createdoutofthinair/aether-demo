// An extra page of the formation atlas stores unresolved impacts.
// RGB encodes ejecta and the two height derivatives. Vary age, shape,
// raised rims and the central uplift of larger impacts.
export function impactRelief(width,height){
  let seed=21796
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const h=new Float32Array(width*height),dust=new Float32Array(h.length)
  const id=(x,y)=>(x+width)%width+width*((y+height)%height)
  for(let k=0;k<1850;k++){
    const x0=rand()*width,y0=rand()*height
    const radius=1.2+32*Math.pow(rand(),12)*Math.exp(-k/460)
    const age=.34+.66*rand(),wide=.9+.2*rand(),angle=rand()*6.28
    const extent=Math.ceil(radius*2)
    for(let y=-extent;y<=extent;y++)for(let x=-extent;x<=extent;x++){
      const dx=x-(x0%1),dy=(y-(y0%1))*wide
      const a=Math.atan2(dy,dx)
      const r=Math.hypot(dx,dy)/radius*(1+.051*Math.sin(a*4+angle)+.024*Math.sin(a*11+angle))
      if(r>=1.8)continue
      const index=id(Math.floor(x0)+x,Math.floor(y0)+y)
      const rim=Math.max(0,1-4*Math.abs(r-.96)),bowl=Math.max(0,1-r*r)
      const centre=radius>10?Math.max(0,1-r*3.1):0
      const mantle=Math.max(0,1-Math.abs(r-1)*1.25)
      h[index]=h[index]*(1-age*bowl)+age*radius*(.12*rim-.28*bowl+.14*centre)
      dust[index]=dust[index]*(1-bowl)+age*(.28*rim+.17*mantle*(.6+.4*Math.sin(a*19+angle))-.19*bowl)
    }
  }
  const data=new Uint8ClampedArray(h.length*4)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=id(x,y)
    data[4*i]=128+255*dust[i]
    data[4*i+1]=128+103*(h[id(x+1,y)]-h[id(x-1,y)])
    data[4*i+2]=128+103*(h[id(x,y+1)]-h[id(x,y-1)])
    data[4*i+3]=255
  }
  return data
}
