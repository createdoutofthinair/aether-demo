import {layout,shift} from './layout.mjs'
const {cos,sin,atan2,round,min,max,hypot,PI}=Math
const rad=PI/180,ice='#ace0ff',white='#f3f9ff',muted='#bdd0e3',ink='#081726',glass='#08172bef'
function overlay(device){
 const canvas=new OffscreenCanvas(1,1),g=canvas.getContext('2d')
 const module=device.createShaderModule({code:`
 @group(0) @binding(0) var layer:texture_2d<f32>;
 @group(0) @binding(1) var scene:texture_2d<f32>;
 @group(0) @binding(2) var glassSampler:sampler;
 @group(0) @binding(3) var<uniform> wheel:vec4f;
 @vertex fn vs(@builtin(vertex_index)i:u32)->@builtin(position) vec4f{
 return vec4f(f32(i&1u)*4.-1.,f32(i>>1u)*4.-1.,0.,1.);}
 @fragment fn fs(@builtin(position)p:vec4f)->@location(0) vec4f{
   let ui=textureLoad(layer,vec2i(p.xy),0);
   if(wheel.z<=0.){return ui;}
   let q=(p.xy-wheel.xy)/wheel.z;
   let r=length(q);
   if(r>1.||ui.a<.02){return ui;}
   let pixel=1./vec2f(textureDimensions(scene));
   let uv=(p.xy-q*(1.4+4.*pow(r,12.)))*pixel;
   var soft=vec3f(0.);
   for(var j=0;j<12;j++){
     let a=f32(j)*2.39996;
     let d=vec2f(cos(a),sin(a))*sqrt(f32(j))*1.55;
     soft+=textureSampleLevel(scene,glassSampler,uv+d*pixel,0.).rgb;
   }
   return vec4f(ui.rgb+(1.-ui.a)*soft/12.,1.);
 }`})
 const mix={srcFactor:'one',dstFactor:'one-minus-src-alpha'}
 const pipe=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',targets:[{format:navigator.gpu.getPreferredCanvasFormat(),blend:{color:mix,alpha:mix}}]}})
 const params=device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
 const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'})
 let tex,group,scene,captured=false
 return {g,wheel(x,y,r){
   const k=canvas.width/innerWidth
   device.queue.writeBuffer(params,0,new Float32Array([x*k,y*canvas.height/innerHeight,r*k,0]))
 },begin(target){
   this.wheel(0,0,0)
   if(!tex||target.width!==canvas.width||target.height!==canvas.height){
     tex?.destroy();scene?.destroy();captured=false;canvas.width=target.width;canvas.height=target.height
     tex=device.createTexture({size:[canvas.width,canvas.height],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT})
     scene=device.createTexture({size:[canvas.width,canvas.height],format:target.format,usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
     group=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[tex.createView(),scene.createView(),sampler,{buffer:params}].map((resource,binding)=>({binding,resource}))})
   }
   g.setTransform(canvas.width/innerWidth,0,0,canvas.height/innerHeight,0,0)
   g.clearRect(0,0,innerWidth,innerHeight)
 },end(target,upload=true){
   if(upload)device.queue.copyExternalImageToTexture({source:canvas},{texture:tex,premultipliedAlpha:true},[canvas.width,canvas.height])
   const enc=device.createCommandEncoder()
   if(!captured){enc.copyTextureToTexture({texture:target},{texture:scene},[target.width,target.height]);captured=true}
   const pass=enc.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'load',storeOp:'store'}]})
   pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.draw(3);pass.end();device.queue.submit([enc.finish()])
 },free(){tex?.destroy();scene?.destroy();scene=tex=null}}
}
export function arrange(env){
 const {device,pose,structure,avatar}=env
 const m=layout(env),layer=overlay(device),g=layer.g
 const undo=[],redo=[],selection=new Set()
 let waiting=false
 let original,raised=false,flight,anchor,mode='',base,menu,buttons=[],drag,grid=true,add=false,angle=15,step=.1,notice='',blocked='',ring,mouse=[0,0],guides=[],version=0,painted=-1
 const storage='aether.orbit.studio.layout.v1'
 const originalRoom=m.snapshot(structure.catalog.filter(o=>m.movable(o.start)).map(o=>m.root(o.start)))
 const sizes={floor:[.05,.1,.25],surface:[.01,.02,.05]}
 const steps={floor:.1,surface:.02}
 const surface=()=>m.parent.has(first().id)?'surface':'floor'
 let saved=[],storageError=false
 function save(layout=false){
   if(layout)saved=[...originalRoom.keys()].map(id=>[id,m.get(id).t]).filter(([,t])=>t.x||t.z||t.a)
   try{
     localStorage.setItem(storage,JSON.stringify({grid,angle,steps,items:saved}))
     storageError=false
   }catch{storageError=true}
 }
 function restore(){
   let data
   try{data=JSON.parse(localStorage.getItem(storage))}catch{storageError=true;return}
   if(!data)return
   if(typeof data.grid==='boolean')grid=data.grid
   if([0,5,15,45,90].includes(data.angle))angle=data.angle
   for(const k of Object.keys(steps))if(sizes[k].includes(data.steps?.[k]))steps[k]=data.steps[k]
   if(!Array.isArray(data.items)||!data.items.length||data.items.length>originalRoom.size)return
   const changes=new Map()
   for(const row of data.items){
     if(!Array.isArray(row))return
     const [id,t]=row
     if(!originalRoom.has(id)||changes.has(id)||!t||![t.x,t.z,t.a].every(Number.isFinite)||hypot(t.x,t.z)>20)return
     changes.set(id,{x:t.x,z:t.z,a:t.a})
   }
   saved=[...changes]
   m.apply(changes);m.sync()
   // A previous session may have moved furniture onto the starting position.
   const a=avatar.state
   if(!env.api.freeSpot(a.x,a.z)){
     for(let r=.25;r<12;r+=.25)for(let i=0;i<32;i++){
       const x=a.x+r*sin(i*PI/16),z=a.z+r*cos(i*PI/16)
       if(env.api.freeSpot(x,z)){a.x=x;a.z=z;return}
     }
   }
 }
 restore()
 const first=()=>m.get([...selection][0])
 const at=(x,y)=>structure.pick(pose,(2*x-innerWidth)/innerHeight,1-2*y/innerHeight)?.target.item
 const selected=o=>o&&selection.has(m.root(o.start))
 const touch=()=>{version++;env.invalidate()}
 function project(x,z,y=0){
   const [u,v,w,a,b,t]=pose
   const f=sin(a)*(x-u)+cos(a)*(z-w),d=f*cos(b)+(y-v)*sin(b)
   if(d<.05)return null
   const k=innerHeight/(2*t*d)
   return [innerWidth/2+k*(cos(a)*(x-u)-sin(a)*(z-w)),innerHeight/2-k*((y-v)*cos(b)-f*sin(b))]
 }
 function plane(x,y,h){
   const [u,v,w,a,b,t]=pose
   const l=(2*x-innerWidth)*t/innerHeight,r=(1-2*y/innerHeight)*t
   const f=cos(b)-r*sin(b),d=(h-v)/(sin(b)+r*cos(b))
   return d>0&&d<30?[u+d*(sin(a)*f+cos(a)*l),w+d*(cos(a)*f-sin(a)*l)]:null
 }
 function viewpoint(){
   raised=!raised
   const [x,z]=m.center(selection),o=first(),h=(o.low+o.high)/2
   const yaw=original[3],dist=m.parent.has(o.id)?.52:1.04
   const aim=[x,h,z],goal=[x-sin(yaw)*dist,Math.min(2.36,h+(m.parent.has(o.id)?1.04:1.88)),z-cos(yaw)*dist]
   const safe=env.clearance.distance(aim,goal)
   const eye=goal.map((v,i)=>aim[i]+(v-aim[i])*safe)
   const dest=raised?[...eye,yaw,atan2(h-goal[1],dist),m.parent.has(o.id)?.46:.88]:original
   flight={start:performance.now(),from:pose.slice(),dest}
   drag=null;touch()
 }
 function animate(now){
   if(waiting&&avatar.state.phase==='idle')begin()
   if(!flight)return
   const t=min(1,max(0,(now-flight.start)/420)),k=t*t*(3-2*t)
   pose.set(flight.from.map((v,i)=>v+(flight.dest[i]-v)*k))
   if(t===1)flight=null
   version++
 }
 function finish(){
   if(original)pose.set(original)
   original=flight=null;raised=false
   waiting=false;mode='';selection.clear();drag=menu=base=ring=null;add=false;buttons=[];notice=blocked='';guides=[]
   layer.free();env.resume();touch()
 }
 function cancel(){if(base){m.apply(base);m.sync()}finish()}
 function commit(){
   if(!base)return finish()
   const after=m.snapshot(selection)
   // Keep the seat's approach reachable after moving it against a wall.
   const seats=[...selection].flatMap(id=>m.get(id).owner.places??[])
   if(seats.length){
     m.sync()
     if(seats.some(p=>!env.api.route(avatar.state.x,avatar.state.z,p.standX,p.standZ))){
       blocked='Leave space in front of the seat';touch();return
     }
   }
   if([...base].some(([id,t])=>after.get(id)!==t)){
     undo.push({before:base,after});if(undo.length>40)undo.shift()
     redo.length=0;m.sync();save(true)
   }
   finish()
 }
 function history(back){
   if(avatar.state.phase!=='idle')return
   const from=back?undo:redo,to=back?redo:undo
   const action=from.at(-1)
   if(!action)return
   const change=back?action.before:action.after
   const reason=m.check(change)
   if(reason==='Leave room for Rowan'||reason==='Leave room for Vacuum'){blocked=reason;touch();return}
   m.apply(change);m.sync();to.push(from.pop());save(true);finish()
 }
 function choose(item){
   if(!item||!m.movable(item.start)){notice='Fixed in place';return}
   const id=m.root(item.start)
   if(selection.has(id)){
     if(selection.size>1)selection.delete(id)
   }else{
     if(first()&&(m.parent.get(id)!==m.parent.get(first().id)||Math.abs(m.get(id).low-first().low)>.06)){notice='Choose items on the same surface';return}
     selection.add(id)
   }
   notice=blocked=''
 }
 function begin(){
   if(avatar.state.phase!=='idle'){
     avatar.stand()
     if(avatar.state.phase!=='idle'){
       waiting=true;notice='Standing up to arrange…';buttons=[];touch();return
     }
   }
   waiting=false
   mode='edit';add=false;base=m.snapshot(selection);original=pose.slice();anchor=m.center(selection)
   step=steps[surface()]
   buttons=[];notice='';blocked='';touch()
 }
 function context(e){
   if(!env.allowed()||e.target.closest?.('#flightDebug'))return
   e.preventDefault();e.stopImmediatePropagation()
   if(mode){
     const hit=buttons.find(b=>inside(b,e.clientX,e.clientY))
     if(hit){hit.run();version++;return}
     if(waiting)return
     if(mode==='edit'){cancel();return}
     if(add||e.shiftKey){choose(at(e.clientX,e.clientY));touch();return}
     finish()
   }
   const {item,buttons:actions}=env.contextActions(e.clientX,e.clientY)
   if(!item&&!actions.length&&!undo.length&&!redo.length&&!saved.length)return
   mouse=[e.clientX,e.clientY];env.pause();mode='menu';menu={item,actions,x:e.clientX,y:e.clientY}
   if(item&&m.movable(item.start))choose(item)
   touch()
 }
 // Sweep the entire gesture in small steps. Never jump across a blocked footprint.
 function propose(source,pivot,dx,dz,turn){
   const steps=max(1,Math.ceil(hypot(dx,dz)/.016),Math.ceil(Math.abs(turn)/(.9*rad)))
   let result
   blocked=''
   for(let j=1;j<=steps;j++){
     const q=j/steps
     const next=new Map([...source].map(([id,t])=>[id,shift(t,pivot,dx*q,dz*q,turn*q)]))
     blocked=m.check(next)
     if(blocked)break
     result=next
   }
   m.apply(result??source);touch()
 }
 function nudge(x,z,t=0){
   notice='';guides=[]
   propose(m.snapshot(selection),m.center(selection),x*step,z*step,t*rad)
 }
 function motion(x,y,free){
   if(!drag)return
   const {pivot,source,kind}=drag
   guides=[];notice=''
   if(kind==='turn'){
     const a=atan2(y-drag.cy,x-drag.cx)
     drag.turn+=atan2(sin(a-drag.a),cos(a-drag.a));drag.a=a
     const degrees=drag.turn/rad
     const snapped=free||!angle?degrees:round(degrees/angle)*angle
     notice=(free||!angle?'Free rotation':'Snapped')+'   '+round(snapped)+'°'
     propose(source,pivot,0,0,snapped*rad)
   }else{
     const p=plane(x,y,drag.h)
     if(!p||!drag.start)return
     const delta=p.map((v,i)=>v-drag.start[i])
     if(!free&&grid){
       for(let i=0;i<2;i++)delta[i]=round(delta[i]/step)*step
       notice='Grid   '+round(step*100)+' cm'
     }
     if(!free){
       for(let i=0;i<2;i++){
         let best=min(.065,step*.42)
         const goal=pivot[i]+delta[i]
         for(const ref of drag.refs){
           const distance=Math.abs(ref[i]-goal)
           if(distance<best&&Math.abs(ref[1-i]-pivot[1-i]-delta[1-i])<3.6){
             best=distance;delta[i]=ref[i]-pivot[i];guides[i]=ref;notice='Centers aligned'
           }
         }
       }
     }
     propose(source,pivot,...delta,0)
     if(!blocked){
       const cm=round(hypot(...delta)*100)
       notice=(notice||'Free move')+'   ·   '+cm+' cm moved'
     }
   }
 }
 const inside=(b,x,y)=>b?.test?b.test(x,y):b&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h
 function pointer(e){
   const x=e.clientX,y=e.clientY
   mouse=[x,y];version++
   e.preventDefault();e.stopImmediatePropagation()
   const hit=buttons.find(b=>inside(b,x,y))
   if(e.type==='pointermove')document.querySelector('#cinema').style.cursor=hit?'pointer':drag?'grabbing':mode==='edit'?'grab':'default'
   if(e.type==='pointermove'){
     if(drag&&e.buttons)motion(x,y,e.altKey)
     return
   }
   if(e.type==='pointerup'||e.type==='pointercancel'){drag=null;guides=[];return}
   if(flight||waiting)return
   if(e.type==='wheel'&&mode==='edit'&&!drag){nudge(0,0,Math.sign(e.deltaY)*(angle||5));return}
   if(e.type!=='pointerdown'||e.button!==0)return
   if(hit){hit.run();return}
   const item=at(x,y)
   if(mode==='menu'){
     if(add||e.shiftKey){choose(item);add=true;touch();return}
     finish();return
   }
   if(e.shiftKey||add){
     if([...base].some(([id,t])=>m.get(id).t!==t)){notice='Place or cancel before changing selection';return}
     choose(item);base=m.snapshot(selection);anchor=m.center(selection);touch();return
   }
   const pivot=m.center(selection),source=m.snapshot(selection)
   if(ring&&Math.abs(hypot(x-ring.x,y-ring.y)-ring.r)<17){
     drag={kind:'turn',source,pivot,cx:ring.x,cy:ring.y,a:atan2(y-ring.y,x-ring.x),turn:0}
   }else if(selected(item)||ring&&hypot(x-ring.x,y-ring.y)<ring.r-12){
     const h=first().low
     const refs=structure.catalog.filter(o=>m.movable(o.start)&&o.start===m.root(o.start)&&!source.has(o.start)&&m.parent.get(o.start)===m.parent.get(first().id)).map(o=>m.center([o.start]))
     drag={kind:'move',pivot,source,h,start:plane(x,y,h),refs}
   }else commit()
 }
 function key(e){
   if(!mode){
     if(env.allowed()&&e.ctrlKey&&e.code==='KeyZ'){e.preventDefault();history(!e.shiftKey);return true}
     return false
   }
   e.preventDefault()
   if(e.key==='Escape')cancel()
   else if(e.key==='Enter'&&!waiting&&!e.repeat){if(mode==='edit')commit();else if(first())begin()}
   else if(mode==='edit'&&!drag){
     if(e.code==='KeyG'){grid=!grid;save()}
     if(e.code==='KeyV')viewpoint()
     if(e.key==='ArrowRight')nudge(1,0)
     if(e.key==='ArrowLeft')nudge(-1,0)
     if(e.key==='ArrowUp')nudge(0,1)
     if(e.key==='ArrowDown')nudge(0,-1)
     if(e.code==='KeyR')nudge(0,0,(angle||5)*(e.shiftKey?-1:1))
   }
   version++;return true
 }
 function box(x,y,w,h,r,color){
   g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=color;g.fill()
 }
 function label(str,x,y,color=white,size=13,align='center',weight=550){
   g.font=weight+' '+size+'px "Segoe UI", sans-serif';g.textAlign=align;g.textBaseline='middle'
   g.fillStyle=color;g.fillText(str,x,y)
 }
 function button(str,x,y,w,run,on=false){
   const b={x,y,w,h:33,run}
   buttons.push(b)
   box(x,y,w,33,10,on?ice:inside(b,...mouse)?'#365e85':'#203650')
   label(str,x+w/2,y+16,on?ink:white)
 }
 function line(points,color,width=1,fill){
   if(points.some(p=>!p))return
   g.beginPath();for(const p of points)g.lineTo(...p)
   if(fill){g.closePath();g.fillStyle=fill;g.fill()}
   g.strokeStyle=color;g.lineWidth=width;g.stroke()
 }
 function panel(x,y,w,h){
   g.shadowColor='#0006';g.shadowBlur=22;box(x,y,w,h,18,glass);g.shadowBlur=0
   g.strokeStyle='#c1e2ff40';g.lineWidth=1;g.stroke()
 }
 function drawMenu(W,H){
   const {item}=menu
   const choices=[]
   const option=(label,run,icon,on=false)=>choices.push({label,run,icon,on})
   if(first()){
     option('Move & turn',begin,'M0 -12V12M-12 0H12M-4 -8L0 -12L4 -8M-4 8L0 12L4 8M-8 -4L-12 0L-8 4M8 -4L12 0L8 4')
     option(add?'Adding':'Add items',()=>{add=!add;notice=''},'M-11 -7H4V9H-11Z M9 -12V-2M4 -7H14',add)
   }
   if(item&&selection.size<2)option('Inspect',()=>{finish();structure.examine(item)},'M7 -2A9 9 0 1 1 -11 -2A9 9 0 1 1 7 -2M5 5L12 12M-6 -2H2M-2 -6V2')
   if(selection.size<2)for(const o of menu.actions){
     const path=['Off','Dim','On'].includes(o.label)?'M-4 6C-4 1 -9 2 -9 -4A9 9 0 0 1 9 -4C9 2 4 1 4 6ZM-3 10H3':
       o.label.startsWith('Face')?'M-10 3A10 10 0 1 1 4 9M-10 -4V4L-3 1':'M-10 0H10M3 -7L10 0L3 7'
     option(o.label,()=>{finish();o.run()},path,o.on)
   }
   if(avatar.state.phase==='idle'){
     if(undo.length)option('Undo',()=>history(true),'M-4 -11L-12 -4L-4 3M-12 -4H3A7 7 0 0 1 3 10H-4')
     if(redo.length)option('Redo',()=>history(false),'M4 -11L12 -4L4 3M12 -4H-3A7 7 0 0 0 -3 10H4')
     if(saved.length&&!undo.length)option('Reset room',()=>{
       const before=new Map(saved),after=new Map(saved.map(([id])=>[id,originalRoom.get(id)]))
       const reason=m.check(after)
       if(reason.startsWith('Leave room for')){blocked=reason;touch();return}
       m.apply(after);m.sync();undo.push({before,after});redo.length=0;save(true);finish()
     },'M-12 0L0 -11L12 0M-9 -2V10H9V-2')
   }
   option('Close',cancel,'M-8 -8L8 8M8 -8L-8 8')
   const radius=min(choices.length>5?201:177,(min(W,H)-24)/2),inner=radius*.425
   const cx=max(radius+10,min(W-radius-10,menu.x)),cy=max(radius+10,min(H-radius-10,menu.y))
   const arc=2*PI/choices.length,scale=radius/177
   const pointer=(x,y)=>atan2(y-cy,x-cx)
   const circle=(r,color,w)=>{g.beginPath();g.arc(0,0,r,0,2*PI);g.strokeStyle=color;g.lineWidth=w;g.stroke()}
   layer.wheel(cx,cy,radius+4)
   g.save();g.translate(cx,cy)
   g.beginPath();g.arc(0,0,radius+4,0,2*PI)
   g.shadowBlur=22;g.shadowColor='#001427bb';g.fillStyle='#04112036';g.fill();g.shadowBlur=0
   circle(radius+4,'#a4d8ee88',1);circle(radius-3,'#70bdd466',1)
   for(let j=0;j<120;j++){
     g.rotate(PI/60)
     line([[0,-radius],[0,-radius+(j%5?2:5)]],j%5?'#b8e4ff55':'#a3ebffbb')
   }
   let active
   choices.forEach((o,i)=>{
     const a=-PI/2+i*arc,l=a-arc/2+.015,r=a+arc/2-.015
     const test=(x,y)=>{
       const d=hypot(x-cx,y-cy),t=pointer(x,y)-a
       return d>inner&&d<radius&&Math.abs(atan2(sin(t),cos(t)))<arc/2
     }
     buttons.push({test,run:o.run})
     const hot=test(...mouse)
     if(hot)active=o
     const color=hot?'#ffbf57':o.label==='Close'?'#d9eaff':'#65ecff'
     const fill=g.createRadialGradient(0,0,inner,0,0,radius)
     fill.addColorStop(0,hot?'#6433089c':'#04162595')
     fill.addColorStop(.82,hot?'#b165145e':o.on?'#13687d90':'#0925396b')
     fill.addColorStop(1,hot?'#eb973bb0':'#23556d93')
     g.beginPath();g.arc(0,0,radius-7,l,r);g.arc(0,0,inner+3,r,l,true);g.closePath()
     g.fillStyle=fill;g.fill();g.lineWidth=hot?2.5:1.2;g.strokeStyle=color
     g.save();g.clip()
     const shine=g.createLinearGradient(-radius*.5,-radius,radius*.5,radius)
     shine.addColorStop(0,'#e5faff48');shine.addColorStop(.34,'#c7eaff14')
     shine.addColorStop(.35,'#c7eaff00');shine.addColorStop(1,'#72ceff12')
     g.fillStyle=shine;g.fillRect(-radius,-radius,2*radius,2*radius);g.restore()
     g.shadowColor=color;g.shadowBlur=hot?12:3;g.stroke()
     const x=cos(a)*radius*.69,y=sin(a)*radius*.69
     g.save();g.translate(x,y-10*scale);g.scale(scale,scale);g.lineWidth=1.8;g.lineJoin=g.lineCap='round'
     g.stroke(new Path2D(o.icon));g.restore();g.shadowBlur=0
     g.shadowColor='#001020';g.shadowBlur=5
     label(o.label,x,y+16*scale,hot?'#fff5d4':white,min(14,13*scale), 'center',650);g.shadowBlur=0
   })
   g.beginPath();g.arc(0,0,inner,0,2*PI);g.fillStyle='#051322bf';g.fill()
   circle(inner,active?'#ffba58':'#8bdcf8',1.3);circle(inner-5,'#87dfff42',1)
   const title=selection.size>1?selection.size+' selected':first()?.title??item?.title??'Room layout'
   label('O R B I T',0,-24*scale,active?'#ffc372':ice,10*scale)
   line([[-inner*.58,-12*scale],[inner*.58,-12*scale]],'#a9d8fa55')
   const message=blocked||notice||(waiting?'Standing up':active?.label||title)
   const words=message.split(' '),rows=['']
   g.font='600 '+13*scale+'px Segoe UI'
   for(const word of words){
     if(g.measureText(rows.at(-1)+' '+word).width>inner*1.65)rows.push('')
     rows[rows.length-1]=(rows.at(-1)+' '+word).trim()
   }
   rows.forEach((v,i)=>label(v,0,(10+(i-(rows.length-1)/2)*16)*scale,white,13*scale))
   if(add)label('Multi-select',0,37*scale,ice,10*scale)
   g.restore()
 }
 function paint(target){
   const W=innerWidth,H=innerHeight
   if(painted===version&&layer.g.canvas.width===target.width&&layer.g.canvas.height===target.height){layer.end(target,false);return}
   painted=version;buttons=[];layer.begin(target)
   const pivot=selection.size?m.center(selection):null
   const h=first()?.low??0
   const color=blocked?'#ffb088':ice
   if(mode==='edit'&&grid){
     const p=m.bounds([...selection].flatMap(id=>m.polygon(m.get(id))))
     const range=min(2.4,max(step*9,max(p[2]-p[0],p[3]-p[1])*.7+.25))
     const gap=max(step,range/30),n=Math.ceil(range/gap)
     for(let i=-n;i<=n;i++){
       const [x,z]=anchor.map((v,j)=>v+round((pivot[j]-v)/gap)*gap),d=i*gap
       const tint=i===0?'#b0e2ffae':i%5?'#caeaff36':'#caeaff6a'
       line([project(x+d,z-range,h),project(x+d,z+range,h)],tint)
       line([project(x-range,z+d,h),project(x+range,z+d,h)],tint)
     }
   }
   for(const id of selection){
     const o=m.get(id)
     line(m.polygon(o).map(([x,z])=>project(x,z,o.low+.008)),color,2,color+'24')
   }
   if(mode==='menu')drawMenu(W,H)
   else{
     for(const ref of guides)if(ref){
       g.setLineDash([6,4]);line([project(...pivot,h),project(...ref,h)],'#fff0af',3);g.setLineDash([])
     }
     const mid=project(...pivot,(first().low+first().high)*.5)
     const r=min(91,W*.17,H*.13)
     const x=max(r+10,min(W-r-10,mid?.[0]??W/2)),y=max(86+r,min(H-r-130,mid?.[1]??H/2))
     ring={x,y,r}
     if(mid&&hypot(mid[0]-x,mid[1]-y)>10)line([mid,[x,y]],color,2)
     g.save();g.translate(x,y)
     function circle(r,color,w){g.beginPath();g.arc(0,0,r,0,2*PI);g.strokeStyle=color;g.lineWidth=w;g.stroke()}
     circle(r,'#06162cca',14);circle(r,color,2)
     for(let i=0;i<360;i+=angle||15){
       const a=i*rad,l=i%90?4:9
       line([[cos(a)*(r-l),sin(a)*(r-l)],[cos(a)*(r+4),sin(a)*(r+4)]],color,i%90?1.5:3)
     }
     const a=first().t.a
     g.save();g.rotate(a);box(-10,-r-10,20,20,10,color);box(-4,-r-4,8,8,4,ink);g.restore()
     box(-24,-24,48,48,24,glass);circle(23,color,2)
     for(let i=0;i<4;i++){g.rotate(PI/2);line([[0,0],[0,-14],[-4,-10],[0,-14],[4,-10]],white,2)}
     box(-32,32,64,24,12,glass);label(round(a/rad)%360+'°',0,44,color)
     g.restore()
     const title=selection.size===1?first().title:selection.size+' items'
     const note=blocked||(add?'Click more items on this surface':notice||'Drag center to move  ·  Drag ring to rotate')
     const tw=min(W-14,400),tx=(W-tw)/2
     panel(tx,12,tw,63);label(title,W/2,31,white,16);label(note,W/2,55,color,13)
     const bw=min(W-12,552),bx=(W-bw)/2,by=H-111
     panel(bx,by,bw,100)
     function row(items,y){
       const unit=(bw-18)/items.length
       items.forEach(([s,run,on],i)=>button(s,bx+12+i*unit,by+y,unit-6,run,on))
     }
     row([[grid?'Grid on':'Grid off',()=>{grid=!grid;save()},grid],[round(step*100)+' cm',()=>{const k=surface(),options=sizes[k];step=steps[k]=options[(options.indexOf(step)+1)%options.length];save()}],[angle?angle+'° snap':'Free turn',()=>{angle=({15:45,45:90,90:0,0:5,5:15})[angle];save()}],['Add items',()=>add=!add,add],[raised?'View back':'Top view',viewpoint,raised]],12)
     row([['Cancel',cancel],['Reset',()=>{m.apply(base);notice=blocked='';touch()}],['Place',commit,true]],55)
   }
   layer.end(target)
 }
 return {animate,get waiting(){return waiting},get active(){return !!mode},pointer,key,context,paint,cancel}
}
