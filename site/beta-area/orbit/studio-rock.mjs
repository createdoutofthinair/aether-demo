// Shared by the planet and the studio. Reuse the game's mipmapped boulder
// colour and slope maps on steep terrain with a second, finer projection.
export function studioShader(code){
  const at='    let n=normalize(n0.xyz+vec3f(bump.x,0.,bump.y));'
  const finish='    // The watershed stores'
  if(!code.includes(at)||!code.includes(finish))throw Error('Missing terrain material hooks')
  return code.replace(at,`
    var n=normalize(n0.xyz+vec3f(bump.x,0.,bump.y));
    let studioFlags=u32(cam.graphics.x);
    var studioTint=vec3f(1.);
    let faceMask=(1.-smoothstep(.42,.85,n0.y))*smoothstep(20.,100.,p.w);
    if((studioFlags&7340032u)!=0u && faceMask>.001 && d<900.){
      let weights=stoneWeights(normalize(n0.xyz));
      let plan=uv-p.w*vec2f(.43,.36);
      let point=vec3f(plan.x,p.w,plan.y);
      let footprint=max(.0001,span*.0016);
      // Tangent-plane differentials for an oblique, anisotropic filter.
      let normal=normalize(n0.xyz);
      let denom=min(-.15,dot(dir,normal));
      let dx=(cam.right.xyz-dir*(dot(cam.right.xyz,normal)/denom))*footprint;
      let dy=(cam.up.xyz-dir*(dot(cam.up.xyz,normal)/denom))*footprint;
      if((studioFlags&4194304u)!=0u && d<760.){
        // Large rock joints break across bedding planes. Restrict detail to
        // exposed faces and suppress the narrow cuts at grazing angles.
        let scale=vec3f(.015,.028,.017);
        let joint=mineralSlope(point*scale,dx*scale,dy*scale,weights,normal);
        let broken=faceMask*(1.-smoothstep(185.,760.,d));
        let crack=1.-smoothstep(.18,.58,joint.cavity);
        n=normalize(n+joint.gradient*broken*(1.15+crack*.48));
        studioTint*=1.-broken*crack*.32;
      }
      if((studioFlags&1048576u)!=0u){
        let coord=point*.042;
        let largeStone=mineralColor(coord,dx*.042,dy*.042,weights);
        let slope=mineralSlope(coord,dx*.042,dy*.042,weights,normal);
        let coverage=faceMask*(1.-smoothstep(280.,900.,d));
        n=normalize(n+slope.gradient*coverage*.92);
        studioTint*=mix(vec3f(1.),clamp(.65+largeStone.rgb*.8,vec3f(.68),vec3f(1.33)),coverage);
      }
      if((studioFlags&2097152u)!=0u && d<130.){
        let grain=mineralSlope(point*.73,dx*.73,dy*.73,weights,normal);
        let coverage=faceMask*(1.-smoothstep(28.,130.,d));
        n=normalize(n+grain.gradient*coverage*1.35);
        studioTint*=1.+coverage*clamp((grain.cavity-.6)*.33,-.23,.12);
      }
    }`).replace(finish,`    if((studioFlags&1048576u)!=0u && d<6200. && faceMask>.001){
      // Existing filtered samples keep the same exposed and damp zones at altitude.
      let wear=smoothstep(.31,.67,thicket.a*.48+cuts.g*.32+farNoise.r*.20);
      let recess=1.-smoothstep(.26,.55,cuts.b*.64+facets.g*.36);
      let stain=mix(vec3f(.72,.79,.85),vec3f(1.19,1.12,1.02),wear);
      studioTint*=mix(vec3f(1.),stain*(1.-.26*recess),faceMask*(1.-smoothstep(2200.,6200.,d)));
    }
    c*=studioTint;\n`+finish)
}
