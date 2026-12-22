// Pixel budgets apply before optional motion scaling. Fine keeps a fixed
// source size so stationary and moving edges use the same sample density.
export function worldSize(width,height,dpr,near,quality,scale=1){
  if(quality==='native')return [width,height].map(n=>Math.max(1,Math.round(n*Math.min(dpr,8192/Math.max(width,height)))))
  const fine=quality==='fine',fast=quality==='economy'
  const pixels=width*height
  const limit=fine?8294400:fast?(near&&pixels*dpr*dpr<=2600000?2600000:3100000):near?4200000:3700000
  const ratio=dpr*(fine?1.5:near?(fast?1.35:1.5):1)
  const factor=Math.min(ratio,Math.sqrt(limit/pixels),8192/Math.max(width,height))*(fine?1:scale)
  return [width,height].map(n=>Math.max(1,Math.floor(n*factor)))
}
