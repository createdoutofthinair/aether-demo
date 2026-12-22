// Bits 9..14 after the binary point of graphics.y store steps 49..54.
// The last two bits select a season. All combinations are exact in f32,
// even when contact AO adds 1 and every previous material bit is set.
export const landscapeKeys=['seasonalTerrain','treeAge','dryGrass','weatheredRoads','rockJoints','landscapeLight']
export function valleyOptions(s){
  const flags=landscapeKeys.reduce((value,key,i)=>s[key]?value|(1<<i):value,0)
  return flags/16384+(s.seasonalTerrain?((s.valleySeason??0)&3)/65536:0)
}

export function valleyMaterials(code){
  function after(mark,body){
    if(code.split(mark).length!==2)throw Error('Missing or ambiguous landscape hook '+mark)
    code=code.replace(mark,mark+'\n'+body)
  }
  // 49. The growing season is stable across a flight. Field frequencies
  // repeat on the same 100 km chart as the vegetation and terrain textures.
  code+=`
fn valleyFlags()->u32 {return u32(cam.graphics.y*16384.)&63u;}
fn dryingField(uv:vec2f)->f32{
    let wind=abs(fract(dot(uv,vec2f(.00233,-.00319)))-.5);
    let pockets=abs(fract(dot(uv,vec2f(.00883,.00617))+.61*wind)-.5);
    let season=u32(cam.graphics.y*65536.)&3u;
    let climate=select(select(.64,.86,season==2u),.16,season==1u);
    return clamp(climate+.76*(wind-.25)+.53*(pockets-.25),0.,1.);
}
// Keep foliage brightness variation from the atlas. Both representations
// use the same stem, species and crown height, including the overlap pass.
fn agedLeaf(src:vec3f,crown:vec4f)->vec3f{
    let luma=dot(src,vec3f(.30,.58,.12));
    let low=1.-smoothstep(.19,.85,crown.x);
    let rim=smoothstep(.04,.44,crown.y);
    let age=clamp(crown.z+.18*low+.10*rim+.20*(luma-.35),0.,1.);
    let olive=mix(src,vec3f(luma)*vec3f(1.02,1.04,.68),.35);
    let straw=vec3f(1.19,.96,.58);
    let rust=mix(vec3f(1.19,.78,.51),vec3f(.97,.82,.67),smoothstep(.89,1.,age));
    let pigment=mix(straw,rust,smoothstep(.49,.91,age));
    let leaf=mix(olive,luma*pigment,.92*smoothstep(.12,.79,age));
    return leaf*(.86+.12*rim+.08*crown.x)*(1.-.12*low);
}
`
  after('    let grass=vec3f(.28,.435,.169)*(.75+.46*cliffs.r);',`
    let landscape=valleyFlags();
    let drySite=smoothstep(1.6,9.,p.w)*(1.-smoothstep(.61,.86,albedo.b))
        *(1.-smoothstep(.44,.94,moisture))*(1.-smoothstep(2600.,4250.,p.w));
    let upland=drySite*(1.-smoothstep(2400.,8600.,d));
    var dryness=.54;
    if((landscape&1u)!=0u && upland>0.){
        let drainage=.20*(1.-n0.y)+.16*(scree.g-.5)+.22*(cliffs.g-.5);
        dryness=clamp(dryingField(uv)+drainage-.52*moisture,0.,1.);
    }`)
  after('    c*=studioTint;',`
    if((landscape&1u)!=0u && upland>0.){
        let warmSoil=vec3f(1.25,1.015,.77);
        let wetSoil=vec3f(.76,1.005,.84);
        let coverage=upland*smoothstep(.36,.92,n0.y);
        c*=mix(vec3f(1.),mix(wetSoil,warmSoil,dryness),coverage);
    }`)
  // 50 and 51. Carry two scalars in the existing crown location. There
  // is no new plant buffer, instance attribute, sampler or shadow geometry.
  code=code.replace('@location(11) crown:vec2f','@location(11) crown:vec4f')
  after('    out.crown.x=max(0.,y/lightScale);out.crown.y=rain;',`
    out.crown.w=.56;
    if(!shadow && (valleyFlags()&5u)==5u){out.crown.w=dryingField(uv);}`)
  after('    var crown=vec2f(0.);',`
    var age=0.;
    var parched=.56;
    let landscape=valleyFlags();
    let grassPlant=(layer>=5. && layer<=7.) || layer==13. || layer==15.25;
    if(!shadow && !sheltered && ((isTree && layer>.5 && (landscape&2u)!=0u) ||
                                (grassPlant && (landscape&4u)!=0u))){
        if((landscape&1u)!=0u){parched=dryingField(planetUV(root));}
        if(isTree){
            let typeId=floor(t.turn.z*.5);
            let damp=typeId==1. || typeId==4.;
            let needle=floor(t.turn.w)<2. || typeId==3.;
            let seed=fract(dot(t.turn.xyz,vec3f(7.31,13.97,49.29)));
            let growthAge=seed*.82+.13*smoothstep(4.,15.,height)+.67*(parched-.61);
            age=clamp(growthAge-.15,0.,1.)*select(1.,.51,needle)*select(1.,.35,damp);
        }
    }`)
  code=code.replace('bark),stem,crown,ray);','bark),stem,vec4f(crown,age,parched),ray);')
  after('    if(i.info.x==15.125){return leavesLit(albedo,n,eye,0.,shade);}',`
    let landscape=valleyFlags();
    var plant=albedo;
    if((landscape&2u)!=0u && material>.5 && (i.info.x<4.5 || i.info.x>15.5)){
        plant=agedLeaf(albedo,i.crown);
    }
    if((landscape&4u)!=0u && ((i.info.x>=5. && i.info.x<=7.) || i.info.x==13. || i.info.x==15.25)){
        let lightness=dot(albedo,vec3f(.30,.58,.12));
        let verdant=(u32(cam.graphics.z)&2u)!=0u && i.info.x!=15.25;
        let spring=select(vec3f(.89,1.03,.62),vec3f(.70,1.12,.565),verdant);
        let hue=mix(spring,vec3f(1.30,1.045,.65),i.crown.w);
        plant=mix(albedo,hue*lightness,.87);
    }`)
  code=code.replace('return leavesLit(albedo,n,eye,material,shade);','return leavesLit(plant,n,eye,material,shade);')
    .replace('let pigment=albedo*(.79','let pigment=plant*(.79')
    .replaceAll('return leavesLit(albedo*pigment','return leavesLit(plant*pigment')
  after('    let canopyShade=vec3f(.023,.061,.029)*(.69+.72*crowns.a+.46*(woods.r-.5))*light;',`
    var canopyTint=canopyShade;
    if((landscape&2u)!=0u){
        canopyTint*=mix(vec3f(1.23,.96,.86),vec3f(2.28,.79,.64),dryness);
    }`)
  code=code.replace('c=mix(c,canopyShade*crownLight','c=mix(c,canopyTint*crownLight')
  // 51. The base meadow survives high-speed flight when physical clumps
  // are culled. One filtered, wind-aligned tuft sample on nearby turf.
  after('    // The watershed stores a linear 72 m apron outside the channel.',`
    if((landscape&4u)!=0u && upland>0. && n0.y>.67){
        let grassland=smoothstep(-.046,.026,albedo.g-albedo.r);
        let fertility=smoothstep(.23,.54,.49*facets.r+.28*rock.g+.23*thicket.a);
        let clearing=(.31+.69*grassland)*(.37+.63*fertility)*(1.-.73*talus);
        let clump=smoothstep(.67,.94,n0.y)*clearing*upland;
        let straw=clamp(dryness+.36*(rock.g-.5)+.28*(facets.b-.5),0.,1.);
        var fibre=.78+.44*stone.g;
        if(span<190. && clump>.01){
            let windUV=vec2f(dot(uv,vec2f(.187,.317)),dot(uv,vec2f(-.066,.039)));
            let stalk=material(windUV+.034*rock.rg,span*.37);
            let glints=clamp(1.6*(stalk.r-.5)+.88*(stalk.g-.5)+.61*(grit.a-.5),-.53,.64);
            fibre+=glints*(1.-smoothstep(51.,190.,span));
        }
        let hay=mix(vec3f(.31,.38,.175),vec3f(.693,.53,.312),straw);
        let bed=hay*hay*light*broad*max(.25,fibre)*(.75+.50*variation);
        c=mix(c,bed,clump*(.72-.26*smoothstep(640.,2300.,d)));
    }`)
  // 52. Reuse route distance and the existing gravel frequencies. Keep the
  // road centreline, paved markings, snow and collision surfaces intact.
  after('            let mask=1.-smoothstep(halfWidth-border,halfWidth+border,wear);',`
            var roadMix=mask;
            if((landscape&8u)!=0u && !paved && trail.z!=6.){
                let fine=1.-smoothstep(70.,310.,span);
                let broken=(facets.g-.5)*.81+(grit.r-.5)*.49+(rock.g-.5)*.74;
                let width=halfWidth*(.94+.23*(rock.a-.5));
                let edgeWidth=.33+blur+.23*stone.b;
                let edge=trail.y+gritEdge+.43*broken;
                let skirt=1.-smoothstep(width-edgeWidth,width+edgeWidth,edge);
                let compact=mix(vec3f(.76,.72,.68),vec3f(.89,.81,.72),dryness);
                let offset=trail.y-.91-.16*(rock.b-.5)-.08*(stone.r-.5);
                let groove=1.-smoothstep(.15,.43+blur,abs(offset));
                let lip=smoothstep(.15,.27,abs(offset))*(1.-smoothstep(.28,.48+blur,abs(offset)));
                let gravel=smoothstep(.42,.72,grit.g*.45+stone.a*.36+rock.g*.19);
                let shoulder=smoothstep(width-.74,width+.04,edge);
                let twoTrack=select(0.,1.,trail.w==2.);
                let grassStrip=(1.-smoothstep(.06,.48+blur,trail.y+.32*broken))*twoTrack;
                let fill=clamp(.17+.62*facets.g+.5*(stone.r-.5),0.,1.);
                let ruts=(1.-smoothstep(.14,.81,blur))*twoTrack;
                let wash=clamp(.46*broken+.44*(grit.a-.5),-.40,.39);
                base*=compact*(1.+fine*(wash*.46+.23*lip*ruts-.065*groove*ruts));
                base=mix(base,rockTint*(.83+.45*stone.g),fine*gravel*(.16+.48*shoulder));
                let median=mix(vec3f(.26,.32,.13),vec3f(.52,.406,.21),dryness);
                base=mix(base,median*(.69+.66*rock.r),grassStrip*fill*.91);
                roadMix=skirt*(.96-.25*shoulder-.19*grassStrip*fill);
            }`)
  code=code.replace('c=mix(c,materialLight,mask*','c=mix(c,materialLight,roadMix*')
  // 53. Pair broken vertical joints with eroded ledges. Fade both by
  // footprint. Reuse the horizontal and side projections already sampled.
  after('        c=mix(c,weathered,rockFade*(.34+.44*exposed));',`
        if((landscape&16u)!=0u && span<1950.){
            let face=rockFade*(1.-smoothstep(420.,1950.,span));
            let along=dot(uv-p.w*vec2f(.43,.36),vec2f(.0773,-.1227));
            let joint=abs(fract(along+.58*cliffs.a+.28*rock.r+.10*flank.a)-.5);
            let block=1.-smoothstep(.009,.051+.00015*span,joint);
            let splitMask=smoothstep(.24,.56,flank.a+.26*(rock.r-.5));
            let cut=block*splitMask*(1.-smoothstep(105.,680.,span));
            let seam=abs(fract(phase*3.+.15*flank.r+.09*rock.g)-.5);
            let recess=(1.-smoothstep(.014,.092,seam))*continuity;
            let ledge=smoothstep(.055,.105,seam)*(1.-smoothstep(.11,.23,seam));
            let undercut=clamp(.59*cut+.49*recess+.32*fracture+.26*gap,0.,.77);
            let iron=mix(vec3f(.78,.70,.63),vec3f(1.09,.94,.78),stain);
            let impact=face*clamp(.52+.55*exposed,0.,1.);
            c*=mix(vec3f(1.),iron*(1.-undercut+.22*ledge*continuity),impact);
            let fall=face*smoothstep(.46,.79,n0.y)*smoothstep(.39,.66,stone.b+.32*(rock.g-.5));
            c=mix(c,rockTint*rockTint*light*broad*(.45+.84*stone.g),.53*fall);
        }`)
  // 54. Keep the change local to terrain and vegetation before aerial
  // perspective. No full-screen pass, sky tint, cockpit or night grading.
  after('    let landing=landingLight(dir,d,n);\n    var light=skyLit+bounce+warm*(lambert+.024)+landing;',`
    if((valleyFlags()&32u)!=0u && p.w>1.4){
        let range=daylight()*(1.-smoothstep(900.,6200.,d))*smoothstep(1.4,6.,p.w);
        let shade=clamp(.60*overhead+.36*(1.-shadow)+.27*(1.-n0.y),0.,1.);
        let skyFill=vec3f(.86,.95,1.08)*(1.-.32*shade);
        let grazing=clamp(1.-n.y,0.,1.);
        let sunFace=vec3f(1.10,1.035,.97)*(1.+.17*grazing);
        light=mix(light,skyLit*skyFill+bounce+warm*(lambert*sunFace+.017)+landing,range);
    }`)
  after('    let muted=mix(albedo,vec3f(gray),.25)*vec3f(.95,.845,.873);',`
    var leafTone=muted;
    if((valleyFlags()&32u)!=0u){
        let response=daylight()*(1.-smoothstep(700.,3200.,d));
        let top=clamp(.48+.39*n.y+.24*visibility,0.,1.);
        let tint=mix(vec3f(.80,.83,.88),vec3f(1.10,1.036,.93),top);
        leafTone=mix(muted,mix(muted,vec3f(gray),.13)*tint,response);
    }`)
  code=code.replace('    let color=muted*muted;','    let color=leafTone*leafTone;')
  return code
}
