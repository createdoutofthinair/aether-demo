// Rasterize glyphs once. All placement, panel edges and compositing are WebGPU.
export function gpuControls(device){
 const atlas=new OffscreenCanvas(1024,512),g=atlas.getContext('2d')
 g.font='600 32px Segoe UI';g.fillStyle='white'
 const glyphs=new Map()
 for(const char of Array.from({length:95},(_,i)=>String.fromCharCode(i+32)).join('')+'›·–—½←→▶↗…×↻'){
   const i=glyphs.size,x=i%21*48,y=Math.floor(i/21)*52
   glyphs.set(char,{x,y,w:g.measureText(char).width})
   g.fillText(char,x+4,y+36)
 }
 // Same settings symbol as the main engine toolbar.
 g.save();g.translate(960,448);g.scale(2,2)
 g.strokeStyle='white';g.lineWidth=1.6;g.lineJoin='round'
 g.stroke(new Path2D('M10 2h4l.6 2.6 1.9.8 2.3-1.3 2.8 3-1.4 2.3.8 1.5 2 .5v3l-2.5.6-.9 1.7 1.2 2-2.8 2.6-2.2-1.5-1.6.7L14 23h-4l-.6-2.5-1.8-.8-2.2 1.2-2.6-2.8 1.4-2.2-.8-1.6L1 14v-4l2.5-.5.8-1.7L3 5.6 5.8 3l2.1 1.5 1.6-.6Z'))
 g.beginPath();g.arc(12,12,3.3,0,Math.PI*2);g.stroke();g.restore()
 const tex=device.createTexture({size:[1024,512],format:'rgba8unorm',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
 device.queue.writeTexture({texture:tex},g.getImageData(0,0,1024,512).data,{bytesPerRow:4096},[1024,512])
 const module=device.createShaderModule({code:`
 struct V { @builtin(position) pos:vec4f, @location(0) uv:vec2f, @location(1) tint:vec4f, @location(2) box:vec3f };
 @vertex fn vs(@builtin(vertex_index) i:u32,@location(0) rect:vec4f,@location(1) tint:vec4f,@location(2) glyph:vec4f,@location(3) box:vec4f)->V{
   let p=vec2f(f32(i&1u),f32(i>>1u));
   let xy=rect.xy+p*rect.zw;
   return V(vec4f(xy*vec2f(2,-2)+vec2f(-1,1),0,1),glyph.xy+p*glyph.zw,tint,box.xyz);
 }
 @group(0) @binding(0) var atlas:texture_2d<f32>;
 @group(0) @binding(1) var smp:sampler;
 @fragment fn fs(v:V)->@location(0) vec4f{
   var a=1.;
   if(v.box.z<0.){a=textureSampleLevel(atlas,smp,v.uv,0.).a;}
   else{
     let d=abs(v.uv-.5)*v.box.xy-v.box.xy*.5+v.box.z;
     a=1.-smoothstep(-.55,.55,length(max(d,vec2f(0)))+min(max(d.x,d.y),0.)-v.box.z);
   }
   return vec4f(v.tint.rgb,v.tint.a*a);
 }`})
 const pipeline=device.createRenderPipeline({layout:'auto',primitive:{topology:'triangle-strip'},
   vertex:{module,entryPoint:'vs',buffers:[{arrayStride:64,stepMode:'instance',attributes:[0,1,2,3].map(shaderLocation=>({shaderLocation,offset:shaderLocation*16,format:'float32x4'}))}]},
   fragment:{module,entryPoint:'fs',targets:[{format:navigator.gpu.getPreferredCanvasFormat(),blend:{
     color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}}}]}})
 const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
   {binding:0,resource:tex.createView()},{binding:1,resource:device.createSampler({minFilter:'linear',magFilter:'linear'})}]})
 const data=new Float32Array(4096*16),buffer=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST})
 let n=0
 function quad(x,y,w,h,color,r,uv=[0,0,1,1]){
   data.set([x/innerWidth,y/innerHeight,w/innerWidth,h/innerHeight,...color,...uv,w,h,r,0],n);n+=16
 }
 function text(s,x,y,color){
   const start=x
   for(const c of s){
     const a=glyphs.get(c)||glyphs.get('?')
     if(color)quad(x-1.6,y-4,19.5,21.125,color,-1,[a.x/1024,a.y/512,48/1024,52/512])
     x+=a.w*13/32
   }
   return x-start
 }
 function draw(target){
   if(!n)return
   device.queue.writeBuffer(buffer,0,data,0,n)
   const enc=device.createCommandEncoder()
   const pass=enc.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'load',storeOp:'store'}]})
   pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.setVertexBuffer(0,buffer)
   pass.draw(4,n/16);pass.end();device.queue.submit([enc.finish()]);n=0
 }
 function gear(x,y,size,color){quad(x,y,size,size,color,-1,[960/1024,448/512,48/1024,48/512])}
 return {quad,gear,text,width:s=>text(s,0,0),draw}
}
