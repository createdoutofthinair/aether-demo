import {gpuControls} from '../gpu-controls.mjs'
export function controls(device,film,climate,showSettings){
 const {text,width,quad,draw,gear}=gpuControls(device)
 const beta=document.documentElement.hasAttribute('data-beta')
 const el=s=>document.querySelector(s)
 const hint=el('#hint'),action=el('#action'),nav=el('nav')
 const ink=[.05,.12,.15,1],white=[.94,.99,.99,1],mint=[.67,.87,1,1],panel=[.055,.10,.17,.94]
 let hits=[],mx=-1,my=-1,menu,drag,pressed,overHint=false
 const inside=({x,y,w,h})=>mx>=x&&mx<x+w&&my>=y&&my<y+h
 function pointer(e){
   if(e.target.id==='flightDebug'&&!pressed)return
   mx=e.clientX;my=e.clientY
   const hit=hits.findLast(inside)
   if(e.type==='pointermove'){
     if(drag)drag(mx)
     if(e.buttons&&!pressed)return
     if(!!hit?.hint!==overHint){
       overHint=!!hit?.hint
       if(overHint)hint.onpointerenter()
       else hint.onpointerleave()
     }
     document.body.style.cursor=hit?'pointer':''
     el('#cinema').style.cursor=hit?'pointer':e.buttons?'grabbing':'grab'
     if(hit||pressed)e.stopImmediatePropagation()
   }else if(e.type==='pointerdown'){
     if(climate.open&&!hit){climate.open=false;pressed=true;e.stopImmediatePropagation();return}
     if(e.button!==0||(!hit&&!menu))return
     pressed=true;drag=hit?.slide
     e.stopImmediatePropagation();e.preventDefault()
     const old=menu;menu=null
     if(hit?.select&&old!==hit.select)menu=hit.select
     else hit?.run?.(mx)
     if(hit?.label==='Inspect'){pressed=overHint=false;hits=[]}
   }else if(pressed){
     e.stopImmediatePropagation();drag=null;pressed=false
   }
 }
 for(const type of ['pointermove','pointerdown','pointerup','pointercancel'])addEventListener(type,pointer,true)
 addEventListener('dblclick',e=>{if(hits.some(inside))e.stopImmediatePropagation()},true)
 function item(node,accent=false){
   const select=node.options?node:null
   return {label:select?node.selectedOptions[0].text+'  ›':node.textContent,
     select,accent:accent||node.classList.contains('active'),run:()=>node.click()}
 }
 function row(items,x,y,isHint=false){
   const w=items.reduce((sum,o)=>sum+width(o.label)+24,8)
   x=Math.max(4,Math.min(x??(innerWidth-w)/2,innerWidth-w-4))
   y=Math.max(4,Math.min(innerHeight-48,y))
   const bg={x,y,w,h:44,hint:isHint}
   hits.push(bg);quad(x,y,w,44,panel,13)
   x+=6
   for(const o of items){
     const w=width(o.label)+20
     const hit={...o,x,y:y+6,w,h:32,hint:isHint}
     if(o.run){
       hits.push(hit)
       quad(x,y+6,w,32,inside(hit)||(o.select&&o.select===menu)?white:o.accent?mint:[.19,.28,.31,.8],8)
     }
     text(o.label,x+10,y+15,o.run&&(inside(hit)||o.accent||(o.select&&o.select===menu))?ink:white)
     x+=w+4
   }
 }
 return target=>{
   hits=[]
   const d=film.deck
   if(d?.recording||d?.hideUI){menu=null;return}
   if(d){
     row([item(el('#sequence'),true),item(d.modes),item(d.picks),item(el('#leave'))],null,14)
     const buttons=[d.pause,d.slow,d.loop,d.hd,d.full].filter(b=>!b.hidden).map(b=>item(b,b===d.full))
     const y=innerHeight-62
     row(buttons,null,y)
     const w=Math.min(innerWidth-32,760),x=(innerWidth-w)/2
     quad(x,y-42,w,36,panel,10);text(d.status.textContent,x+12,y-31,white)
     const start=x+114,len=w-130
     const slide=v=>{d.seek.value=(v-start)/len*d.seek.max;d.seek.oninput()}
     hits.push({x:start-6,y:y-42,w:len+12,h:36,run:slide,slide})
     quad(start,y-26,len,4,[.38,.47,.49,1],2)
     const pos=len*d.seek.value/d.seek.max
     quad(start,y-26,pos,4,mint,2);quad(start+pos-6,y-30,12,12,mint,6)
     const clips=[...d.clips.querySelectorAll('button,a')]
     row(clips.length?clips.map(b=>item(b,true)):[{label:d.clips.textContent||'H hides controls  ·  Esc stops recording  ·  '+el('#production small').textContent}],null,y-92)
   }else if(!nav.style.display){
     const icon={x:innerWidth-60,y:16,w:44,h:44,run:showSettings}
     hits.push(icon)
     quad(icon.x,icon.y,44,44,[.82,.93,1,.4],22)
     quad(icon.x+1,icon.y+1,42,42,inside(icon)?[.20,.38,.55,.95]:[.05,.085,.13,.86],21)
     gear(icon.x+11,icon.y+11,22,white)
     if(inside(icon)){
       quad(icon.x-70,66,114,31,panel,10)
       text('Settings   ·   Q',icon.x-55,74,white)
     }
     if(!beta){
       const tools=[item(el('nav a')),item(el('nav select')),item(el('#watch').hidden?el('#close'):el('#watch')),item(el('#film'),true)]
       if(!el('#actions').hidden)tools.push(item(el('#actions a')))
       if(innerWidth>950)tools.push({label:el('nav small').textContent})
       row(tools,14,14)
     }
     if(!action.hidden)row([{label:action.querySelector('span').textContent}],null,innerHeight-66)
     if(!hint.hidden){
       const name=hint.firstChild.textContent,cmd=hint.lastChild
       const cyan=[.49,.92,1,1],w=Math.max(width(name),width(cmd.textContent))+76,h=58
       const x=Math.min(innerWidth-w-8,Math.max(8,parseFloat(hint.style.left)-18))
       const y=Math.min(innerHeight-h-8,Math.max(8,parseFloat(hint.style.top)+13))
       const hit={x,y,w,h,hint:true,run:()=>cmd.click()}
       hits.push(hit)
       quad(x-1,y-1,w+2,h+2,[.41,.84,1,.56],14)
       quad(x,y,w,h,inside(hit)?[.06,.22,.31,.98]:[.025,.075,.13,.94],13)
       quad(x+7,y+14,3,30,cyan,2)
       quad(x+21,y+13,21,32,cyan,11)
       quad(x+23,y+15,17,28,[.05,.14,.21,1],9)
       quad(x+23,y+15,8,12,cyan,4)
       quad(x+30,y+14,2,13,ink,1)
       text(name,x+55,y+10,[.71,.82,.91,1])
       text(cmd.textContent+'  ›',x+55,y+32,cyan)
     }
   }
   if(d)climate.open=false
   if(climate.open){
     const w=Math.min(288,innerWidth-16),h=104
     const x=Math.max(8,Math.min(innerWidth-w-8,climate.x-w/2))
     const y=Math.max(8,Math.min(innerHeight-h-8,climate.y+14))
     const left=x+19,len=w-38,pos=climate.strength*len
     const slide=v=>climate.set(Math.round(100*Math.max(0,Math.min(1,(v-left)/len)))/100)
     hits.push({x,y,w,h},{x:x+w-42,y,w:42,h:40,run:()=>climate.open=false},
       {x,y:y+37,w,h:42,run:slide,slide})
     quad(x,y,w,h,panel,15)
     text('Room lights',x+17,y+15,white)
     text(Math.round(climate.strength*100)+'%',x+w-91,y+15,mint)
     text('×',x+w-25,y+15,white)
     quad(left,y+55,len,5,[.28,.39,.42,1],2.5)
     if(pos>0)quad(left,y+55,pos,5,mint,2.5)
     quad(left+pos-8,y+49.5,16,16,white,8)
     text('Off',left,y+76,white);text('Full',left+len-23,y+76,white)
   }
   const anchor=hits.find(h=>menu&&h.select===menu)
   if(anchor){
     const opts=[...menu.options],w=Math.max(...opts.map(o=>width(o.text)))+32
     const x=Math.min(innerWidth-w-4,anchor.x)
     const top=62
     quad(x,top,w,opts.length*33+8,panel,10)
     opts.forEach((opt,i)=>{
       const y=top+4+i*33,hit={x,y,w,h:33,run:()=>{const s=opt.parentElement;s.selectedIndex=i;s.onchange?.()}}
       hits.push(hit)
       if(inside(hit))quad(x+4,y,w-8,32,[.2,.35,.37,1],7)
       text(opt.text,x+14,y+9,opt.selected?mint:white)
     })
   }else menu=null
   draw(target)
 }
}
