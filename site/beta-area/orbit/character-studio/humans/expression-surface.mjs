import {sculpt,reference} from './performance-fit.mjs?v=240'
// Millimetre-space corrective masks, evaluated once per fit. Keep seam duplicates
// together and smooth only the animated displacement, never the neutral mesh.
export function expressionSurface(model,fit){
 const p=model.parts[0],{v,ind}=p,eye=model.r.at['eye.L']
 const seam=fit.lip?1000*(eye[1]-(p.pos[fit.lip.a*3+1]+p.pos[fit.lip.b*3+1])*.5):68
 const shapes=sculpt(model,fit,seam)
 const count=v.length/8,ring=new Map(),sample=[],tri=[],sum=new Float32Array(count*3),lookup=new Int32Array(count),groups=new Map()
 const bell=(x,y)=>Math.max(0,1-x*x-y*y)**2
 for(let i=0;i<count;i++){
   const j=i*8,x=Math.abs(v[j])*1000,y=(eye[1]-v[j+1])*1000,z=(v[j+2]-eye[2])*1000
   if(z< -12||x>72||y< -30||y>118)continue
   const tag=[0,1,2].map(a=>Math.round(v[j+a]*1e6)).join(',')
   if(!groups.has(tag))groups.set(tag,i)
   const id=lookup[i]=groups.get(tag)
   if(!ring.has(id))ring.set(id,new Set())
   const dx=x/fit.scale,dy=y-seam,front=Math.min(1,Math.max(0,(z-3)/16))
   const lip=bell(dx/28,(Math.abs(dy)-5)/5)*front
   const corner=bell((dx-24)/17,dy/15)*front
   const fold=bell((dx-17-(dy+20)*.48)/7,(dy+12)/21)*front
   const cheek=bell((dx-36)/27,(y-26)/17)
   const lid=bell((dx-32)/20,(y-14)/5)
   const weight=Math.max(corner,lip,cheek,lid,bell((dx-29)/30,(y+12)/16),bell(dx/20,(dy+20)/20))
   sample.push({i,j,id,arch:bell((dx-14)/15,(dy+4)/9)*front,lip,corner,fold,cheek,lid,weight,dy,side:v[j]>0?0:1})
 }
 for(let i=0;i<ind.length;i+=3){
   const a=ind[i],b=ind[i+1],c=ind[i+2]
   if(!lookup[a]&&!lookup[b]&&!lookup[c])continue
   tri.push(a,b,c)
   for(const [x,y] of [[a,b],[b,c],[c,a]])if(lookup[x]&&lookup[y]){
     ring.get(lookup[x]).add(y);ring.get(lookup[y]).add(x)
   }
 }
 const saved=new Float32Array(v.length)
 const moving=sample.filter(a=>a.corner||a.lip||a.cheek||a.fold||a.arch||a.lid)
 function correct(live,f){
   const jaw=f.jaw,free=1-(f.seal||0),blink=f.get('eye-closure'),purse=f.get('mouth-pursing')
   const sides=['left','right'].map(s=>[f.get('mouth-corner-puller-'+s),f.get('mouth-depression-'+s),f.get('eye-'+s+'-slit')])
   const drive=Math.max(jaw,purse,...sides.flat(),f.get('eyebrows-down'),f.get('nose-elevation'),f.get('mouth-elevation'))
   if(!drive)return 0
   saved.set(live)
   for(const a of moving){
     const {j,side,id,arch,corner,lip,dy,fold,cheek,lid}=a
     const [smile,sad,squint]=sides[side],lift=smile*(f.cheek??1),roll=free*lip*(.5*smile+.52*jaw+.6*purse)
     if(corner>0&&free){
       const neighbors=ring.get(id)
       for(let k=j;k<j+3;k++){
         let total=0,mass=0
         for(const b of neighbors){
           const o=b*8
           if((v[o+1]-eye[1]+seam*.001)*dy>.000001)continue
           const wt=Math.max(0,v[j+3]*v[o+3]+v[j+4]*v[o+4]+v[j+5]*v[o+5])
           total+=wt*(saved[o+k-j]-v[o+k-j]);mass+=wt
         }
         if(mass>.01)live[k]+=free*corner*.55*Math.max(-.0014,Math.min(.0014,total/mass-(saved[k]-v[k])))
       }
     }
     // Pull the commissure up and slightly inward, keeping the centre contact pair fixed.
     const open=free*Math.min(1,jaw*6+smile)
     live[j]+=(side?1:-1)*.00145*corner*smile
     live[j+1]+=.001*(1.18*corner*(smile-sad*.72)+.66*roll*Math.sign(dy)+.62*arch*smile*open+.48*lift*cheek+1.14*lid*(lift+squint)*(1-blink))
     live[j+2]+=.001*(2.1*roll+.65*corner*(smile+sad)+.6*lift*cheek-.48*fold*smile)
   }
   shapes.apply(live,f.profile?f:{...f,profile:reference})
   if(fit.lip){
     const a=fit.lip.a*8+1,b=fit.lip.b*8+1
     live[a]=saved[a];live[b]=saved[b]
   }
   return drive
 }
 function normals(data,drive){
   if(!drive)return
   sum.fill(0)
   for(let j=0;j<tri.length;j+=3){
     const a=tri[j]*8,b=tri[j+1]*8,c=tri[j+2]*8
     const x=data[b]-data[a],y=data[b+1]-data[a+1],z=data[b+2]-data[a+2]
     const u=data[c]-data[a],w=data[c+1]-data[a+1],h=data[c+2]-data[a+2]
     const nx=y*h-z*w,ny=z*u-x*h,nz=x*w-y*u
     for(let q=j;q<j+3;q++){
       const k=3*lookup[tri[q]]
       sum[k]+=nx;sum[k+1]+=ny;sum[k+2]+=nz
     }
   }
   for(const {j,id,weight} of sample){
     const k=3*id,x=sum[k],y=sum[k+1],z=sum[k+2],len=Math.sqrt(x*x+y*y+z*z)
     if(len<1e-11)continue
     const dot=(data[j+3]*x+data[j+4]*y+data[j+5]*z)/len
     const blend=.74*Math.min(1,drive*3)*weight*Math.max(0,Math.min(1,(dot-.5)*3))
     const a=(1-blend)*data[j+3]+blend*x/len,b=(1-blend)*data[j+4]+blend*y/len,c=(1-blend)*data[j+5]+blend*z/len
     const d=1/Math.sqrt(a*a+b*b+c*c+1e-24)
     data[j+3]=a*d;data[j+4]=b*d;data[j+5]=c*d
   }
 }
 return {correct,normals}
}
