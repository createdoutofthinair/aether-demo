// Only offscreen textures with default descriptors are shared. Never cache
// a canvas acquisition, or a view selecting specific array layers or mips.
const defaults=new WeakMap()
export function renderView(texture){
  let view=defaults.get(texture)
  if(!view){view=texture.createView();defaults.set(texture,view)}
  return view
}
