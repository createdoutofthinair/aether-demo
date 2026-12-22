import {valleyOptions,valleyMaterials} from "./valley-materials.mjs"
// The integer part of graphics.y is contact AO. Sixteen exact fractional
// bits leave its existing >= 0.5 test intact, even with all stages active.
export const materialOptions=s=>((s.groundPBR?1:0)|(s.screeFans?2:0)|(s.woodlandEdges?4:0))/16
  +((s.ridgeShadows?1:0)|(s.valleyAir?2:0)|(s.orbitContinuity?4:0))/128+((s.terrainFlags&0x200000)?1/256:0)+valleyOptions(s)

// Share the same surface code between the two WebGPU planet builds.
// Leave the software rasterizer's shared shading section intact.
export function planetMaterials(code){
  const inject=(marker,replacement)=>{
    if(!code.includes(marker))throw Error('Missing planet material hook '+marker)
    code=code.replace(marker,replacement)
  }
  inject('    let studioFlags=u32(cam.graphics.x);',`
    let studioFlags=u32(cam.graphics.x);
    let terrainBits=u32(cam.graphics.y*16.)&7u;
    var talus=0.;
    var chips=vec4f(.5,.5,1.,.5);
    var surfaceWeight=0.;
    var weathering=vec3f(1.);
    var roughness=.8;
    var cavity=1.;
    if((terrainBits&3u)!=0u && d<740. && p.w>1. && n0.w<=0. && n0.y>.12){
        let dryLand=smoothstep(1.,12.,p.w)*(1.-smoothstep(.59,.84,albedo.b));
        let baseUV=uv-p.w*vec2f(.43,.36);
        let mineralMask=smoothstep(.04,.53,1.-n0.y+.24*(rock.r-.36));
        // Two mineral scales. Use the same tangent response as loose boulders.
        if((terrainBits&1u)!=0u && d<380.){
            surfaceWeight=dryLand*(1.-smoothstep(100.,380.,d))*(.51+.49*mineralMask);
            let detailUV=baseUV*.068+vec2f(rock.r,stone.g)*.019;
            let lod=max(0.,log2(max(.001,span*.038)));
            let base=textureSampleLevel(stoneMap,linearWrap,detailUV,0,lod);
            let layers=textureSampleLevel(stoneMap,linearWrap,detailUV,1,lod);
            var slope=layers.rg-.496;
            roughness=layers.b;
            cavity=layers.a;
            if(span<68.){
                let microUV=vec2f(.34*baseUV.y+.51*baseUV.x,.51*baseUV.y-.34*baseUV.x);
                let grain=textureSampleLevel(stoneMap,linearWrap,microUV,1,max(0.,log2(max(.001,span*.35))));
                let near=1.-smoothstep(14.,68.,span);
                slope+=vec2f(.832*grain.r-.555*grain.g-.138,.555*grain.r+.832*grain.g-.688)*near*.87;
                roughness=mix(roughness,grain.b,near*.45);
                cavity*=mix(1.,grain.a,near*.72);
            }
            let gradient=vec3f(slope.x,0.,slope.y);
            n=normalize(n+(gradient-n*dot(n,gradient))*surfaceWeight*1.77);
            weathering=mix(vec3f(1.),clamp(.27+base.rgb*1.61,vec3f(.52),vec3f(1.48)),surfaceWeight);
            roughness=clamp(.31+.58*roughness-.18*moisture+.1*smoothstep(12.,90.,span),.38,.95);
        }
        // Loose fragments settle on inclined benches below steeper faces.
        // Keep channels, exposed vertical walls and level meadows clear.
        if((terrainBits&2u)!=0u && n0.y>.47 && n0.y<.995){
            let grade=smoothstep(.47,.75,n0.y)*(1.-smoothstep(.88,.995,n0.y));
            let basin=material(baseUV*.008+farNoise.ra*.07,span*.008);
            let supply=smoothstep(.31,.67,basin.r*.51+rock.a*.23+stone.g*.15+basin.b*.17);
            talus=grade*supply*dryLand*smoothstep(42.,360.,p.w)*(1.-smoothstep(.23,.82,moisture))
                *(1.-smoothstep(230.,740.,d));
            if(talus>.002 && span<125.){
                let coarse=textureSampleLevel(stoneMap,linearWrap,baseUV*.129,2,max(0.,log2(max(.001,span*.073))));
                let small=textureSampleLevel(stoneMap,linearWrap,vec2f(-baseUV.y,baseUV.x)*.391,2,max(0.,log2(max(.001,span*.22))));
                let rubble=mix(vec4f(small.g,1.-small.r,small.ba),coarse,smoothstep(.04,.41,coarse.a));
                chips=mix(chips,rubble,1.-smoothstep(43.,125.,span));
                let g=vec3f(chips.x-.5,0.,chips.y-.5);
                n=normalize(n+(g-n*dot(g,n))*talus*2.35);
            }
        }
    }`)
  inject('    c*=studioTint;',`
    c*=studioTint;
    // At range carry the deposits with the terrain itself. Reuse the
    // filtered stone, grit and cliff bands, with no impostor pass or atlas.
    if(rockFieldsEnabled() && d<1350. && p.w>1. && n0.y>.28 && albedo.b<.84){
        let radial=airVector(normalize(p.xyz+vec3f(0.,1650000.,0.))*p.w);
        let field=rockField(uv-radial.xz-radial.y*vec2f(.43,.36));
        let support=smoothstep(.28,.65,n0.y)*(1.-smoothstep(.72,.99,albedo.b));
        let band=smoothstep(-.22,.69,field+.57*(rock.b-.5))*support;
        let shoulder=mix(.26,.65,outcrop)*(1.-smoothstep(270.,1350.,d));
        let scatter=band*shoulder*smoothstep(1.,5.,p.w);
        let debris=mix(grit.g,stone.g,smoothstep(5.,32.,d));
        let flecks=clamp(.78+1.6*(debris-.5)+.73*(rock.r-.5),.25,1.45);
        c=mix(c,rockTint*rockTint*light*broad*flecks,scatter);
    }
    if(talus>.001){
        let stones=mix(rockTint,vec3f(.36,.315,.27),.35)*(.61+chips.a*.81);
        c=mix(c,stones*stones*light*broad*chips.b*(.66+.6*stone.g),talus*.88);
    }
    if(surfaceWeight>.001){
        // Energy-conserving dielectric lobe with correlated Smith masking.
        let vDot=max(.025,dot(n,-dir));
        let lDot=max(0.,dot(n,sun));
        let halfDir=(sun-dir)*inverseSqrt(max(1.e-6,dot(sun-dir,sun-dir)));
        let nh=clamp(dot(n,halfDir),0.,1.);
        let a2=roughness*roughness*roughness*roughness;
        let den=1.+nh*nh*(a2-1.);
        let vis=.5/max(.001,lDot*sqrt(vDot*vDot*(1.-a2)+a2)+vDot*sqrt(lDot*lDot*(1.-a2)+a2));
        let F=.04+.96*pow(1.-clamp(dot(sun,halfDir),0.,1.),5.);
        let spec=warm*(sunlit*lDot*vis*F*a2/(den*den));
        c=c*weathering*mix(1.,(.58+.42*cavity)*(1.-F),surfaceWeight)+spec*surfaceWeight*cavity;
    }`)
  inject('fn groveDensity(root:vec3f) -> f32 {',`
fn woodlandField(st:vec2f,h:f32)->f32{
    // Whole cycles across the 100 km material wrap. Share the same
    // wind exposure and varying tree line across canopy, cards and shadows.
    let windward=sin(dot(st,vec2f(73.,-117.)))+.66*cos(dot(st,vec2f(121.,47.)));
    let fold=sin(dot(st,vec2f(277.,129.))+windward*1.72);
    let pocket=cos(dot(st,vec2f(-653.,782.))+fold*2.11);
    let alpine=smoothstep(1260.,2210.,h-185.*windward-110.*fold);
    return smoothstep(-1.32,1.14,.66*windward+.52*fold+.33*pocket+.30-1.42*alpine);
}
fn groveDensity(root:vec3f) -> f32 {`)
  inject('    let groveField=sin(',`    if((u32(cam.graphics.y*16.)&4u)!=0u){
        return woodlandField(site,length(root+vec3f(0.,1650000.,0.))-1650000.);
    }
    let groveField=sin(`)
  code=code.replaceAll('(u32(cam.graphics.x)&65568u)!=0u','((u32(cam.graphics.x)&65568u)!=0u || (u32(cam.graphics.y*16.)&4u)!=0u)')
  inject('    let cover=smoothstep(.415,.595,habitat',`    var succession=1.;
    if((terrainBits&4u)!=0u && forest>.001 && d<31500.){
        let shelter=woodlandField(uv*.000062831853,p.w);
        let density=smoothstep(.13,.83,shelter+.32*(woods.r-.5)+.22*(crowns.a-.5));
        succession=.21+.79*density;
        let boundary=4.*density*(1.-density);
        let coverWeight=forest*(1.-smoothstep(9000.,31500.,d))*(1.-talus);
        let litter=mix(vec3f(1.17,1.04,.78),vec3f(.66,.82,.65),density);
        c*=mix(vec3f(1.),litter,coverWeight);
        c=mix(c,vec3f(.078,.127,.044)*light*(.56+.86*woods.a),coverWeight*boundary*.47);
    }
    let cover=succession*smoothstep(.415,.595,habitat`)
  // 46. Reuse the snapped sun-depth cascade. Reverse Z stores the closest
  // blocker at the largest depth. One texel represents four metres.
  inject('    let fade=max(smoothstep(.72,.98,extent)',`
    if((u32(cam.graphics.y*128.)&1u)!=0u && cam.options.x>.5){
        let coord=clamp(vec2i(st*1024.),vec2i(0),vec2i(1023));
        let separation=(textureLoad(ridgeMap,coord,0)-depth)*196608.;
        let radius=clamp(1.25+.0024*max(0.,separation),1.25,3.8)/1024.;
        let a=vec2f(.924,.383)*radius;
        let b=vec2f(-a.y,a.x);
        let penumbra=.25*(textureSampleCompareLevel(ridgeMap,cmp,st+a,depth)
            +textureSampleCompareLevel(ridgeMap,cmp,st-a,depth)
            +textureSampleCompareLevel(ridgeMap,cmp,st+b,depth)
            +textureSampleCompareLevel(ridgeMap,cmp,st-b,depth));
        light=mix(light,penumbra,.28+.36*smoothstep(12.,540.,separation));
    }
    let fade=max(smoothstep(.72,.98,extent)`)
  inject('    let skyLit=forestAmbient(n,overhead);',`
    var skyLit=forestAmbient(n,overhead);
    if((u32(cam.graphics.y*128.)&1u)!=0u && p.w>75.){
        // Sky visibility estimate from the slope and existing terrain shadow.
        // Leave direct lighting, snow colour and the night landing lights alone.
        let wall=1.-clamp(n0.y,0.,1.);
        let enclosure=clamp(.65*wall+.54*(1.-shadow)+.35*overhead,0.,1.);
        let weight=smoothstep(75.,450.,p.w)*(1.-smoothstep(3200.,12000.,d))*daylight();
        skyLit*=1.-weight*enclosure*vec3f(.43,.34,.23);
    }`)
  // 47. Follow absolute elevations instead of a changing ground clearance.
  inject('    let distant=1.-exp(-d/(6200.+height*9.));',`
    var distant=1.-exp(-d/(6200.+height*9.));
    let stratified=(u32(cam.graphics.y*128.)&2u)!=0u;
    var valleyOpticalDepth=0.;
    if(stratified && height<30000.){
        let radial=cam.eye.xyz+vec3f(0.,1650000.,0.);
        let pathLength=min(d,64000.);
        let middle=max(0.,length(radial+dir*(.5*pathLength))-1650000.);
        let exitHeight=max(0.,length(radial+dir*pathLength)-1650000.);
        let density=.66*exp(-middle/3400.)+.34*exp(-exitHeight/2100.);
        let strength=(1.-smoothstep(9500.,30000.,height))*smoothstep(160.,2000.,d);
        valleyOpticalDepth=strength*pathLength*density*(.000021+.000069*cam.climate.z);
        distant=mix(distant,1.-exp(-pathLength*(.000024+.000054*density)),strength*.72);
    }`)
  inject('    let remote=mix(vec3f(.213,.303,.458)',`
    if(valleyOpticalDepth>0.){
        let skyScatter=mix(vec3f(.20,.315,.49),vec3f(.37,.445,.55),daylight());
        let shaft=forward*sunlight()*(.082+.19*(1.-smoothstep(.05,.46,cam.sun.y)));
        let trans=exp(-valleyOpticalDepth*vec3f(.61,.86,1.18));
        low=low*trans+(skyScatter+shaft)*(1.-trans);
    }
    let remote=mix(vec3f(.213,.303,.458)`)
  // 48. Carry the detailed surface contrast into the orbital map on the
  // same terrain ray. Use the existing cloud opacity, never a second march.
  inject('        let deck=mix(limbDeck,lighting,grazing);',`
        let linked=(u32(cam.graphics.y*128.)&4u)!=0u;
        // Local cloud lighting ends at 125 km. Only opacity survives above it.
        let handoff=smoothstep(0.,1.,log(cam.look.w/12000.)/log(125000./12000.));
        let continuity=select(0.,smoothstep(.18,.47,inward),linked && groundHit);
        let deck=mix(mix(limbDeck,lighting,grazing),handoff,continuity);`)
  inject('        let weather=grazing*(1.-smoothstep(60000.,190000.,cam.look.w));',`
        let weather=grazing*(1.-smoothstep(mix(60000.,98000.,continuity),190000.,cam.look.w));`)
  inject('        var reliefGain=0.;\n        if((u32(cam.graphics.z)&7168u)!=0u || (u32(cam.graphics.x)&12u)!=0u){',`
        var reliefGain=0.;
        let hasRelief=(u32(cam.graphics.z)&7168u)!=0u || (u32(cam.graphics.x)&12u)!=0u;
        if(hasRelief || (linked && groundHit)){`)
  inject('            reliefGain=select(0.,gain-1.,gain>.65 && gain<1.35);',`
            let response=select(0.,gain-1.,gain>.65 && gain<1.35);
            reliefGain=mix(select(0.,response,hasRelief),response*1.22,continuity*(1.-smoothstep(115000.,190000.,cam.look.w)));`)
  inject('        return mix(vec4f(detail+grain,1.),composite,deck);',`
        if(continuity>0.){
            // Blend display luminance geometrically while preserving hue.
            // Endpoints are identical to the native planet and space passes.
            let local=detail+grain;
            let weights=vec3f(.2126,.7152,.0722);
            let nearY=max(.001,dot(local,weights));
            let farY=max(.001,dot(composite.rgb,weights));
            let sharedY=exp(mix(log(nearY),log(farY),deck));
            let linear=mix(local,composite.rgb,deck);
            let balanced=linear*(sharedY/mix(nearY,farY,deck));
            return vec4f(mix(linear,balanced,continuity),1.);
        }
        return mix(vec4f(detail+grain,1.),composite,deck);`)
  return valleyMaterials(code)
}
