import {matchCoverage} from './crown-atlas.mjs'
import {habitatTiles} from './ecology.mjs'
// One set of near sprigs per GPU nursery. Rasterize at twice the atlas
// resolution so stems and needle tips contribute fractional coverage.
export function sprigAtlas(){
  const canvas=new OffscreenCanvas(512,512)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  const pages=new Uint8ClampedArray(4*256*256*4)
  for(let page=0;page<4;page++){
    let seed=8127+page*718
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    const range=(a,b)=>a+(b-a)*random()
    const pine=page<2
    const point=([x,y],a,l)=>[x+l*Math.cos(a),y+l*Math.sin(a)]
    const tint=([r,g,b],v)=>'rgb('+[r,g,b].map(x=>Math.round(x*v)).join(',')+')'
    const line=(a,b,w,c)=>{
      ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b)
      ctx.lineWidth=w;ctx.strokeStyle=c;ctx.stroke()
    }
    const leaf=(base,a,size)=>{
      const end=point(base,a,size),middle=point(base,a,.53*size)
      const width=size*range(.135,.34)
      const pigment=[range(100,135),range(148,185),range(47,76)]
      const light=range(.69,1.21)*(1.08-base[1]*.00038)
      const fold=range(-.17,.17)
      for(const side of [-1,1]){
        const edge=point(middle,a+side*Math.PI/2,width*(1+fold*side))
        ctx.beginPath();ctx.moveTo(...base)
        ctx.bezierCurveTo(...point(edge,a,-size*.32),...point(edge,a,size*.14),...end)
        ctx.fillStyle=tint(pigment,light*(1+side*fold));ctx.fill()
      }
      line(base,end,1.1,tint(pigment,light*1.23))
    }
    ctx.clearRect(0,0,512,512)
    ctx.lineCap='round'
    const wood='rgb(103,87,52)'
    for(let arm=-1;arm<=1;arm++){
      let p=[256,494]
      const tilt=-Math.PI/2+arm*range(.51,.78)+range(-.1,.1)
      for(let j=0;j<10;j++){
        const a=tilt+range(-.19,.19)
        const q=point(p,a,arm===0?43:33)
        line(p,q,6-.45*j,wood)
        if(j>=1)for(const side of [-1,1]){
          const start=point(p,a,range(1,20))
          const angle=a+side*range(.48,1.25)
          const length=range(62,117)*(1-j*.061)
          line(start,point(start,angle,length),2.3,wood)
          if(pine){
            for(let k=0;k<29;k++){
              const o=point(start,angle,k/29*length)
              const tip=point(o,angle+(k%2?1:-1)*range(.37,1.24),range(12,34))
              line(o,tip,range(1.3,3.2),tint([70,117,73],range(.65,1.27)+k*.006))
            }
          }else{
            for(let k=0;k<5;k++){
              const o=point(start,angle,length*(k+1)/5)
              leaf(o,angle+(k%2?1:-1)*range(.34,1.42),range(19,41))
            }
          }
        }
        p=q
      }
    }
    // Premultiply before filtering to prevent dark edges on fine stems.
    const src=ctx.getImageData(0,0,512,512).data
    for(let i=0;i<src.length;i+=4){
      const a=src[i+3]/255
      for(let k=0;k<3;k++)src[i+k]*=a
    }
    pages.set(half(src,256),page*256*256*4)
  }
  return pages
}
function half(src,n){
  const dst=new Uint8ClampedArray(src.length/4)
  for(let y=0;y<dst.length/(4*n);y++)for(let x=0;x<n;x++){
    const a=4*(4*n*y+2*x),b=a+8*n
    for(let k=0;k<4;k++)dst[(n*y+x)*4+k]=(src[a+k]+src[a+4+k]+src[b+k]+src[b+4+k])*.25
  }
  return dst
}
export function uploadSprigs(device,texture){
  let pixels=new Uint8ClampedArray(9*256*256*4)
  pixels.set(sprigAtlas())
  pixels.set(habitatTiles(),4*256*256*4)
  pixels.set(meadowPages(),6*256*256*4)
  const coverage=[]
  for(let level=0;level<6;level++){
    const n=256>>level
    if(level)pixels=half(pixels,n)
    const upload=level?pixels.slice():pixels
    for(const i of [0,1,2,3,6,7,8]){
      const layer=upload.subarray(i*n*n*4,(i+1)*n*n*4)
      if(level)matchCoverage(layer,coverage[i])
      else coverage[i]=matchCoverage(layer)
    }
    device.queue.writeTexture({texture,mipLevel:level,origin:[0,0,16]},upload,
      {bytesPerRow:n*4,rowsPerImage:n},[n,n,9])
  }
}

// Crossed meadow cards share the same three seeded grasses in all passes.
// Filter premultiplied stems so sparse seed heads keep their natural colour.
export function meadowPages(){
  const pages=new Uint8ClampedArray(3*256*256*4)
  for(let page=0;page<3;page++){
    const ctx=new OffscreenCanvas(512,512).getContext('2d',{willReadFrequently:true})
    let seed=12757+page*811
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    for(let i=0;i<245;i++){
      const clump=i%5,spread=(clump-2)*62
      const x=256+spread+75*(rand()-.5)
      const seedHead=rand()<.055
      const h=(seedHead?342+rand()*120:122+rand()*261)*(1-.001*Math.abs(spread))
      const lean=spread*.43+(rand()-.5)*140+page*14-14
      const tx=x+lean,ty=507-h+Math.abs(lean)*.38
      const width=seedHead?1.7:1.75+rand()*3.2
      const c=(.54+rand()*.5)*(1-.002*Math.abs(spread))
      ctx.fillStyle='rgb('+[141+page*13,169,72+page*6].map(v=>Math.round(v*c)).join(',')+')'
      ctx.beginPath();ctx.moveTo(x-width,512)
      ctx.quadraticCurveTo(x+lean*.27-width,ty+32,tx,ty)
      ctx.quadraticCurveTo(x+lean*.27+width,ty+32,x+width,512);ctx.fill()
      if(seedHead){
        ctx.fillStyle='rgb(206,180,118)'
        for(let j=0;j<7;j++){
          ctx.beginPath()
          ctx.ellipse(tx-j*lean*.026+(j%2?2:-2),ty+j*4,2.1,6,lean*.008+(j%2?.28:-.28),0,Math.PI*2)
          ctx.fill()
        }
      }
    }
    const src=ctx.getImageData(0,0,512,512).data
    for(let j=0;j<src.length;j+=4)for(let k=0;k<3;k++)src[j+k]*=src[j+3]/255
    pages.set(half(src,256),page*256*256*4)
  }
  return pages
}
