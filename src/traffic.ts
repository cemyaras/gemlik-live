import * as T from "three";
import type { Height, Point, Road } from "./geography";
import { random } from "./geography";
import { isTunnel, roadPath } from "./bridges";
import type { RoadProfiles } from "./bridges";

const BODY_WIDTH = 1.7;
const MIN_CAR_SCALE = 0.75;
export const footpathKinds = new Set([
  "footway", "pedestrian", "path", "steps", "bridleway", "cycleway", "corridor", "track",
]);

type Direction = 1 | -1;
type Route = {
  roadId: string;
  path: Point[];
  distances: number[];
  yaw: number[];
  total: number;
  carScale: number;
  laneOffset: number;
  oneWay: Road["oneway"];
  next: Partial<Record<Direction, Junction>>;
};
type Entry = { route: Route; chainage: number; direction: Direction; yaw: number };
type Junction = Entry & { turnYaw: number; scale: number };
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const pointKey = ([x, z]: Point) => `${x},${z}`;
const heading = (route: Route, segment: number, direction: Direction) =>
  route.yaw[segment] + (direction < 0 ? Math.PI : 0);
const allowsForward = (oneWay: Road["oneway"]) => oneWay !== "-1";
const allowsReverse = (oneWay: Road["oneway"]) => oneWay !== true && oneWay !== "yes" && oneWay !== "1";

function makeRoute(road: Road): Route {
  const path = roadPath(road.path);
  const distances = [0], yaw: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const dx = path[i][0] - path[i - 1][0], dz = path[i][1] - path[i - 1][1];
    distances.push(distances[i - 1] + Math.hypot(dx, dz));
    yaw.push(Math.atan2(dx, dz));
  }
  const carScale = Math.min(1, Math.max(MIN_CAR_SCALE, road.width / 2.4));
  const edgeClearance = Math.max(0, (road.width - BODY_WIDTH * carScale) / 2);
  return {
    roadId: road.id, path, distances, yaw, total: distances[distances.length - 1], carScale,
    laneOffset: Math.min(1.55, road.width * 0.19, edgeClearance),
    oneWay: road.oneway, next: {},
  };
}

function connectRoutes(routes: Route[]) {
  const byPoint = new Map<string, Entry[]>();
  for (const route of routes) {
    for (let i = 0; i < route.path.length; i++) {
      const key = pointKey(route.path[i]), entries = byPoint.get(key) ?? [];
      const chainage = route.distances[i];
      if (i < route.path.length - 1 && allowsForward(route.oneWay))
        entries.push({ route, chainage, direction: 1, yaw: heading(route, i, 1) });
      if (i > 0 && allowsReverse(route.oneWay))
        entries.push({ route, chainage, direction: -1, yaw: heading(route, i - 1, -1) });
      byPoint.set(key, entries);
    }
  }
  for (const route of routes) {
    for (const direction of [1, -1] as const) {
      if (direction === 1 ? !allowsForward(route.oneWay) : !allowsReverse(route.oneWay)) continue;
      const end = direction === 1 ? route.path.length - 1 : 0;
      const yaw = heading(route, direction === 1 ? end - 1 : end, direction);
      // Continue along a shared vertex when the headings are within 60 degrees.
      // Sharper turns need an explicit turning path to keep the car inside the junction.
      let bestAngle = Math.PI / 3;
      for (const entry of byPoint.get(pointKey(route.path[end])) ?? []) {
        if (entry.route === route && entry.direction !== direction) continue;
        const delta = angleDelta(yaw, entry.yaw);
        if (Math.abs(delta) >= bestAngle) continue;
        bestAngle = Math.abs(delta);
        route.next[direction] = {
          ...entry, turnYaw: yaw + delta / 2, scale: Math.min(route.carScale, entry.route.carScale),
        };
      }
    }
  }
}

