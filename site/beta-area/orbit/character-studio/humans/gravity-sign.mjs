// Raised type on an inclined curb. Build one of each mark, instance down the lane.
const glyphs={
 E:'746447',R:'656555',T:'722222',H:'557555',N:'9dbb99',
 S:'746117',A:'257555',L:'444447',M:'9ff999',C:'744447',O:'755557',G:'744557',U:'555557',
 '0':'755557','1':'262227','2':'716447','3':'716117','4':'555711',
 '5':'746117','6':'746557','7':'711222','8':'757557','9':'557117',
 '.':'000002','/':'112244','²':'726700',m:'00af99',s:'007617','·':'002000',' ':'000000'
}
export function signage(mesh,index,boxes){
 const v=Array.from(mesh.v),ind=Array.from(mesh.ind),marks=[]
 let end=-Infinity
 for(let i=2;i<v.length;i+=8)end=Math.max(end,v[i])
 function brick(z,y,w,h,depth,c){
  for(let a=0;a<3;a++)for(const s of [-1,1]){
   const b=(a+1)%3,k=(a+2)%3,i=v.length/8
   for(const [u,t] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    const n=[0,0,0],q=[depth/2,y,z],r=[depth,h,w]
    n[a]=s;q[a]+=s*r[a]/2;q[b]+=s*u*r[b]/2;q[k]+=t*r[k]/2
    const [x,l,d]=q
    v.push(-1.16+.6*l-.8*x,.005+.8*l+.6*x,d,.6*n[1]-.8*n[0],.8*n[1]+.6*n[0],n[2],(c+.5)/8,.5)
   }
   ind.push(i,i+1,i+2,i,i+2,i+3)
  }
 }
 for(const world of ['EARTH 9.81','NEREA 2.54','SELENE 0.39']){
  const first=ind.length
  brick(0,.096,2.50,.19,.012,4)
  let z=-1.195
  for(const ch of 'C'+String(index+1).padStart(2,'0')+' · '+world+' m/s²'){
   const width='NMm'.includes(ch)?4:3
   const rows=glyphs[ch]
   for(let j=0;j<6;j++){
    const bits=parseInt(rows[j],16)
    for(let i=0;i<width;i++){
     if(!(bits&(1<<(width-i-1))))continue
     const start=i
     while(i+1<width&&(bits&(1<<(width-i-2))))i++
     brick(z+.025*(start+i+1)/2,.096+(2.5-j)*.023,.025*(i-start+1),.023,.019,z<-.8?2:3)
    }
   }
   z+=(width+1)*.025
  }
  const count=ind.length-first,top=ind.length
  for(const [x,y,z,X,Y,Z] of boxes||[]){
   if(y>0||Y<1.6||Z-z<2.6||x>-.7)continue
   const base=ind[first],start=v.length/8
   for(let j=base*8;j<start*8;j+=8){
    v.push(v[j]+1.16+x-.16,v[j+1]+Y-.46,v[j+2]+z+1.36,...v.slice(j+3,j+8))
   }
   for(let j=first;j<top;j++)ind.push(ind[j]-base+start)
  }
  marks.push({first,count,top,extra:ind.length-top})
 }
 if(v.length/8>65535)throw Error('Course index overflow')
 return {v:new Float32Array(v),ind:new Uint16Array(ind),pos:new Float32Array(v.length/8*3),marks,count:mesh.ind.length,repeats:Math.floor((end+2)/2.65)}
}
