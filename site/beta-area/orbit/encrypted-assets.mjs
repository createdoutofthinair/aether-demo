const mime={"9f9eb1b7a16fc3c34496d847d9a23005/character-studio/humans/aether-human/Rowan.glb.part0":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/character-studio/humans/aether-human/Rowan.glb.part1":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/cloud-jitter.bin":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/color.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/formations.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/ground.bin":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/humans/skin.wasm":"application/wasm","9f9eb1b7a16fc3c34496d847d9a23005/land.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/land.wasm":"application/wasm","9f9eb1b7a16fc3c34496d847d9a23005/lite-color.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/lite-relief.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/lite-weather.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/mineral.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/nerea.wgsl":"text/plain","9f9eb1b7a16fc3c34496d847d9a23005/orbit/earthlight.wgsl":"text/plain","9f9eb1b7a16fc3c34496d847d9a23005/orbit/indices.bin.gz":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/orbit/lod.bin.gz":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/orbit/maps.bin":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/orbit/room.json":"application/json","9f9eb1b7a16fc3c34496d847d9a23005/orbit/room.wasm":"application/wasm","9f9eb1b7a16fc3c34496d847d9a23005/orbit/room.wgsl":"text/plain","9f9eb1b7a16fc3c34496d847d9a23005/orbit/targets.json":"application/json","9f9eb1b7a16fc3c34496d847d9a23005/orbit/vertices.bin.gz":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/planet-map.wgsl":"text/plain","9f9eb1b7a16fc3c34496d847d9a23005/relief.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/rocky.wgsl":"text/plain","9f9eb1b7a16fc3c34496d847d9a23005/scree.bin":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/spectrum.bin":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/stars.jpg":"image/jpeg","9f9eb1b7a16fc3c34496d847d9a23005/stone.bin":"application/octet-stream","9f9eb1b7a16fc3c34496d847d9a23005/surface.wgsl":"text/plain","9f9eb1b7a16fc3c34496d847d9a23005/weather.jpg":"image/jpeg"}
// One non-exportable decryption key per page. Only ciphertext uses HTTP caching.
export function encryptedAssets(root){
 const base=new URL(root,import.meta.url)
 const endpoint=name=>new URL(name,base)
 let pending
 async function session(){
   const subtle=globalThis.crypto?.subtle
   if(!subtle)throw Error('Encrypted assets require HTTPS or localhost')
   const key=await subtle.importKey('raw',Uint8Array.from(atob('tAjBeZCY7cd2Db9tXqQ9AqyolZ0wOIN+juQWqL2Ow14='),c=>c.charCodeAt(0)),'AES-GCM',false,['decrypt'])
   return {id:'9f9eb1b7a16fc3c34496d847d9a23005',key}
 }
 return async function assetFetch(input){
   const url=new URL(input,document.baseURI)
   if(!url.href.startsWith(base.href))throw Error('Asset outside package')
   const name=url.pathname.slice(base.pathname.length)
   const {id,key}=await (pending??=session())
   const resource=id+'/'+name
   const response=await fetch(endpoint('_assets/'+resource+'.dat'))
   if(!response.ok)throw Error('Asset unavailable. Reload the release. '+name)
   const loading=globalThis.orbitLoad
   const payload=loading&&response.body&&typeof TransformStream!=='undefined'
     ?new Response(response.body.pipeThrough(new TransformStream({
       transform(chunk,controller){loading.received(chunk.byteLength);controller.enqueue(chunk)}
     }))):response
   const bytes=new Uint8Array(await payload.arrayBuffer())
   const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),
     additionalData:new TextEncoder().encode(resource)},key,bytes.subarray(12))
   return new Response(plain,{headers:{'Content-Type':mime[resource]}})
 }
}
export const assetFetch=encryptedAssets('./')
