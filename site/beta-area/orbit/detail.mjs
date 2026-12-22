import {landscapeKeys as valleyKeys} from './valley-materials.mjs'
// The twenty-float4 camera block already reserves solar.y for this mask.
export const detailKeys=['grassColonies','roadGravel','treeSilhouette','crownDepthLight',
  'groundParallax','plantContacts','meadowWind','cirrus','airLight','stableDetail']
export const detailMask=s=>detailKeys.reduce((bits,key,i)=>s[key]?bits|(1<<i):bits,0)
export const landscapeKeys=[...valleyKeys,...detailKeys]
