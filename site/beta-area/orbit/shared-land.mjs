// Adapt only a single module-defined, unbounded wasm32 memory. Pin the
// maximum to its initial size: land uses fixed arenas, never memory.grow.
// Preserve every other section, including the C++ data and code, verbatim.
export function sharedLand(binary){
  const bytes=new Uint8Array(binary)
  let pos=8
  function uint(){
    let value=0
    for(let shift=0;shift<=28&&pos<bytes.length;shift+=7){
      const b=bytes[pos++]
      value+=(b&127)*2**shift
      if(b<128)return value
    }
    throw Error('Invalid WASM section')
  }
  while(pos<bytes.length){
    const id=bytes[pos++],size=uint(),end=pos+size
    if(end>bytes.length)throw Error('Truncated WASM')
    if(id===5){
      if(size>7||bytes[pos]!==1||bytes[pos+1]!==0)break
      const min=bytes.subarray(pos+2,end)
      const out=new Uint8Array(bytes.length+min.length)
      out.set(bytes.subarray(0,pos))
      out[pos-1]=size+min.length
      out[pos+1]=3
      out[pos]=1
      out.set(min,pos+2)
      out.set(min,end)
      out.set(bytes.subarray(end),end+min.length)
      return out
    }
    pos=end
  }
  throw Error('Unsupported land memory layout')
}