function carMaterial(material: T.MeshStandardMaterial, night?: { value: number }) {
  material.onBeforeCompile = (shader) => {
    if (night) shader.uniforms.uNight = night;
    shader.vertexShader = shader.vertexShader.replace(
      "void main() {",
      `attribute float carVisibility;
       varying float vCarVisibility;
       ${night ? "varying vec3 vCarLocal;" : ""}
       void main() {
         vCarVisibility = carVisibility;
         ${night ? "vCarLocal = position;" : ""}`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "void main() {",
        `varying float vCarVisibility;
         ${night ? "varying vec3 vCarLocal; uniform float uNight;" : ""}
         float dither2(vec2 p) {
           return 2.0 * mod(p.x + p.y, 2.0) + mod(p.y, 2.0);
         }
         void main() {
           vec2 p = floor(gl_FragCoord.xy);
           float threshold = (4.0 * dither2(p) + dither2(floor(p / 2.0)) + 0.5) / 16.0;
           if (vCarVisibility < threshold) discard;`,
      );
    if (night) shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
       // Paired lamps wrap from the front onto the top of the bumper so they read from above.
       float lampX = abs(vCarLocal.x);
       float lamps = smoothstep(.34, .38, lampX) * (1.0 - smoothstep(.72, .76, lampX))
         * smoothstep(1.62, 1.76, vCarLocal.z) * smoothstep(.12, .24, vCarLocal.y);
       totalEmissiveRadiance += vec3(1.0, .88, .61) * lamps * uNight * 2.5;`,
    );
  };
  material.customProgramCacheKey = () => night ? "traffic-body" : "traffic-glass";
  return material;
}

export function traffic(roads: Road[], height: Height, profiles?: RoadProfiles) {
  const group = new T.Group(), rng = random(9231);
  const routes = roads
    .filter((r) => !isTunnel(r) && r.width >= BODY_WIDTH * MIN_CAR_SCALE && !footpathKinds.has(r.kind) &&
      !["construction", "proposed", "raceway", "platform"].includes(r.kind) &&
      !["private", "no"].includes((r as Road & { access?: string }).access ?? ""))
    .map(makeRoute)
    .filter((r) => r.total > 0);
  connectRoutes(routes);
  const spawnRoutes = routes.filter((r) => r.total > 38);
  const count = Math.min(100, Math.round(spawnRoutes.reduce((s, r) => s + r.total, 0) / 115));
  const cars = Array.from({ length: count }, () => {
    const route = spawnRoutes[Math.floor(rng() * spawnRoutes.length)];
    const chainage = rng() * route.total;
    const speed = 3.2 + 4 * rng();
    const direction: Direction = !allowsForward(route.oneWay) ? -1
      : !allowsReverse(route.oneWay) || rng() > 0.5 ? 1 : -1;
    return { route, chainage, speed, direction, entry: undefined as Junction | undefined };
  });

  const night = { value: 0 };
  const body = new T.InstancedMesh(
    new T.BoxGeometry(BODY_WIDTH, 0.77, 3.9),
    carMaterial(new T.MeshStandardMaterial({ roughness: 0.56 }), night),
    count,
  );
  const glass = new T.InstancedMesh(
    new T.BoxGeometry(1.43, 0.61, 1.98),
    carMaterial(new T.MeshStandardMaterial({ color: "#536c73", roughness: 0.35 })),
    count,
  );
  const visibility = new T.InstancedBufferAttribute(new Float32Array(count), 1);
  visibility.setUsage(T.DynamicDrawUsage);
  body.geometry.setAttribute("carVisibility", visibility);
  glass.geometry.setAttribute("carVisibility", visibility);
  const colors = ["#e6e4d5", "#faf7e9", "#b45442", "#53777a", "#d4a44e", "#596b74", "#83918b"];
  cars.forEach((_, i) => body.setColorAt(i, new T.Color(colors[Math.floor(rng() * colors.length)])));
  group.add(body, glass);
  body.frustumCulled = glass.frustumCulled = false;
  body.instanceMatrix.setUsage(T.DynamicDrawUsage);
  glass.instanceMatrix.setUsage(T.DynamicDrawUsage);

  const obj = new T.Object3D();
  const smoothstep = T.MathUtils.smoothstep;
  const update = (dt: number) => {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      let remaining = c.speed * dt;
      for (;;) {
        const endDistance = c.direction === 1 ? c.route.total - c.chainage : c.chainage;
        if (remaining < endDistance) {
          c.chainage += c.direction * remaining;
          break;
        }
        remaining -= endDistance;
        const next = c.route.next[c.direction];
        c.entry = next;
        if (next) {
          c.route = next.route;
          c.direction = next.direction;
          c.chainage = next.chainage;
        } else {
          c.chainage = c.direction === 1 ? 0 : c.route.total;
        }
      }

      const { route, direction, chainage, entry } = c;
      const endDistance = direction === 1 ? route.total - chainage : chainage;
      const startDistance = entry ? Math.abs(chainage - entry.chainage) : route.total - endDistance;
      const exit = route.next[direction];
      const fadeDistance = Math.min(9, route.total / 3);
      visibility.setX(i, (entry ? 1 : smoothstep(startDistance, 0, fadeDistance)) *
        (exit ? 1 : smoothstep(endDistance, 0, fadeDistance)));

      let j = 0;
      while (j < route.yaw.length - 1 && route.distances[j + 1] <= chainage) j++;
      const a = route.path[j], b = route.path[j + 1];
      const segment = route.distances[j + 1] - route.distances[j];
      const along = chainage - route.distances[j];
      const f = along / segment;
      const baseYaw = heading(route, j, direction);
      let yaw = baseYaw, scale = route.carScale, lane = route.laneOffset;
      // Share the tangent at a polyline vertex so both heading and lane position stay continuous.
      const cornerDistance = Math.min(3, segment / 2);
      if (j > 0 && along < cornerDistance)
        yaw += angleDelta(baseYaw, heading(route, j - 1, direction)) * 0.5 *
          (1 - smoothstep(along, 0, cornerDistance));
      if (j + 1 < route.yaw.length && segment - along < cornerDistance)
        yaw += angleDelta(baseYaw, heading(route, j + 1, direction)) * 0.5 *
          (1 - smoothstep(segment - along, 0, cornerDistance));

      const junctionDistance = Math.min(6, (startDistance + endDistance) / 2);
      const junction = startDistance < endDistance ? entry : exit;
      if (junction) {
        const t = smoothstep(Math.min(startDistance, endDistance), 0, junctionDistance);
        lane *= t;
        scale = T.MathUtils.lerp(junction.scale, scale, t);
        yaw += angleDelta(yaw, junction.turnYaw) * (1 - t);
      }
      const x = a[0] + f * (b[0] - a[0]) - Math.cos(yaw) * lane;
      const z = a[1] + f * (b[1] - a[1]) + Math.sin(yaw) * lane;
      obj.rotation.y = yaw;
      obj.scale.set(scale, 1, 1);
      obj.position.set(x, height(x, z) + (profiles?.get(route.roadId)?.sample(chainage) ?? 0) + 1.14, z);
      obj.updateMatrix();
      body.setMatrixAt(i, obj.matrix);
      obj.position.y += 0.61;
      obj.updateMatrix();
      glass.setMatrixAt(i, obj.matrix);
    }
    body.instanceMatrix.needsUpdate = glass.instanceMatrix.needsUpdate = visibility.needsUpdate = true;
  };
  update(0);
  return { group, update, setDaylight(daylight: number) { night.value = 1 - daylight; } };
}
