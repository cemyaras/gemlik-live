import * as T from "three";
import type { Height, Point, Road } from "./geography";
import { hash, random } from "./geography";
import { isBridge, isTunnel, roadPath } from "./bridges";
import type { RoadProfiles } from "./bridges";

const BODY_WIDTH = 1.7;
const MIN_CAR_SCALE = 0.75;
export const footpathKinds = new Set([
  "footway", "pedestrian", "path", "steps", "bridleway", "cycleway", "corridor", "track",
]);

type Direction = 1 | -1;
type TrafficRoad = Road & { access?: string; junction?: string };
type Way = {
  road: TrafficRoad;
  path: Point[];
  total: number;
  routes: Route[];
};
type Route = {
  path: Point[];
  distances: number[];
  yaw: number[];
  total: number;
  offset: number;
  profile: ReturnType<RoadProfiles["get"]>;
  carScale: number;
  laneOffset: number;
  ends: [boolean, boolean];
  edges: Partial<Record<Direction, Edge>>;
};
type Edge = { route: Route; direction: Direction; exits: Turn[]; weight: number };
type Turn = { edge: Edge; yaw: number; scale: number; weight: number };
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const pointKey = ([x, z]: Point) => `${x},${z}`;
const heading = (route: Route, segment: number, direction: Direction) =>
  route.yaw[segment] + (direction < 0 ? Math.PI : 0);

function isDriveable(road: TrafficRoad) {
  return !isTunnel(road) && road.width >= BODY_WIDTH * MIN_CAR_SCALE &&
    !footpathKinds.has(road.kind) && !["construction", "proposed", "raceway", "platform"].includes(road.kind) &&
    ["yes", "permissive", "designated"].includes(road.access ?? "yes") &&
    !["alternating", "reversible"].includes(String(road.oneway));
}

function makeRoute(way: Way, first: number, last: number, profiles?: RoadProfiles) {
  const { road } = way;
  const path = way.path.slice(first, last + 1);
  const distances = [0], yaw: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const dx = path[i][0] - path[i - 1][0], dz = path[i][1] - path[i - 1][1];
    distances.push(distances[i - 1] + Math.hypot(dx, dz));
    yaw.push(Math.atan2(dx, dz));
  }
  const carScale = Math.min(1, Math.max(MIN_CAR_SCALE, road.width / 2.4));
  const edgeClearance = Math.max(0, (road.width - BODY_WIDTH * carScale) / 2);
  const route: Route = {
    path, distances, yaw, total: distances[distances.length - 1], offset: way.total,
    profile: profiles?.get(road.id), carScale,
    laneOffset: Math.min(1.55, road.width * 0.19, edgeClearance),
    ends: [first === 0, last === way.path.length - 1], edges: {},
  };
  if (road.oneway !== "-1") route.edges[1] = { route, direction: 1, exits: [], weight: 0 };
  const impliedOneWay = road.oneway === undefined && (road.junction === "roundabout" || road.kind === "motorway");
  if (!impliedOneWay && road.oneway !== true && road.oneway !== "yes" && road.oneway !== "1")
    route.edges[-1] = { route, direction: -1, exits: [], weight: 0 };
  way.routes.push(route);
  way.total += route.total;
  return route;
}

function lift(route: Route, distance: number) {
  return route.profile?.sample(route.offset + distance) ?? 0;
}

export function buildTrafficGraph(roads: TrafficRoad[], profiles?: RoadProfiles) {
  const ways: Way[] = roads.filter(isDriveable).map((road) => ({
    road, path: roadPath(road.path), total: 0, routes: [],
  })).filter((way) => way.path.length > 1);
  const vertexCounts = new Map<string, number>();
  for (const { path } of ways) {
    for (const point of path) {
      const key = pointKey(point);
      vertexCounts.set(key, (vertexCounts.get(key) ?? 0) + 1);
    }
  }

  type VertexEnd = { way: Way; route: Route; index: 0 | 1 };
  const junctions = new Map<string, VertexEnd[]>();
  let segments = 0;
  for (const way of ways) {
    let first = 0;
    for (let last = 1; last < way.path.length; last++) {
      if (last !== way.path.length - 1 && vertexCounts.get(pointKey(way.path[last])) === 1) continue;
      const route = makeRoute(way, first, last, profiles);
      for (const index of [0, 1] as const) {
        const key = pointKey(way.path[index === 0 ? first : last]);
        const ends = junctions.get(key) ?? [];
        ends.push({ way, route, index });
        junctions.set(key, ends);
      }
      segments++;
      first = last;
    }
  }

  let turns = 0, sharpTurns = 0, intersections = 0;
  for (const ends of junctions.values()) {
    let connected = false;
    for (const a of ends) {
      const edge = a.route.edges[a.index === 0 ? -1 : 1];
      if (!edge) continue;
      const incoming = heading(a.route, a.index === 0 ? 0 : a.route.yaw.length - 1, edge.direction);
      const aBridge = isBridge(a.way.road), aLayer = a.way.road.layer ?? (aBridge ? 1 : 0);
      for (const b of ends) {
        if (a === b) continue;
        const next = b.route.edges[b.index === 0 ? 1 : -1];
        if (!next) continue;
        const outgoing = heading(b.route, b.index === 0 ? 0 : b.route.yaw.length - 1, next.direction);
        const angle = angleDelta(incoming, outgoing), bend = Math.abs(angle);
        if (bend > 3 * Math.PI / 4) continue;
        const bBridge = isBridge(b.way.road), bLayer = b.way.road.layer ?? (bBridge ? 1 : 0);
        // A mapped approach may join the end of a bridge across a layer change.
        // Crossings through the interior of different grades cannot form turns.
        if ((aLayer !== bLayer || aBridge !== bBridge) &&
          !(aBridge !== bBridge && a.route.ends[a.index] && b.route.ends[b.index] && bend < Math.PI / 3)) continue;
        if (Math.abs(lift(a.route, a.index ? a.route.total : 0) -
          lift(b.route, b.index ? b.route.total : 0)) > 0.001) continue;
        edge.weight += 1 - bend / Math.PI;
        edge.exits.push({
          edge: next, yaw: incoming + angle / 2, scale: Math.min(a.route.carScale, b.route.carScale),
          weight: edge.weight,
        });
        turns++;
        if (bend >= Math.PI / 3) sharpTurns++;
        if (a.way !== b.way) connected = true;
      }
    }
    if (connected) intersections++;
  }
  return { ways, stats: { roads: ways.length, segments, intersections, turns, sharpTurns } };
}

