import * as T from "three";
import { hash, random } from "./geography";

export type WeatherMode = "clear" | "rain" | "snow" | "fog";

const atmosphere = {
  rain: { night: "#26384e", day: "#7d94a5", sun: 0.37, ambient: 0.92, tint: 0.82 },
  snow: { night: "#3b4c65", day: "#c5d6e1", sun: 0.52, ambient: 1.06, tint: 0.76 },
  fog: { night: "#454f62", day: "#bdc8cb", sun: 0.32, ambient: 1.04, tint: 0.86 },
};

function precipitation(count: number) {
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute([
    -1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0,
  ], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  // A dedicated, seeded stream keeps particle patterns independent of scene content.
  const rng = random(hash("weather:precipitation"));
  const particles = new Float32Array(count * 4);
  for (let i = 0; i < particles.length; i++) particles[i] = rng();
  geometry.setAttribute("particle", new T.InstancedBufferAttribute(particles, 4));
  geometry.instanceCount = count;

  const uniforms = {
    time: { value: 0 },
    viewport: { value: new T.Vector2(1, 1) },
    depthRange: { value: new T.Vector2() },
    snow: { value: 0 },
    daylight: { value: 1 },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      attribute vec4 particle;
      uniform float time, snow;
      uniform vec2 viewport, depthRange;
      varying vec2 shape;
      varying float strength;
      void main() {
        float layer = particle.z;
        float speed = mix(0.44, 0.88, layer);
        vec2 travel = vec2(time * speed * 0.28, -time * speed);
        if (snow > 0.5) {
          float phase = particle.w * 6.283185;
          travel = vec2(time * speed * 0.045 + sin(time * 1.45 + phase) * 0.037,
                        -time * speed * 0.21);
        }
        travel.x *= viewport.y / viewport.x;
        // Wrap beyond the viewport so the full quad has left before it reappears.
        vec2 center = fract(particle.xy + travel) * 2.20 - 1.10;
        vec2 pixel = position.xy;
        if (snow > 0.5) {
          pixel *= mix(1.2, 3.7, layer) * mix(0.72, 1.24, particle.w);
        } else {
          pixel *= vec2(mix(0.62, 1.19, layer), mix(4.2, 12.5, layer));
          pixel.x -= pixel.y * 0.28;
        }
        // Map the particle's distance through the actual camera projection for scene occlusion.
        float depth = mix(depthRange.x, depthRange.y, layer);
        vec4 projected = projectionMatrix * vec4(0.0, 0.0, -depth, 1.0);
        gl_Position = vec4(center + pixel * 2.0 / viewport, projected.z, 1.0);
        shape = position.xy;
        strength = mix(0.36, 0.88, layer) * mix(0.72, 1.0, particle.w);
      }
    `,
    fragmentShader: `
      uniform float snow, daylight;
      varying vec2 shape;
      varying float strength;
      void main() {
        vec3 color = mix(vec3(0.35, 0.49, 0.65), vec3(0.82, 0.92, 1.0), daylight);
        float alpha;
        if (snow > 0.5) {
          float radius = length(shape);
          alpha = (1.0 - smoothstep(0.18, 1.0, radius)) * 0.93;
          color = mix(color, vec3(0.96, 0.98, 1.0), 0.52);
        } else {
          alpha = (1.0 - smoothstep(0.15, 1.0, abs(shape.x)))
                  * (1.0 - smoothstep(0.1, 1.0, abs(shape.y))) * 0.78;
        }
        gl_FragColor = vec4(color, alpha * strength);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = "Simulated precipitation";
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return { mesh, uniforms };
}

export function createWeather(scene: T.Scene, camera: T.OrthographicCamera, coarsePointer: boolean) {
  const fog = new T.Fog("#bdc8cb");
  const cloud = new T.Color();
  const cloudDay = new T.Color();
  let mode: WeatherMode = "clear";
  let particles: ReturnType<typeof precipitation> | undefined;
  let width = 1, height = 1;

  return {
    setMode(next: WeatherMode) {
      if (mode === next) return false;
      mode = next;
      scene.fog = mode === "fog" ? fog : null;
      const active = mode === "rain" || mode === "snow";
      if (active && !particles) {
        particles = precipitation(coarsePointer ? 600 : 920);
        particles.uniforms.viewport.value.set(width, height);
        scene.add(particles.mesh);
      }
      if (particles) {
        particles.mesh.visible = active;
        particles.uniforms.snow.value = Number(mode === "snow");
        particles.uniforms.time.value = 0;
      }
      return true;
    },
    applyLighting(
      daylight: number, top: T.Color, mid: T.Color, low: T.Color,
      sun: T.DirectionalLight, ambient: T.HemisphereLight,
    ) {
      if (mode === "clear") return 1;
      const style = atmosphere[mode];
      cloud.set(style.night).lerp(cloudDay.set(style.day), daylight);
      top.lerp(cloud, style.tint * 0.8).multiplyScalar(mode === "rain" ? 0.82 : 0.94);
      mid.lerp(cloud, style.tint);
      low.lerp(cloud, style.tint * 0.94);
      fog.color.copy(low);
      sun.intensity *= style.sun;
      sun.color.lerp(cloud, 0.32);
      ambient.intensity *= style.ambient;
      ambient.color.lerp(cloud, 0.36);
      ambient.groundColor.lerp(cloud, 0.20);
      if (particles) particles.uniforms.daylight.value = daylight;
      return style.sun;
    },
    resize(w: number, h: number) {
      width = w;
      height = h;
      particles?.uniforms.viewport.value.set(w, h);
    },
    update(dt: number, target: T.Vector3) {
      const active = mode === "rain" || mode === "snow";
      if (mode === "clear") return false;
      const distance = camera.position.distanceTo(target);
      const span = (camera.top - camera.bottom) / camera.zoom;
      if (mode === "fog") {
        // OrbitControls keeps the target on the view axis. Relative depth keeps
        // the near side readable as it pans or changes the orthographic scale.
        fog.near = Math.max(camera.near, distance - span * 0.39);
        fog.far = Math.max(fog.near + 1, distance + span * 0.58);
      }
      if (active && particles) {
        particles.uniforms.time.value += dt;
        particles.uniforms.depthRange.value.set(
          Math.max(camera.near + 1, distance - span * 0.92),
          Math.min(camera.far - 1, distance + span * 0.12),
        );
      }
      return active;
    },
  };
}
