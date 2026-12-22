// Choose the lid edge on the unmodified template. After a fit, neighbouring
// folds can move closer to the eye centre. Keep following the same vertices.
export function lidAnchors(model){
 const face=model.parts[0],eye=model.r.at['eye.L']
 const saved=model.g.asset.extras?.aetherAnatomy?.lidAnchors
 if(Array.isArray(saved)&&saved.length===4&&saved.every(i=>Number.isInteger(i)&&i>=0&&i<face.pos.length/3))return saved
 const base=model.g.bufferViews[model.g.meshes[0].extras?.coarseView]
 const anchors=base?1+new Uint16Array(model.data.buffer,model.data.byteOffset+base.byteOffset,base.byteLength/2).reduce((a,b)=>Math.max(a,b),0):face.v.length/8
 return [1,-1].flatMap(side=>[-1,1].map(ny=>{
   let closest=Infinity,index=0
   for(let j=0;j<anchors*8;j+=8){
     const x=1000*(face.v[j]-side*eye[0]),y=1000*(face.v[j+1]-eye[1]),z=1000*(face.v[j+2]-eye[2])
     if(face.v[j+4]*ny<.81||z<12||z>19||Math.abs(x)>6)continue
     const d=x*x+(y+(ny>0?5.8:-2.7))**2+(z-16.5)**2
     if(d<closest){closest=d;index=j/8}
   }
   return index
 }))
}
