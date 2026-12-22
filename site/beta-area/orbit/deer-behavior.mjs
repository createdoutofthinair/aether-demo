import {spatialHerd} from './spatial.mjs'
// Metres, seconds. A script can issue temporary orders, then return to autonomous behavior.
export const trailZ = (x) => 15 * Math.sin(0.018 * x);
export const actions = ["graze", "walk", "alert", "run"];
export function createHerd(layout, count = 36) {
  let seed = layout.seed || 481;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const limit = layout.extent / 2 - 2, animals = [];
  const space = spatialHerd(layout, Math.ceil(count));
  function free(x, z, self) {
    return Math.max(Math.abs(x), Math.abs(z)) <= limit &&
      space.canEnter(x, z, self?.id ?? -1, animals.length);
  }
  for (let i = 0; i < count; i++) {
    for (let attempt = 0; attempt < 100; attempt++) {
      let x =
          i < 6 && attempt === 0
            ? (i % 3) * 3 + Math.floor(i / 3) * 8
            : (random() - 0.5) * limit * 1.65,
        z =
          i < 6 && attempt === 0
            ? trailZ(x) + (i % 2 ? 1.65 : -1.65)
            : trailZ(x) + (random() - 0.5) * Math.min(50, limit);
      if (!free(x, z) || (i >= 6 && Math.hypot(x + 8.5, z + 3.5) < 10))
        continue;
      animals.push({
        id: animals.length,
        x,
        z,
        heading: random() * 6.28,
        goal: random() * 6.28,
        scale: 0.71 + random() * 0.14,
        phase: random(),
        state: i % 5 === 3 ? "walk" : "graze",
        timer: 3 + random() * 11,
        panic: 4.5 + random() * 2,
        delay: 0,
        order: null,
        speed: 0,
      });
      const deer = animals.at(-1);
      space.track(deer);
      if (!i) deer.heading = 1.5;
      deer.goal = deer.heading;
      break;
    }
  }
  space.bindAnimals(animals, actions);
  function set(d, state, duration, angle = d.heading) {
    d.state = state;
    d.timer = duration;
    d.goal = angle;
  }
  function command(id, state, seconds = 5, heading) {
    const d = animals[id];
    if (
      !d ||
      !actions.includes(state) ||
      !Number.isFinite(seconds) ||
      seconds <= 0 ||
      !Number.isFinite(heading ?? d.heading)
    )
      throw Error("Invalid deer command");
    d.order = seconds;
    set(d, state, seconds, heading);
  }
  function tick(dt, player) {
    seed = space.tick(animals.length, seed, dt, player, limit);
  }
  return { animals, tick, command, setTrees: space.setTrees, space };
}