function chooseTurn(edge: Edge, rng: () => number) {
  const choice = rng() * edge.weight;
  for (let i = 0; i < edge.exits.length; i++)
    if (choice < edge.exits[i].weight) return edge.exits[i];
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
  const { ways } = buildTrafficGraph(roads, profiles);
  const spawnWays = ways.filter((way) => way.total > 38);
  const count = Math.min(100, Math.round(spawnWays.reduce((sum, way) => sum + way.total, 0) / 115));
  const cars = Array.from({ length: count }, (_, i) => {
    const way = spawnWays[Math.floor(rng() * spawnWays.length)];
    const position = rng() * way.total;
    const speed = 3.2 + 4 * rng();
    const route = way.routes.find((r) => position < r.offset + r.total) ?? way.routes[way.routes.length - 1];
    const forward = route.edges[1], reverse = route.edges[-1];
    const edge = reverse && (!forward || rng() <= 0.5) ? reverse : forward!;
    const turns = random(hash(`${way.road.id}:traffic:${i}`));
    const start = edge.direction === 1 ? way.routes[0] : way.routes[way.routes.length - 1];
    return {
      edge, speed, turns, chainage: position - route.offset, restart: start.edges[edge.direction]!,
      entry: undefined as Turn | undefined, exit: chooseTurn(edge, turns), endFade: 1,
    };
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
  const nightCount = Math.round(count * 0.28);
  let activity = count;
  const updateVisibility = () => {
    for (let i = 0; i < cars.length; i++)
      visibility.setX(i, cars[i].endFade * T.MathUtils.clamp(activity - i, 0, 1));
    body.count = glass.count = Math.ceil(activity);
    visibility.needsUpdate = true;
  };

  const update = (dt: number) => {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      let remaining = c.speed * dt;
      for (;;) {
        const { route, direction } = c.edge;
        const endDistance = direction === 1 ? route.total - c.chainage : c.chainage;
        if (remaining < endDistance) {
          c.chainage += direction * remaining;
          break;
        }
        remaining -= endDistance;
        c.entry = c.exit;
        c.edge = c.entry?.edge ?? c.restart;
        c.chainage = c.edge.direction === 1 ? 0 : c.edge.route.total;
        c.exit = chooseTurn(c.edge, c.turns);
      }

      const { route, direction } = c.edge;
      const { chainage, entry, exit } = c;
      const endDistance = direction === 1 ? route.total - chainage : chainage;
      const startDistance = route.total - endDistance;
      const fadeDistance = Math.min(9, route.total / 3);
      c.endFade = (entry ? 1 : smoothstep(startDistance, 0, fadeDistance)) *
        (exit ? 1 : smoothstep(endDistance, 0, fadeDistance));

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
        yaw += angleDelta(yaw, junction.yaw) * (1 - t);
      }
      const x = a[0] + f * (b[0] - a[0]) - Math.cos(yaw) * lane;
      const z = a[1] + f * (b[1] - a[1]) + Math.sin(yaw) * lane;
      obj.rotation.y = yaw;
      obj.scale.set(scale, 1, 1);
      obj.position.set(x, height(x, z) + lift(route, chainage) + 1.14, z);
      obj.updateMatrix();
      body.setMatrixAt(i, obj.matrix);
      obj.position.y += 0.61;
      obj.updateMatrix();
      glass.setMatrixAt(i, obj.matrix);
    }
    body.instanceMatrix.needsUpdate = glass.instanceMatrix.needsUpdate = true;
    updateVisibility();
  };
  update(0);
  return {
    group, update,
    setDaylight(daylight: number) { night.value = 1 - daylight; },
    setHour(hour: number) {
      const h = ((hour % 24) + 24) % 24;
      const daytimeTraffic = smoothstep(h, 5, 9) * (1 - smoothstep(h, 18, 23));
      activity = nightCount + (count - nightCount) * daytimeTraffic;
      updateVisibility();
    },
  };
}
