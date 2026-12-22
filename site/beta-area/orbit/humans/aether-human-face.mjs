// AetherHuman.1 facial controls shared by live playback and GLB baking.
const {min,max}=Math
export const expressions={
 Neutral:{},Warm:{'mouth-corner-puller':.77,'eye-slit':.22,'eyebrows-extern-up':.26},
 Delighted:{'mouth-corner-puller':.92,'mouth-elevation':.35,'eye-slit':.45,'eyebrows-up':.45,'mouth-open':.20},
 Concern:{'eyebrows-inner-up':.98,'eyebrows-down':.45,'mouth-depression':.57,'neck-platysma':.27},
 Focus:{'eyebrows-down':.93,'eye-slit':.44,'mouth-compression':.4,'nose-compression':.37},
 Surprise:{'eye-opened-up':.87,'eyebrows-up':.96,'eyebrows-inner-up':.45,'mouth-open':.43,'mouth-pursing':.14},
 Skeptical:{'eyebrows-left-up':1,'eyebrows-right-down':.72,'mouth-corner-puller-right':.6,'nose-right-elevation':.28},
 Disgust:{'nose-elevation':.8,'nose-compression':.55,'mouth-elevation':.64,'eye-slit':.25}
}
// Rhubarb cues, blend radius bounded by the neighbouring phoneme duration.
const shapes={X:[0,0,0,0],A:[0,0,0,.62],B:[.085,0,.32,0],C:[.29,0,.50,0],D:[.71,0,.12,0],E:[.41,.63,0,0],F:[.135,.91,0,0],G:[.06,0,.09,.26],H:[.24,0,.16,0]}
export function face(time,mood='Neutral',strength=1,cues=[],stamp=0,custom={}){
 const weights={}
 const put=(k,w)=>{weights[k]=(weights[k]||0)+w}
 let active='X',jaw=0
 for(const cue of cues){
   const {start,end,value}=cue
   if(stamp<start-.045||stamp>end+.045)continue
   const f=min(1,max(0,(stamp-start+.045)/.09),max(0,(end-stamp+.045)/.09))
   const [a,p,s,c]=shapes[value]||shapes.X
   jaw+=a*f
   put('mouth-open',a*f);put('mouth-pursing',p*f);put('mouth-retraction',s*f);put('mouth-compression',c*f)
   if(value==='G')put('mouth-elevation',.38*f)
   if(value==='H')put('mouth-part-later',.24*f)
   if(stamp>=start&&stamp<end)active=value
 }
 for(const [k,v] of Object.entries(expressions[mood]))put(k,v*strength*(cues.length&&k.startsWith('mouth')?.42:1))
 const phase=time%5
 const close=d=>{
   const a=min(1,max(0,1-Math.abs(d)/(d<0?.083:.151)))
   return a*a*(3-2*a)
 }
 const blink=max(close(phase-1.42),close(phase-4.69))
 put('eye-closure',blink)
 for(const [k,v] of Object.entries(custom))if(v)weights[k]=v
 if(active==='A'){
   weights['mouth-open']=0
   weights['mouth-corner-puller']=(weights['mouth-corner-puller']||0)*.24
   weights['mouth-compression']=max(.51,weights['mouth-compression']||0)
 }
 // Couple smile to cheek lift and soften the lower lids during a squint.
 const smile=weights['mouth-corner-puller']||0
 if(smile&&blink<.8){
   put('eye-slit',smile*.19*(1-blink))
   put('nose-dilatation',smile*.1)
 }
 if(jaw>.2)put('neck-platysma',.12*jaw)
 const get=k=>min(1,(weights[k]||0)+(weights[k.replace(/-(left|right)\b/,'')]||0)*(k.includes('-left')||k.includes('-right')?1:0))
 return {get,active,jaw:get('mouth-open'),tongue:active==='H'?.18:0}
}
