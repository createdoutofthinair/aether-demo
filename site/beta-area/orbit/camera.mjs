import {core} from './flight-runtime.mjs'
const result=new Float64Array(core.memory.buffer,core.cameraResult(),7)
export class CameraMotion {
  constructor(){this.reset()}
  reset(){this.yawRate=this.pitchRate=this.dx=this.dy=this.lag=0}
  drag(x,y){this.dx+=x;this.dy+=y}
  turn(s,dt,x,y,amount,walk){
    const moved=core.turnCamera(dt,x,y,amount,!!walk,s.yaw,s.pitch,
      this.yawRate,this.pitchRate,this.dx,this.dy)
    s.yaw=result[0];s.pitch=result[1]
    this.yawRate=result[2];this.pitchRate=result[3]
    this.dx=result[4];this.dy=result[5]
    return !!moved
  }
  walkOffset(dt,amount,floorChange,stride,speed){
    const bob=core.eyeOffset(dt,amount,floorChange,stride,speed,this.lag)
    this.lag=result[6]
    return bob
  }
}
// Copy all outputs before translation can rotate velocity at a chart boundary.
export function walkStep(dt,yaw,forward,right,run,smooth,velocity,state){
  const speed=core.walkStep(dt,yaw,forward,right,!!run,smooth,
    velocity[0],velocity[1],state.jump,state.vertical,state.stride)
  velocity[0]=result[0];velocity[1]=result[1]
  state.jump=result[2];state.vertical=result[3];state.stride=result[4]
  return speed
}
