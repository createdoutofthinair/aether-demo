// Adapted from Aether dist/viewer/main.js brushedTextures. Its normal
// X/Z are constant (128,251), so store normal Y and roughness in RG.
export function brushedMetal(device){
 const texture=device.createTexture({size:[512,512],mipLevelCount:10,format:'rg8unorm',
   usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
 let seed=481
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 let pixels=new Uint8Array(512*512*2)
 for(let y=0;y<512;y++){
   const line=random()
   for(let x=0;x<512;x++){
     const i=2*(y*512+x)
     pixels[i]=128+Math.round((line-.5)*65+(random()-.5)*12)
     pixels[i+1]=175+line*65+random()*10
   }
 }
 for(let n=512,mipLevel=0;n>=1;n>>=1,mipLevel++){
   device.queue.writeTexture({texture,mipLevel},pixels,{bytesPerRow:2*n},[n,n])
   if(n===1)break
   const next=new Uint8Array(n*n/2)
   for(let y=0;y<n;y+=2)for(let x=0;x<n;x+=2)for(let c=0;c<2;c++){
     const i=2*(y*n+x)+c
     next[y*n/2+x+c]=Math.round((pixels[i]+pixels[i+2]+pixels[i+2*n]+pixels[i+2*n+2])*.25)
   }
   pixels=next
 }
 return texture.createView()
}
