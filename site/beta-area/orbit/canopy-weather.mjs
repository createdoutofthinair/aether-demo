// One transient sun projection for all the vegetation passes in this frame.
// No history or CPU readback. A separate texture keeps the sampled view
// out of the storage pass's bind groups.
export async function canopyWeather(device,module,globals,planet){
  const view=device.createTexture({label:'Canopy cloud transmission',size:[256,256],format:'rgba16float',
    usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING}).createView()
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'canopyTransmission'}})
  const field=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
    ...[0,1,7].map(binding=>({binding,resource:globals[binding]})),{binding:50,resource:view}]})
  const weather=device.createBindGroup({layout:pipeline.getBindGroupLayout(1),
    entries:planet.entries.filter(({binding})=>[0,1,3,4].includes(binding))})
  return {view,run(encoder){
    const pass=encoder.beginComputePass({label:'Canopy weather'})
    pass.setPipeline(pipeline);pass.setBindGroup(0,field);pass.setBindGroup(1,weather)
    pass.dispatchWorkgroups(32,32)
    pass.end()
  }}
}

export function useCanopyWeather(p){
  return p[19]>.5&&p[71]>.5&&p[17]>=.12&&p[15]<160
}
