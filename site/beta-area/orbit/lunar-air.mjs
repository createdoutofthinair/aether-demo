// Kilometres. Integrate both sides of a grazing chord for an inbound ray,
// or just the remaining outward path for an observer inside the atmosphere.
// X encodes signed approach distance / outward elevation, Y closest altitude.
export function atmosphereTable(radius=1650){
  const w=256,h=64,table=new Uint16Array(w*h*4)
  // All components are in [0,1]. Round to the nearest binary16 step.
  function half(x){
    if(x<2**-14)return Math.round(x*2**24)
    const e=Math.floor(Math.log2(x))
    return (e+14)*1024+Math.round(x*2**(10-e))
  }
  for(let j=0;j<h;j++){
    const r=radius+100*(j/(h-1))**2
    for(let i=0;i<w;i++){
      const u=(i-128)/127
      const axial=r*Math.max(0,u)**2
      const end=Math.sqrt(axial*axial+(radius+100-r)*(radius+100+r))-axial
      const start=Math.min(end,Math.max(0,-u)*650)
      let molecular=0,aerosol=0
      for(const span of [start,end]){
        if(!span)continue
        for(let k=0;k<64;k++){
          const q=(k+.5)/64,d=span*q*q,ds=span*2*q/64
          const height=Math.sqrt(r*r+d*(d+2*axial))-radius
          molecular+=ds*Math.exp(-height/8)
          aerosol+=ds*Math.exp(-height/1.3)
        }
      }
      // Extinction per km tuned for Nerea's thin, clear atmosphere.
      const offset=4*(j*w+i),mie=aerosol*.002
      table[offset]=half(Math.exp(-.0017*molecular-mie))
      table[offset+1]=half(Math.exp(-.0036*molecular-mie))
      table[offset+2]=half(Math.exp(-.0076*molecular-mie))
      table[offset+3]=half(mie/Math.max(1e-8,.0036*molecular+mie))
    }
  }
  return table
}
export function lunarAir(device){
  // The combined flight shader already uses all 16 guaranteed texture slots.
  const table=atmosphereTable()
  const buffer=device.createBuffer({label:'Nerea atmospheric transmittance',size:table.byteLength,
    usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.STORAGE})
  device.queue.writeBuffer(buffer,0,table)
  return {buffer}
}
