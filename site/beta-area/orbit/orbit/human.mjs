import {assetFetch as fetch} from './../encrypted-assets.mjs'
import {gpuRenderer,geometry,decode} from '../character-studio/humans/render.mjs'
import {unpack} from '../character-studio/humans/model.mjs'
import {face} from '../character-studio/humans/emotions.mjs'
import {readParts} from '../humans/asset-parts.mjs'
import {animate} from './resident.mjs'

async function pixels(raw){
 const bitmap=await createImageBitmap(new Blob([raw]))
 const {width,height}=bitmap
 const c=new OffscreenCanvas(width,height).getContext('2d')
 c.drawImage(bitmap,0,0);bitmap.close()
 return c.getImageData(0,0,width,height)
}
export async function human(device,hdr,depth,earthlight){
 const [renderer,binary,wasm]=await Promise.all([
   gpuRenderer(device,hdr,false,depth,earthlight),
   readParts(new URL('../character-studio/humans/aether-human/Rowan.glb',import.meta.url)),
   fetch('humans/skin.wasm').then(r=>r.arrayBuffer()).then(b=>WebAssembly.instantiate(b))
 ])
 const model=unpack(binary)
 renderer.load(model,await decode(model,pixels))
 const skin=geometry(model,wasm.instance.exports)
 let data,center
 return {
   pose(state){
     const {p}=animate(model.r,state)
     p.mirrorAxis=[Math.cos(state.yaw),-Math.sin(state.yaw)]
     center=[state.x,p.root[1],state.z]
     const t=state.time,quiet=1-.56*state.recline
     const pulse=(phase,period)=>Math.max(0,Math.sin(t*6.283185/period+phase))**6
     const expression=face(t,'Neutral',1,[],0,{},{
       idle:true,pose:{'eyebrows-up':quiet*.082*pulse(.2,8.7),
         'eyebrows-extern-up':quiet*.054*pulse(.8,13.3),
         'eye-slit':.054*pulse(-1,6.8)+.035*state.recline}
     })
     expression.jaw=expression.tongue=0
     for(const key of Object.keys(expression.weights))if(key.startsWith('mouth-'))expression.weights[key]=0
     data=skin(p,expression,t,true)
   },
   update(cam,roomStrength,renderHeight,meshTier){
     const axis=i=>Array.from(cam.subarray(i,i+3))
     renderer.render({width:innerWidth,height:innerHeight},data,{
       eye:axis(0),dir:axis(12).map(v=>-v),right:axis(4),up:axis(8),
       aspect:cam[7],fov:1/cam[3],lighting:'Studio',mode:'Body',center,roomStrength,renderHeight,meshTier
     })
   },
   get distant(){return renderer.worldDistant},
   draw:pass=>renderer.drawWorld(pass),
   cast:pass=>renderer.drawWorld(pass,true)
 }
}
