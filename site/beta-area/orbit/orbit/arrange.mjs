import {layout,shift} from './layout.mjs'
const {cos,sin,atan2,round,min,max,hypot,PI}=Math
const rad=PI/180,ice='#ace0ff',white='#f3f9ff',muted='#bdd0e3',ink='#081726',glass='#08172bef'
function overlay(device){
 const canvas=new OffscreenCanvas(1,1),g=canvas.getContext('2d')
 const module=device.createShaderModule({code:`
 @group(0) @binding(0) var layer:texture_2d<f32>;
 @vertex fn vs(@builtin(vertex_index)i:u32)->@builtin(position) vec4f{
 return vec4f(f32(i&1u)*4.-1.,f32(i>>1u)*4.-1.,0.,1.);}
 @fragment fn fs(@builtin(position)p:vec4f)->@location(0) vec4f{return textureLoad(layer,vec2i(p.xy),0);}`})
 const mix={srcFactor:'one',dstFactor:'one-minus-src-alpha'}
 const pipe=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',targets:[{format:navigator.gpu.getPreferredCanvasFormat(),blend:{color:mix,alpha:mix}}]}})
 let tex,group
 return {g,begin(target){
   if(!tex||target.width!==canvas.width||target.height!==canvas.height){
     tex?.destroy();canvas.width=target.width;canvas.height=target.height
     tex=device.createTexture({size:[canvas.width,canvas.height],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT})
     group=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:tex.createView()}]})
   }
   g.setTransform(canvas.width/innerWidth,0,0,canvas.height/innerHeight,0,0)
   g.clearRect(0,0,innerWidth,innerHeight)
 },end(target,upload=true){
   if(upload)device.queue.copyExternalImageToTexture({source:canvas},{texture:tex,premultipliedAlpha:true},[canvas.width,canvas.height])
   const enc=device.createCommandEncoder(),pass=enc.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'load',storeOp:'store'}]})
   pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.draw(3);pass.end();device.queue.submit([enc.finish()])
 },free(){tex?.destroy();tex=null}}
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
     if(mode==='edit'||waiting){cancel();return}
     if(add||e.shiftKey){choose(at(e.clientX,e.clientY));touch();return}
     finish()
   }
   const {item,buttons:actions}=env.contextActions(e.clientX,e.clientY)
   if(!item&&!actions.length&&!undo.length&&!redo.length&&!saved.length)return
   env.pause();mode='menu';menu={item,actions,x:e.clientX,y:e.clientY}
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
 const inside=(b,x,y)=>b&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h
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
   }else notice='Drag the center to move or the ring to turn'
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
   const actions=selection.size===1&&item&&selected(item)||!selection.size?menu.actions:[]
   const can=!!first(),w=262,h=(can?216:170)+43*Math.ceil(actions.length/3)
   const x=max(8,min(W-w-8,menu.x+12)),y=max(8,min(H-h-8,menu.y+10))
   panel(x,y,w,h)
   label(selection.size>1?selection.size+' items selected':first()?.title??item?.title??'Room layout',x+16,y+24,white,16,'left')
   label(blocked||notice||(can?(add?'Click pieces to add or remove':'Shift-click to select more'):'Fixed in place'),x+16,y+49,muted,12,'left')
   if(waiting)return
   let top=y+67
   if(can){
     button('Move & turn',x+12,top,130,begin,true)
     button(add?'Adding  ✓':'Add items',x+148,top,102,()=>{add=!add;notice=''},add)
     top+=44
   }
   for(let j=0;j<actions.length;j+=3){
     const row=actions.slice(j,j+3),unit=244/row.length
     row.forEach(({label,run,on},i)=>button(label,x+12+unit*i,top,unit-6,()=>{finish();run()},on))
     top+=43
   }
   if(item)button('Inspect',x+12,top,114,()=>{finish();structure.examine(item)})
   button('Close',x+132,top,118,cancel)
   top+=43
   if(undo.length&&avatar.state.phase==='idle')button('Undo',x+12,top,114,()=>history(true))
   if(redo.length&&avatar.state.phase==='idle')button('Redo',x+132,top,118,()=>history(false))
   if(saved.length&&!undo.length&&avatar.state.phase==='idle'){
     button('Reset room',x+12,top,114,()=>{
       const before=new Map(saved)
       const after=new Map(saved.map(([id])=>[id,originalRoom.get(id)]))
       const reason=m.check(after)
       if(reason.startsWith('Leave room for')){blocked=reason;touch();return}
       m.apply(after);m.sync()
       undo.push({before,after});redo.length=0;save(true);finish()
     })
   }else if((!undo.length&&!redo.length)||avatar.state.phase!=='idle')label(storageError?'Storage unavailable':'Saved in this browser',x+131,top+14,muted,12)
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
