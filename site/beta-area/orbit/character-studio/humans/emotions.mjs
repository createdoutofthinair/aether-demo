import {reference,smilePose} from './performance-fit.mjs?v=240'
import {lidAnchors} from './lid-anchors.mjs'
const {min,max,abs}=Math
const clip=(x,l=0,h=1)=>Number.isFinite(x)?min(h,max(l,x)):0
const S='mouth-corner-puller',D='mouth-depression',U='mouth-elevation',O='mouth-open',P='mouth-pursing',C='mouth-compression',R='mouth-retraction',L='eye-slit',E='eye-opened-up',B='eye-closure',A='eyebrows-up',I='eyebrows-inner-up',F='eyebrows-down',X='eyebrows-extern-up',N='nose-elevation',W='nose-compression'
export const expressions={
 Neutral:{},
 // Original performance choices, not measured emotion classifiers.
 // Pride uses cheek lift, smile and raised head with an upright torso
 // (Tracy & Robins, as described in UvA ADFES stimulus set contents).
 Admiration:{[S]:.32,[E]:.18,[I]:.14,[X]:.21,[O]:.09},
 Pride:{[S]:.46,[L]:.12,[C]:.07,'mouth-corner-puller-right':.055},
 Desire:{[P]:.12,[S]:.13,[L]:.11,[I]:.06,[O]:.07},
 Love:{[S]:.47,[I]:.14,[L]:.115,[X]:.04},
 Remorse:{[I]:.39,[F]:.18,[D]:.22,[C]:.16,[L]:.07},
 Excitement:{[A]:.36,[E]:.25,[S]:.58,[O]:.31,[X]:.10},
 Gratitude:{[S]:.39,[I]:.27,[L]:.095,[C]:.04},
 Optimism:{[S]:.34,[E]:.095,[X]:.17,'eyebrows-right-up':.09},
 Grief:{[I]:.57,[F]:.23,[L]:.205,[D]:.39,[O]:.11},
 Annoyance:{[F]:.29,[L]:.145,[C]:.21,'mouth-depression-left':.125},
 Approval:{[S]:.235,[L]:.08,'eyebrows-left-extern-up':.085},
 Caring:{[S]:.18,[I]:.25,[L]:.035,[X]:.03},
 Disapproval:{[F]:.29,[D]:.18,[C]:.19,'eyebrows-right-up':.13},
 Nervousness:{[I]:.26,[E]:.13,[R]:.17,[C]:.08,'mouth-corner-puller-left':.1},
 Realization:{[A]:.34,[I]:.08,[E]:.19,[O]:.16,'eyebrows-right-extern-up':.07},
 'Subtle smile':{[S]:.31,[X]:.05},
 'Genuine smile':smilePose(reference),
 Amusement:{[S]:.59,[O]:.13,[X]:.12,[L]:.08},
 Joy:{[S]:.77,[U]:.13,[O]:.28,[L]:.12,[A]:.08},
 Relief:{[S]:.23,[I]:.14,[O]:.08,[L]:.14},
 Affection:{[S]:.39,[I]:.09,[L]:.04},
 Disappointment:{[D]:.25,[I]:.23,[L]:.09,[C]:.11},
 Sadness:{[D]:.34,[I]:.46,[F]:.13,[P]:.07},
 Frustration:{[F]:.45,[C]:.36,[L]:.17,[W]:.12},
 Anger:{[F]:.67,[C]:.45,[L]:.21,[W]:.18,'nose-dilatation':.22},
 Fear:{[I]:.46,[A]:.24,[E]:.37,[R]:.36,[O]:.23,[F]:.12},
 Disgust:{[N]:.44,[W]:.28,[U]:.39,[L]:.14,[F]:.18},
 Curious:{[A]:.25,[E]:.09,[O]:.05,'eyebrows-left-extern-up':.12},
 Concentrating:{[F]:.34,[L]:.14,[C]:.13},
 Thinking:{[F]:.14,[P]:.13,'eyebrows-right-up':.14},
 Confused:{[I]:.27,[F]:.22,'eyebrows-left-up':.24,[O]:.09},
 Surprised:{[A]:.51,[I]:.12,[E]:.34,[O]:.24,[P]:.16},
 Determined:{[F]:.31,[C]:.29,[R]:.09,[L]:.07},
 Listening:{[I]:.11,[E]:.04,[S]:.08},
 Reassuring:{[S]:.36,[I]:.21,[X]:.06},
 Embarrassed:{[S]:.27,[C]:.17,[I]:.17,[L]:.13,'mouth-corner-puller-left':.1},
 Suspicious:{'eyebrows-left-up':.31,'eyebrows-right-down':.28,[L]:.18,'mouth-corner-puller-right':.13},
 Sympathetic:{[I]:.34,[F]:.06,[S]:.13,[D]:.04},
 Uncomfortable:{[R]:.23,[C]:.17,[I]:.22,'mouth-depression-right':.19}
}
export const presetNames=Object.keys(expressions)
for(const [k,v] of Object.entries({Warm:'Subtle smile',Delighted:'Joy',Concern:'Sympathetic',Focus:'Concentrating',Surprise:'Surprised',Skeptical:'Suspicious'}))expressions[k]=expressions[v]
export const controls={guard:1,asymmetry:.035,cheek:1,eyes:1,jaw:1,lip:1,onset:.33,release:.55,idle:0,speechEase:.095,speechLift:.32,speechJaw:1.18}
const cache=new WeakMap()
export function calibration(model){
 if(!model)return
 if(cache.has(model))return cache.get(model)
 const part=model.parts[0],anchors=lidAnchors(model)
 const sides=[0,2].map(i=>{
   const a=anchors[i],b=anchors[i+1],gap=part.pos[a*3+1]-part.pos[b*3+1],delta={}
   for(const t of part.targets)if(!t.offset){
     const y=j=>t.delta[3*t.indices.indexOf(j)+1]||0
     const d=y(a)-y(b)
     if(d)delta[t.key]=d
   }
   return {gap,delta}
 })
 const scale=clip(abs(model.r.at['eye.L'][0]-model.r.at['eye.R'][0])/.064,.85,1.15)
 // Use facing lip surfaces on this mesh, independent of vertex numbering.
 const upper=[],lower=[],eye=model.r.at['eye.L']
 for(let j=0;j<part.v.length;j+=8){
   const x=part.v[j],y=eye[1]-part.v[j+1],z=part.v[j+2]-eye[2]
   if(abs(x)>.004||y<.051||y>.087||z<.021||abs(part.v[j+4])<.74)continue
   ;(part.v[j+4]<0?upper:lower).push(j/8)
 }
 let lip,best=Infinity
 for(const a of upper)for(const b of lower){
   const gap=part.pos[3*a+1]-part.pos[3*b+1]
   if(gap<0||gap>.003)continue
   const score=gap+abs(part.pos[3*a]-part.pos[3*b])+abs(part.pos[3*a+2]-part.pos[3*b+2])-.27*(part.pos[3*b+2]-eye[2])
   if(score>=best)continue
   best=score;lip={a,b,gap,delta:{}}
 }
 if(lip)for(const t of part.targets)if(!t.offset&&t.key.startsWith('mouth')){
   const y=j=>t.delta[3*t.indices.indexOf(j)+1]||0
   const delta=y(lip.a)-y(lip.b)
   if(delta)lip.delta[t.key]=delta
 }
 const result={sides,scale,lip};cache.set(model,result);return result
}
// Rhubarb cues are intervals. Integrate a smooth kernel over each interval,
// so even short consonants contribute continuously at arbitrary playback rates.
const shapes={X:[0,0,0,0],A:[0,0,0,0],B:[.098,0,.19,0],C:[.245,0,.31,0],D:[.46,0,.08,0],E:[.34,.46,0,0],F:[.148,.68,0,0],G:[.052,0,.025,.15],H:[.195,0,.09,0]}
const ease=x=>{x=clip(x);return x*x*(3-2*x)}
function articulate(cues,t,c){
 const r=clip(c.speechEase??.095,.055,.12),lead=.12*r
 // Recover voiced syllables inside broad consonant cues. Interpolate
 // the measured envelope at audio time, independently of facial gain.
 const u=t*25,i=Math.floor(u),track=c.voiceTrack
 const pressure=k=>track?.[k]?.[1]||0
 const accent=clip(pressure(i)+(pressure(i+1)-pressure(i))*(u-i))
 const mass=x=>ease(.5+(x+lead)/(2*r))
 let active='X',total=0,speech=0,seal=0,jaw=0,round=0,wide=0,press=0,dental=0,tongue=0
 for(const {start,end,value} of cues){
   if(t<start-.15||t>end+.15||end<=start)continue
   const f=mass(t-start)-mass(t-end)
   if(t>=start&&t<end)active=value
   if(value==='A')seal=max(seal,ease(1-max(start-t,0)/(.91*r))*ease(1-max(t-end,0)/(.74*r)))
   if(f<=0)continue
   const [a,p,s,v]=shapes[value]||shapes.X
   total+=f
   if(value!=='X')speech+=f
   const extra=value==='B'?.145:value==='F'?.078:'CDEH'.includes(value)?.052:0
   jaw+=(a+extra*accent)*f;round+=p*f;wide+=s*f;press+=v*f
   if(value==='G')dental+=f
   if(value==='H')tongue+=f
 }
 const norm=1/max(1,total)
 return {active,seal,speech:max(seal,speech*norm),jaw:jaw*norm,round:round*norm,wide:wide*norm,press:press*norm,dental:dental*norm,tongue:tongue*norm}
}
const sides=['left','right']
function sideKey(k,s){
 if(/^(eye|eyebrows|nose)-/.test(k))return k.replace('-', '-'+s+'-')
 return k+'-'+s
}
const paired=[S,D,U,R,L,E,B,A,I,F,X,N,'nose-dilatation','mouth-upward-retraction','mouth-depression-retraction']
function blinkAt(time){
 let t=time%37.83
 for(const x of [2.41,6.08,6.49,11.86,15.2,21.04,23.89,28.76,32.1,36.03]){
   const d=t-x,u=clip(1-abs(d)/(d<0?.083:.154))
   if(u)return u*u*(3-2*u)
 }
 return 0
}
export function face(time,mood='Neutral',strength=1,cues=[],stamp=0,custom={},opts={}){
 const c={...controls,...opts},w={},out={},fit=c.fit
 const add=(k,x)=>w[k]=(w[k]||0)+x
 let hits=0
 const {active,speech,seal,jaw,round,wide,press,dental,tongue}=articulate(cues,stamp,c)
 const free=1-seal,lift=clip(c.speechLift??.32,0,1)
 add(O,jaw*clip(c.speechJaw,.5,1.65));add(P,round);add(R,wide);add(C,press)
 // F/V needs lower lip contact with the incisors, not a raised upper lip.
 add(U,.21*lift*dental);add('mouth-eversion',.1*dental)
 add('mouth-part-later',.20*lift*tongue)
 const idle=c.idle||mood!=='Neutral'||cues.length>0||(!c.captured&&c.pose&&Object.values(c.pose).some(v=>v>.001))
 const blink=idle?blinkAt(time):0
 const pose=c.pose||expressions[mood]||{}
 for(const [k,v] of Object.entries(pose))add(k,v*clip(strength)*(k.startsWith('mouth')?1-speech*(k===O?.94:k.startsWith(U)?.88:.59):1))
 if(c.idle){add(I,.014*(1+Math.sin(time*1.41)));add(O,.009*(1+Math.sin(time*1.23)))}
 for(const [k,v] of Object.entries(custom))if(v)w[k]=clip(v)
 const cap=(x,m)=>{if(x>m+.00001)hits++;return clip(x,0,m)}
 const guard=clip(c.guard),limit=(x,m)=>cap(x,1-guard*(1-m))
 out[O]=free*limit((w[O]||0)*(1+(c.jaw-1)*(1-speech)),.79)
 out[C]=.55*seal+free*limit((w[C]||0)*(1-out[O]),.7)
 out[P]=free*limit((w[P]||0)*(1-.66*out[C]),.94)
 for(const [k,v] of Object.entries(w))if(!paired.includes(k)&&!(k in out))out[k]=clip(v)
 out['neck-platysma']=limit((w['neck-platysma']||0)+.09*out[O],.38)
 for(const [i,s] of sides.entries()){
   const key=k=>sideKey(k,s)
   const read=k=>(w[k]||0)*(1+(i?-1:1)*c.asymmetry*([B,E,L].includes(k)?0:1))+(w[key(k)]||0)
   const set=(k,v)=>out[key(k)]=clip(v)
   const smile=limit(read(S)*(1-.69*out[P])*(1-.73*seal),.79*(fit?.scale??1))
   set(S,smile);set(D,limit(read(D)*(1-smile),.62));set(U,free*limit(read(U)*c.lip,.58))
   set(R,free*limit(read(R)*(1-out[P])*(1-.45*smile),.73))
   set(N,limit(read(N),.58));set('nose-dilatation',limit(read('nose-dilatation')+smile*.055,.43))
   set('mouth-upward-retraction',free*limit(read('mouth-upward-retraction')+smile*.15*c.cheek,.55))
   set('mouth-depression-retraction',limit(read('mouth-depression-retraction'),.55))
   const down=limit(read(F),.71),up=limit(read(A)*(1-down),.69)
   set(F,down);set(A,up);set(I,limit(read(I)*(1-up*.6),.66));set(X,limit(read(X)*(1-up*.8),.54))
   const closure=clip(max(blink,read(B))),open=limit(read(E)*c.eyes,.51)
   set(B,closure);set(E,open*(1-closure))
   set(L,limit((read(L)+smile*.16*c.cheek)*c.eyes,.39)*(1-closure)*(1-open))
   const lid=fit?.sides[i]
   if(lid?.gap>.002){
     let loss=0
     for(const [k,v] of Object.entries(lid.delta))if(k!==key(B))loss-=v*(out[k]||0)
     const slitLoss=-lid.delta[key(L)]||0
     if(slitLoss>0&&loss>lid.gap*.23){
       const reduce=min(out[key(L)],(loss-lid.gap*.23)/slitLoss)
       set(L,out[key(L)]-reduce);loss-=reduce*slitLoss;hits++
     }
     const travel=-lid.delta[key(B)]
     if(travel>.001)set(B,cap(closure,(lid.gap-loss)/travel))
   }
 }
 // Preserve the rest seam, allowing contact but no reversed margins.
 if(fit?.lip){
   const {gap,delta}=fit.lip
   let room=gap,closing=0
   for(const [k,d] of Object.entries(delta)){
     const travel=d*(out[k]||0)
     if(travel<0)closing-=travel
     else room+=travel
   }
   if(closing>room){
     for(const [k,d] of Object.entries(delta))if(d<0&&out[k])out[k]*=room/closing
     hits++
   }
 }
 for(const k of paired)out[k]=(out[sideKey(k,'left')]+out[sideKey(k,'right')])*.5
 for(const k of ['mouth-part-later','mouth-eversion','mouth-protusion','mouth-parling'])out[k]=(out[k]||0)*free
 return {profile:c.profile||reference,response:clip(c.response??1,0,1.4),cheek:c.cheek,get:k=>out[k]||0,weights:out,hits,active,jaw:out[O],tongue:tongue*.18*free,seal,dental:dental*free,speech,still:!idle}
}
