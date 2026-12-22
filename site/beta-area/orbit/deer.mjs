import {assetFetch as fetch} from './encrypted-assets.mjs'
import { createHerd } from "./deer-behavior.mjs?wild=1";
import { settings, applyEdits } from './wildlife-data.mjs';
const X = 170,
  Z = 500;
export const meadow = {
  name: "Deer meadow",
  lon: 0.34511905,
  lat: 0.57361876,
  x: X - 8.5,
  z: Z - 3.5,
  agl: 1.73,
  yaw: 1.31,
  pitch: -0.115,
  walk: true,
};
const shader = `
@group(0) @binding(0) var<uniform> cam:array<vec4f,18>;
@group(0) @binding(1) var<storage,read> poses:array<mat4x4f>;
@group(0) @binding(2) var coat:texture_2d<f32>;
@group(0) @binding(3) var linearCoat:sampler;
struct Out { @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) normal:vec3f }
fn skin(j:vec4u,w:vec4f,b:u32)->mat4x4f{
 return poses[b+j.x]*w.x+poses[b+j.y]*w.y+poses[b+j.z]*w.z+poses[b+j.w]*w.w;
}
@vertex fn animal(@location(0) pos:vec3f,@location(1) normal:vec3f,@location(2) uv:vec2f,
 @location(3) joints:vec4f,@location(4) weights:vec4f,@location(5) place:vec4f,
 @location(6) motion:vec4f,@location(7) tilt:vec4f)->Out{
 let j=vec4u(joints);
 let m=skin(j,weights,u32(motion.y))*(1.-motion.w)+skin(j,weights,u32(motion.z))*motion.w;
 let f=normalize(vec3f(cos(motion.x),tilt.x,sin(motion.x)));
 let side=normalize(cross(f,vec3f(0,1,0)));
 let rot=mat3x3f(f,cross(side,f),side);
 let p=place.xyz+rot*(m*vec4f(pos,1)).xyz*place.w-cam[0].xyz;
 let d=dot(p,cam[3].xyz);
 let a=cam[6].w;let b=cam[7].w;
 return Out(vec4f(dot(p,cam[1].xyz)/(cam[0].w*cam[1].w),dot(p,cam[2].xyz)/cam[0].w,(b-d)*a/(b-a),d),uv,rot*(m*vec4f(normal,0)).xyz);
}
@fragment fn fur(i:Out)->@location(0) vec4f{
 let n=normalize(i.normal);
 let albedo=textureSample(coat,linearCoat,i.uv).rgb;
 let light=vec3f(.32,.36,.4)*(.8+.2*n.y)+vec3f(1.35,1.23,1.04)*max(0.,dot(n,cam[4].xyz))*cam[12].w;
 return vec4f(albedo*light*(.08+.92*smoothstep(-.19,.25,cam[4].y)),1);
}`;
export function deerRenderer(device, camera, format, depthStencil, earth) {
  const U = GPUBufferUsage;
  const cfg = settings('deer');
  function buffer(a, usage) {
    let b = device.createBuffer({
      size: a.byteLength,
      usage: usage | U.COPY_DST,
    });
    device.queue.writeBuffer(b, 0, a);
    return b;
  }
  let herd,
    ready,
    loading,
    last,
    anchor,
    obstacles = [],
    levels = [[], [], []];
  const instances = new Float32Array(36 * 12);
  async function load() {
    const [raw, image] = await Promise.all([
      fetch("deer.bin").then((r) => r.arrayBuffer()),
      fetch("deer.jpg")
        .then((r) => r.blob())
        .then((b) => createImageBitmap(b)),
    ]);
    const meta = JSON.parse(
      new TextDecoder().decode(raw.slice(0, 512)).split("\0")[0],
    );
    await applyEdits('deer',raw,meta);
    let start = 512 + meta.matrixBytes,
      end = start + meta.vertices * 64;
    const poses = buffer(new Uint8Array(raw, 512, meta.matrixBytes), U.STORAGE);
    const vertices = buffer(new Uint8Array(raw, start, end - start), U.VERTEX);
    const indices = buffer(new Uint8Array(raw, end), U.INDEX);
    const records = buffer(instances, U.VERTEX);
    const texture = device.createTexture({
      size: [image.width, image.height],
      format: "rgba8unorm-srgb",
      usage:
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source: image }, { texture }, [
      image.width,
      image.height,
    ]);
    image.close();
    const module = device.createShaderModule({
      code: shader,
      label: "Meadow • animated wildlife",
    });
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      depthStencil,
      vertex: {
        module,
        entryPoint: "animal",
        buffers: [
          {
            arrayStride: 64,
            attributes: [0, 12, 24, 32, 48].map((offset, i) => ({
              offset,
              shaderLocation: i,
              format: [
                "float32x3",
                "float32x3",
                "float32x2",
                "float32x4",
                "float32x4",
              ][i],
            })),
          },
          {
            arrayStride: 48,
            stepMode: "instance",
            attributes: [0, 16, 32].map((offset, i) => ({
              offset,
              shaderLocation: 5 + i,
              format: "float32x4",
            })),
          },
        ],
      },
      fragment: { module, entryPoint: "fur", targets: [{ format }] },
    });
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { buffer: camera },
        { buffer: poses },
        texture.createView(),
        device.createSampler({ magFilter: "linear", minFilter: "linear" }),
      ].map((resource, binding) => ({ binding, resource })),
    });
    ready = { meta, vertices, indices, records, pipeline, group };
  }
  function update(s, p, stream, rebuild) {
    levels.forEach((a) => (a.length = 0));
    if (
      s.agl > 165 ||
      Math.hypot(s.x - X, s.z - Z) > 300 ||
      Math.abs(s.lon - meadow.lon) + Math.abs(s.lat - meadow.lat) > 1e-6
    ) {
      last = null;
      return;
    }
    if (!loading)
      loading = load().catch((e) => console.error("Deer loading failed", e));
    if (!ready) return;
    if (!herd || rebuild || anchor !== s.deerVisit) {
      obstacles = [];
      for (let k = 0; k < 4; k++) {
        let a =
          stream?.[k] ??
          new Float32Array(
            earth.memory.buffer,
            earth.plantPtr(k),
            earth.plantCount(k) * 8,
          );
        for (let i = 0; i < a.length; i += 8)
          if (Math.abs(a[i] - X) < 110 && Math.abs(a[i + 2] - Z) < 110)
            obstacles.push({ x: a[i] - X, z: a[i + 2] - Z });
      }
    }
    if (herd && (rebuild || anchor !== s.deerVisit)) herd.setTrees(obstacles);
    if (!herd || s.time < last || anchor !== s.deerVisit) {
      anchor = s.deerVisit;
      herd = createHerd(
        {
          trees: obstacles,
          terrainBlocked: earth.blocked, originX: X, originZ: Z,
          response: cfg.response,
          seed: 481,
          extent: 190,
        },
        cfg.count,
      );
      for (const d of herd.animals) d.scale *= cfg.size;
      globalThis.deerHerd = herd;
    }
    let dt = Math.min(0.25, Math.max(0, s.time - (last ?? s.time)));
    last = s.time;
    while (dt > 0) {
      let step = Math.min(0.04, dt);
      herd.tick(
        step * cfg.speed,
        s.agl < 5 ? { x: s.x - X, z: s.z - Z } : { x: 1e6, z: 1e6 },
      );
      dt -= step;
    }
    const visible = [];
    herd.space.camera(p);
    // Fetch current views after tree updates, which can grow WASM memory.
    const {points,data,actions}=herd.space.renderState;
    for (let d of herd.animals) {
      const localX=points[2*d.id],localZ=points[2*d.id+1],heading=data[10*d.id];
      let wx = X + localX,
        wz = Z + localZ,
        x = wx - p[0],
        z = wz - p[2];
      if (x * x + z * z > 155 ** 2) continue;
      if (localX !== d.prevX || localZ !== d.prevZ || d.prevHeading !== heading) {
        d.y = earth.elevation(wx, wz) - (wx * wx + wz * wz) / 3300000;
        let a = 0.55 * Math.cos(heading),
          b = 0.55 * Math.sin(heading);
        d.slope = Math.max(
          -0.35,
          Math.min(
            0.35,
            (earth.elevation(wx + a, wz + b) -
              earth.elevation(wx - a, wz - b)) /
              1.1,
          ),
        );
        d.prevX = localX;
        d.prevZ = localZ;
        d.prevHeading = heading;
      }
      if (herd.space.visible(d, x, d.y + 0.8 - p[1], z, p[55], data[10*d.id+2])) visible.push(d);
    }
    visible.sort((a, b) => a.distance - b.distance);
    for (let [i, d] of visible.entries()) {
      let level =
        i < 4 && d.pixels > (d.level === 0 ? 90 : 115)
          ? 0
          : i < 14 && d.pixels > (d.level === 1 ? 20 : 26)
            ? 1
            : 2;
      d.level = level;
      levels[level].push(d);
    }
    let index = 0;
    const { meta, records } = ready;
    for (let d of levels.flat()) {
      const k=10*d.id,action=actions[data[k+4]];
      if (d.clip !== action) {
        d.previous = d.clip;
        d.clip = action;
        d.begin = s.time;
      }
      const frame = (name) => {
        let c = meta.clips[name];
        return c.base + ((s.time * cfg.speed / c.duration + data[k+3]) % 1) * c.count;
      };
      let f = frame(d.clip),
        a = Math.floor(f),
        clip = meta.clips[d.clip],
        b = clip.base + ((a + 1 - clip.base) % clip.count),
        t = f - a;
      const fade = (s.time - d.begin) / (d.clip === "run" ? 0.22 : 0.57);
      if (d.previous && fade < 1) {
        b = a;
        a = Math.floor(frame(d.previous));
        t = fade * fade * (3 - 2 * fade);
      }
      instances.set(
        [
          points[2*d.id] + X,
          d.y,
          points[2*d.id+1] + Z,
          data[k+2],
          data[k],
          a * meta.bones,
          b * meta.bones,
          t,
          d.slope,
          0,
          0,
          0,
        ],
        index * 12,
      );
      index++;
    }
    if (index) device.queue.writeBuffer(records, 0, instances, 0, index * 12);
  }
  function draw(pass) {
    if (!ready || !levels.some((a) => a.length)) return 0;
    let { pipeline, group, indices, records, vertices, meta } = ready;
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.setVertexBuffer(0, vertices);
    pass.setVertexBuffer(1, records);
    pass.setIndexBuffer(indices, "uint16");
    let offset = 0,
      base = 0,
      calls = 0;
    levels.forEach((list, i) => {
      if (list.length) {
        pass.drawIndexed(meta.counts[i], list.length, offset, 0, base);
        calls++;
      }
      base += list.length;
      offset += meta.counts[i];
    });
    return calls;
  }
  return { update, draw };
}
