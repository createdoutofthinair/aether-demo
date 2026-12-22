import {assetFetch as fetch} from './../encrypted-assets.mjs'
// The static server serves each binary part as an ordinary asset.
export async function readParts(url){
  const parts=await Promise.all([0,1].map(async index=>{
    const part=new URL(url)
    part.pathname+='.part'+index
    const response=await fetch(part)
    if(!response.ok)throw Error(part.pathname+' '+response.status)
    return response.blob()
  }))
  return new Blob(parts).arrayBuffer()
}
