// Periodic forest floor and bark colonies, generated once per nursery.
// Filtering the premultiplied litter keeps silhouettes from darkening at range.
export function habitatTiles(){
  const out=new Uint8ClampedArray(2*256*256*4)
  let seed=217
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(let i=0;i<850;i++){
    const x=rand()*256,y=rand()*256,a=rand()*6.283
    const l=2+rand()*5,w=i<480?.54:l*(.19+.23*rand())
    const c=Math.cos(a),s=Math.sin(a),tone=.52+.68*rand()
    for(let j=-8;j<=8;j++)for(let k=-8;k<=8;k++){
      const u=(c*j+s*k)/l,v=(c*k-s*j)/w
      if(Math.abs(u)>1||Math.abs(v)>1-u*u)continue
      const n=4*(((Math.floor(y)+k)&255)*256+((Math.floor(x)+j)&255))
      const q=tone*(Math.abs(v)<.13?1.26:v<0?.77:1)
      out[n]=146*q;out[n+1]=(i<480?99:88)*q;out[n+2]=43*q;out[n+3]=255
    }
  }
  const lattice=Float32Array.from({length:65536},rand)
  const smooth=t=>t*t*(3-2*t)
  function field(x,y,n){
    const step=256/n,a=Math.floor(x/step),b=Math.floor(y/step)
    const u=smooth(x/step-a),v=smooth(y/step-b)
    const row=j=>lattice[j*256+a]*(1-u)+lattice[j*256+(a+1)%n]*u
    return row(b)*(1-v)+row((b+1)%n)*v
  }
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    const i=4*(65536+y*256+x)
    const grain=rand()
    out[i]=255*(.49*field(x,y,4)+.27*field(x,y,16)+.16*field(x,y,64)+.08*grain)
    out[i+1]=255*(.51*field(y,x,16)+.29*field(y,x,32)+.2*grain)
    out[i+2]=255*grain;out[i+3]=255
  }
  return out
}

// Local axes are transformed with the parent stem. Slots 14.25 and 14.5
// distinguish shelf fungi and fern leaflets from the cutout atlas.
export function growthMesh(_,species){
  const vertices=[]
  for(let group=0;group<5;group++){
    const a=group*2.39+species*.91,h=.064+.047*group
    const point=(r,w,y)=>[.024*Math.sin(6*h)*h+r*Math.cos(a)-w*Math.sin(a),h+y,.041*h*h+r*Math.sin(a)+w*Math.cos(a)]
    const base=point(.013,0,0)
    const v=(p,t,fern=false)=>[...p,t,.42*Math.cos(a),.91,.42*Math.sin(a),fern?14.5:14.25,...base,group]
    if(group%2===0){
      const edge=(j,down)=>{
        const t=(j/9-.5)*Math.PI
        return v(point(.015+.018*Math.cos(t),.012*Math.sin(t),-.003*Math.cos(t)-down*.003),down?.52:1.28)
      }
      for(let j=0;j<9;j++){
        vertices.push(...v(base,.53),...edge(j,0),...edge(j+1,0),
          ...edge(j,0),...edge(j,1),...edge(j+1,0),...edge(j+1,0),...edge(j,1),...edge(j+1,1))
      }
    }else{
      for(let f=-1;f<=1;f++){
        const axis=(t,w)=>point(.012+.048*t,.033*f*t+w,.034*t-.046*t*t+.016*f*t)
        for(let j=0;j<11;j++){
          const t=j/11
          for(const d of [-1,1]){
            vertices.push(...v(axis(t,-d*.0009),.67,true),...v(axis(t+.106,0),.91,true),
              ...v(axis(t+.13,d*(.003+.009*Math.sin(t*Math.PI))),1.16,true))
          }
        }
      }
    }
  }
  return new Float32Array(vertices)
}
