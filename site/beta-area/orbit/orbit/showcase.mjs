import {gpuControls} from '../gpu-controls.mjs'
const code=`
struct Frame { center:vec4f, right:vec4f, up:vec4f, view:vec4f, scale:vec4f }
@group(0) @binding(0) var<uniform> frame:Frame;
@group(0) @binding(1) var picture:texture_2d<f32>;
@group(0) @binding(2) var linearSampler:sampler;
@vertex fn plane(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 return vec4f(f32(i&1u)*4.-1.,f32(i>>1u)*4.-1.,0.,1.);
}
@fragment fn blur(@builtin(position) p:vec4f)->@location(0) vec4f{
 let uv=p.xy/frame.scale.xy;
 var col=vec3f(0.);
 for(var j=0;j<64;j++){
   let a=f32(j)*2.39996;
   let d=vec2f(cos(a),sin(a))*sqrt(f32(j))*.54/frame.scale.xy;
   col+=textureSampleLevel(picture,linearSampler,uv+d,0.).rgb;
 }
 return vec4f(col/64.,1.);
}
@fragment fn backdrop(@builtin(position) p:vec4f)->@location(0) vec4f{
 let uv=p.xy/frame.scale.xy;
 let light=max(0.,1.-length(uv-vec2f(.5+.5*frame.right.w,.45))*1.6);
 return vec4f(textureSampleLevel(picture,linearSampler,uv,0.).rgb*.26+vec3f(.03,.065,.115)+light*.16,1.);
}
@vertex fn model(@location(0) p:vec3f,@location(1) uv:vec2f,@location(2) n:vec4f,@location(3) t:vec4f,@location(4) color:vec4f)->RoomVertex{
 let q=(p-frame.center.xyz)*frame.center.w;
 let d=dot(q,frame.view.xyz);
 let w=1.-.19*d;
 let pos=vec4f(dot(q,frame.right.xyz)*frame.scale.z+w*frame.right.w,dot(q,frame.up.xyz)*frame.scale.w+w*frame.up.w,.5-.38*d,w);
 return RoomVertex(pos,p,uv,n.xyz,t,color,0u);
}
@fragment fn finish(i:RoomVertex)->@location(0) vec4f{
 let base=textureSample(roomBase,roomSampler,i.uv)*roomFinish.base*i.color;
 let mr=textureSample(roomMR,roomSampler,i.uv);
 let detail=textureSample(roomNormal,roomSampler,i.uv).xyz*2.-1.;
 let emit=textureSample(roomGlow,roomSampler,i.uv).rgb*roomFinish.glow.rgb;
 let V=normalize(frame.view.xyz-.19*(i.p-frame.center.xyz)*frame.center.w);
 let n=normalize(i.n);let t=normalize(i.t.xyz);
 let N=normalize(n*select(-1.,1.,dot(n,V)>=0.)+(t*detail.x+cross(n,t)*i.t.w*detail.y)*roomFinish.pbr.z);
 let rough=clamp(mr.g*roomFinish.pbr.y,.085,1.);
 let metal=mr.b*roomFinish.pbr.x;
 let f0=mix(vec3f(.04),base.rgb,metal);
 let diffuse=base.rgb*(1.-metal);
 let key=normalize(frame.view.xyz-frame.right.xyz+1.5*frame.up.xyz);
 let rim=normalize(frame.right.xyz+.7*frame.up.xyz-.7*frame.view.xyz);
 let r=reflect(-V,N);
 let softbox=pow(abs(dot(r,frame.right.xyz)),8.)+pow(max(0.,dot(r,frame.up.xyz)),4.);
 var c=diffuse*(.32+.13*N.y)+f0*(.26+softbox*1.6)*(1.-rough*.55)+emit;
 c+=roomBRDF(N,V,key,rough,f0,diffuse)*vec3f(3.2,3.,2.8);
 c+=roomBRDF(N,V,rim,rough,f0,diffuse)*vec3f(1.7,2.4,3.);
 c+=diffuse*.26*max(0.,dot(N,V));
 return vec4f(pow(c/(1.+c),vec3f(.4545)),base.a);
}`
export function showcase(device,ctx,canvas,room,list,{vb,ib,mats,buffers,blend,shader},resume){
 const format=navigator.gpu.getPreferredCanvasFormat()
 const module=device.createShaderModule({code:shader.slice(shader.indexOf('struct RoomFinish'),shader.indexOf('@group(0) @binding(60)'))+
 shader.slice(shader.indexOf('@group(1) @binding(0) var<uniform> roomFinish'),shader.indexOf('@vertex fn roomShadow'))+
 shader.slice(shader.indexOf('fn roomBRDF'),shader.indexOf('@fragment fn roomPixel'))+code})
 const uniform=device.createBuffer({size:80,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
 const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'})
 const group=(pipe,index,resources)=>device.createBindGroup({layout:pipe.getBindGroupLayout(index),entries:resources.map((resource,binding)=>({binding,resource}))})
 const one=fn=>{
   const geo=fn==='finish',samples=fn==='blur'?1:4
   const pipe=device.createRenderPipeline({layout:'auto',multisample:{count:samples},
     vertex:{module,entryPoint:geo?'model':'plane',buffers:geo?buffers:[]},
     fragment:{module,entryPoint:fn,targets:[{format,blend:geo?blend:undefined}]},
     depthStencil:samples===1?undefined:{format:'depth24plus',depthWriteEnabled:geo,depthCompare:geo?'less':'always'}})
   return pipe
 }
 const blur=one('blur'),back=one('backdrop'),model=one('finish')
 const camera=group(model,0,[{buffer:uniform}]),materials=new Map()
 const {quad,text,width,draw}=gpuControls(device)
 const fg=[.94,.97,1,1],blue=[.65,.86,1,1],muted=[.68,.78,.9,1],night=[.035,.075,.14,.95]
 let item,frozen,bg,color,depth,drag,scroll=0,maxScroll=0,dirty=true,buttons=[],card,thumb
 let yaw,pitch,zoom,center,extent,lines
 function reset(){yaw=.55;pitch=.28;zoom=1;dirty=true}
 function select(o){
   item=o;reset();scroll=0
   const parts=room.draws.slice(o.start,o.end)
   const lo=[0,1,2].map(j=>Math.min(...parts.map(d=>d[j+3])))
   const hi=[0,1,2].map(j=>Math.max(...parts.map(d=>d[j+6])))
   extent=hi.map((v,j)=>v-lo[j])
   center=lo.map((v,j)=>(v+hi[j])/2)
   const names=[...new Set(parts.map(([m])=>room.materials[m].name.split(' / ').at(-1)))]
   lines=[['ABOUT',blue],[o.description,fg],['ROOM BOUNDS   ·   X / Y / Z',blue],[extent.map(v=>Math.round(v*1000)/10).join(' × ')+' cm',fg],['FINISHES',blue],...names.map(n=>[n,fg])]
 }
 function alloc(w,h,count=1,fmt=format){
   return device.createTexture({size:[w,h],sampleCount:count,format:fmt,usage:GPUTextureUsage.RENDER_ATTACHMENT|(count===1?GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST:0)})
 }
 function capture(source){
   const w=Math.ceil(source.width/5),h=Math.ceil(source.height/5)
   const snap=alloc(source.width,source.height)
   frozen=alloc(w,h)
   const enc=device.createCommandEncoder()
   enc.copyTextureToTexture({texture:source},{texture:snap},[source.width,source.height])
   const pass=enc.beginRenderPass({colorAttachments:[{view:frozen.createView(),loadOp:'clear',storeOp:'store'}]})
   device.queue.writeBuffer(uniform,64,new Float32Array([w,h]))
   pass.setPipeline(blur);pass.setBindGroup(0,group(blur,0,[{buffer:uniform},snap.createView(),sampler]))
   pass.draw(3);pass.end();device.queue.submit([enc.finish()]);snap.destroy()
   bg=group(back,0,[{buffer:uniform},frozen.createView(),sampler])
 }
 function close(){
   item=drag=bg=null
   for(const t of [frozen,color,depth])t?.destroy()
   frozen=color=depth=null
   buttons=[];materials.clear();resume()
 }
 const inside=(b,x,y)=>b&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h
 const step=i=>select(list[(item.index+i+list.length)%list.length])
 function move(d){scroll=Math.max(0,Math.min(maxScroll,scroll+d));dirty=true}
 function magnify(k){zoom=Math.max(.35,Math.min(5,zoom*k));dirty=true}
 function pointer(e){
   e.preventDefault();e.stopImmediatePropagation()
   const x=e.clientX,y=e.clientY
   if(e.type==='wheel'){
     if(inside(card,x,y))move(Math.sign(e.deltaY)*2)
     else magnify(Math.exp(-e.deltaY*.0015))
   }else if(e.type==='pointerdown'){
     const hit=buttons.find(b=>inside(b,x,y))
     if(hit){hit.run();return}
     drag={x,y,mode:inside(thumb,x,y)?'thumb':inside(card,x,y)?'scroll':'rotate',start:scroll}
   }else if(e.type==='pointermove'&&drag&&e.buttons){
     if(drag.mode==='rotate'){
       yaw-=(x-drag.x)*.011;pitch=Math.max(-1.56,Math.min(1.56,pitch+(y-drag.y)*.011))
       drag.x=x;drag.y=y;dirty=true
     }else move(drag.start-scroll+Math.round((y-drag.y)*(drag.mode==='thumb'?maxScroll/thumb.range:-1/21)))
   }else if(e.type==='dblclick')reset()
   else if(e.type!=='pointermove')drag=null
 }
 function key(e){
   e.preventDefault()
   if(e.key==='Escape')close()
   else if(e.key==='ArrowRight')step(1)
   else if(e.key==='ArrowLeft')step(-1)
   else if(e.key==='ArrowDown'||e.key==='ArrowUp')move(e.key==='ArrowDown'?1:-1)
   else if(e.key==='+'||e.key==='=')magnify(1.2)
   else if(e.key==='-')magnify(1/1.2)
   else if(e.key==='0')reset()
 }
 function paint(){
   const W=innerWidth,H=innerHeight,wide=W>710,margin=16
   const w=wide?310:W-32,h=wide?Math.min(H-32,470):Math.min(265,H*.43)
   const x=W-w-margin,y=wide?(H-h)/2:H-h-margin
   const aw=wide?x:W,ah=wide?H:y
   const ratio=Math.min(Math.max(1,devicePixelRatio),device.limits.maxTextureDimension2D/Math.max(W,H))
   const cw=Math.round(W*ratio),ch=Math.round(H*ratio)
   if(!color||color.width!==cw||color.height!==ch){
     color?.destroy();depth?.destroy()
     canvas.width=cw;canvas.height=ch
     color=alloc(cw,ch,4);depth=alloc(cw,ch,4,'depth24plus');dirty=true
   }
   if(!dirty)return
   dirty=false
   const target=ctx.getCurrentTexture(),enc=device.createCommandEncoder()
   const c=Math.cos(yaw),s=Math.sin(yaw),a=Math.cos(pitch),b=Math.sin(pitch)
   const size=Math.max(20,Math.min(aw-48,ah-134))*.96*zoom
   device.queue.writeBuffer(uniform,0,new Float32Array([...center,2/Math.max(.001,Math.hypot(...extent)),c,0,-s,aw/W-1,-s*b,a,-c*b,1-ah/H,s*a,b,c*a,0,cw,ch,size/W,size/H]))
   const pass=enc.beginRenderPass({colorAttachments:[{view:color.createView(),resolveTarget:target.createView(),loadOp:'clear',storeOp:'discard'}],
     depthStencilAttachment:{view:depth.createView(),depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'discard'}})
   pass.setPipeline(back);pass.setBindGroup(0,bg);pass.draw(3)
   pass.setPipeline(model);pass.setBindGroup(0,camera)
   pass.setVertexBuffer(0,vb);pass.setIndexBuffer(ib,'uint32')
   const parts=room.draws.slice(item.start,item.end).sort((a,b)=>room.materials[b[0]].params[3]-room.materials[a[0]].params[3])
   for(const [m,first,count] of parts){
     if(!materials.has(m))materials.set(m,group(model,1,mats[m]))
     pass.setBindGroup(1,materials.get(m));pass.drawIndexed(count,1,first)
   }
   pass.end();device.queue.submit([enc.finish()])
   buttons=[]
   function button(label,x,y,w,run){
     buttons.push({x,y,w,h:32,run})
     quad(x,y,w,32,[.11,.21,.33,.98],10);text(label,x+(w-width(label))/2,y+9,fg)
   }
   text('A E T H E R   /   COLLECTION',22,24,blue)
   const mid=aw/2
   button('Prev',mid-144,ah-52,72,()=>step(-1))
   button('–',mid-67,ah-52,32,()=>magnify(.8))
   button('Reset',mid-30,ah-52,60,reset)
   button('+',mid+35,ah-52,32,()=>magnify(1.25))
   button('Next ›',mid+72,ah-52,72,()=>step(1))
   const help='Drag to rotate   ·   Scroll to zoom   ·   '+Math.round(zoom*100)+'%'
   if(aw>width(help)+12)text(help,mid-width(help)/2,ah-82,fg)
   card={x,y,w,h}
   quad(x,y,w,h,night,21)
   button('×',x+w-48,y+12,32,close)
   text('ORBIT   /   '+(item.index+1)+' of '+list.length,x+18,y+20,muted)
   text(item.title,x+18,y+51,fg)
   text(item.price.toLocaleString('en-US')+' credits   ·   Estimated value',x+18,y+76,blue)
   quad(x+18,y+102,w-36,1,[.4,.65,.9,.3],0)
   const rows=[]
   for(const [str,tint] of lines){
     let line=''
     if(tint===blue&&rows.length)rows.push(['',tint])
     for(const word of str.split(' ')){
       if(width(line+' '+word)>w-52){rows.push([line,tint]);line=''}
       line+=(line?' ':'')+word
     }
     rows.push([line,tint])
   }
   const visible=Math.max(1,Math.floor((h-126)/21))
   maxScroll=Math.max(0,rows.length-visible);scroll=Math.min(scroll,maxScroll)
   rows.slice(scroll,scroll+visible).forEach(([str,tint],j)=>text(str,x+18,y+117+j*21,tint))
   thumb=null
   if(maxScroll){
     const track=visible*21,th=Math.max(12,track*visible/rows.length),range=track-th
     thumb={x:x+w-24,y:y+116+scroll/maxScroll*range,w:22,h:th,range}
     quad(x+w-13,y+116,4,track,[.17,.27,.39,1],2);quad(x+w-13,thumb.y,4,th,blue,2)
   }
   draw(target)
 }
 return {select,get active(){return !!item},get frozen(){return !!frozen},capture,paint,pointer,key}
}
