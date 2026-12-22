const mime={"c2f6f02ebb80980e8749288b4b353eb6/character-studio/humans/aether-human/Rowan.glb.part0":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/character-studio/humans/aether-human/Rowan.glb.part1":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/cloud-jitter.bin":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/color.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/formations.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/ground.bin":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/humans/skin.wasm":"application/wasm","c2f6f02ebb80980e8749288b4b353eb6/land.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/land.wasm":"application/wasm","c2f6f02ebb80980e8749288b4b353eb6/lite-color.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/lite-relief.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/lite-weather.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/mineral.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/nerea.wgsl":"text/plain","c2f6f02ebb80980e8749288b4b353eb6/orbit/earthlight.wgsl":"text/plain","c2f6f02ebb80980e8749288b4b353eb6/orbit/indices.bin.gz":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/orbit/lod.bin.gz":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/orbit/maps.bin":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/orbit/room.json":"application/json","c2f6f02ebb80980e8749288b4b353eb6/orbit/room.wasm":"application/wasm","c2f6f02ebb80980e8749288b4b353eb6/orbit/room.wgsl":"text/plain","c2f6f02ebb80980e8749288b4b353eb6/orbit/targets.json":"application/json","c2f6f02ebb80980e8749288b4b353eb6/orbit/vertices.bin.gz":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/planet-map.wgsl":"text/plain","c2f6f02ebb80980e8749288b4b353eb6/relief.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/rocky.wgsl":"text/plain","c2f6f02ebb80980e8749288b4b353eb6/scree.bin":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/spectrum.bin":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/stars.jpg":"image/jpeg","c2f6f02ebb80980e8749288b4b353eb6/stone.bin":"application/octet-stream","c2f6f02ebb80980e8749288b4b353eb6/surface.wgsl":"text/plain","c2f6f02ebb80980e8749288b4b353eb6/weather.jpg":"image/jpeg"}
// One non-exportable decryption key per page. Only ciphertext uses HTTP caching.
export function encryptedAssets(root){
 const base=new URL(root,import.meta.url)
 const endpoint=name=>new URL(name,base)
 let pending
 async function session(){
   const subtle=globalThis.crypto?.subtle
   if(!subtle)throw Error('Encrypted assets require HTTPS or localhost')
   const key=await subtle.importKey('raw',Uint8Array.from(atob('ifIFPLq3/N/8swaPdqp+PxsJCyq2TcxarsIQwXsy47o='),c=>c.charCodeAt(0)),'AES-GCM',false,['decrypt'])
   return {id:'c2f6f02ebb80980e8749288b4b353eb6',key}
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
