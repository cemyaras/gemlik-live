import * as T from "three";
import type { Height } from "./geography";

export function quayLights() {
  const positions: number[] = [],
    offsets: number[] = [],
    halos: number[] = [],
    bulbRadius = 1.65,
    poolRadius = 2.35;
  const addLamp = (bulb: T.Vector3, surface: Height) => {
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      positions.push(bulb.x, bulb.y, bulb.z);
      offsets.push(u, v);
      halos.push(1);
    }
    // Split each ground quad at its centre so it follows the local grade.
    for (const u of [-1, 0]) for (const v of [-1, 0]) {
      for (const [s, t] of [[u, v], [u, v + 1], [u + 1, v + 1], [u, v], [u + 1, v + 1], [u + 1, v]]) {
        const x = bulb.x + s * poolRadius, z = bulb.z + t * poolRadius;
        positions.push(x, surface(x, z) + 0.035, z);
        offsets.push(s, t);
        halos.push(0);
      }
    }
  };

  const build = () => {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("offset", new T.Float32BufferAttribute(offsets, 2));
    geometry.setAttribute("halo", new T.Float32BufferAttribute(halos, 1));
    geometry.computeBoundingSphere();
    // Billboard offsets are applied in view space, outside the geometry's bounds.
    geometry.boundingSphere!.radius += Math.hypot(bulbRadius, bulbRadius, 0.42);

    const strength = { value: 0 };
    const mesh = new T.Mesh(geometry, new T.ShaderMaterial({
      uniforms: { strength, bulbRadius: { value: bulbRadius } },
      transparent: true,
      blending: T.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      vertexShader: `
        attribute vec2 offset;
        attribute float halo;
        uniform float bulbRadius;
        varying vec2 vOffset;
        varying float vHalo;
        void main() {
          vOffset = offset;
          vHalo = halo;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          // Move the halo in front of the lamp housing while retaining scene occlusion.
          view.xyz += halo * vec3(offset * bulbRadius, 0.42);
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: `
        uniform float strength;
        varying vec2 vOffset;
        varying float vHalo;
        void main() {
          float radius = length(vOffset);
          float falloff = 1.0 - smoothstep(0.0, 1.0, radius);
          float core = 1.0 - smoothstep(0.03, 0.38, radius);
          vec3 amber = vec3(1.0, 0.42, 0.13);
          vec3 tint = mix(amber, vec3(1.0, 0.83, 0.53), core * vHalo);
          float pool = 0.23 * falloff * falloff;
          float glow = 0.24 * falloff * falloff + 0.66 * core;
          gl_FragColor = vec4(tint, strength * mix(pool, glow, vHalo));
          #include <colorspace_fragment>
        }
      `,
    }));
    mesh.name = "Waterfront lamp glow";
    mesh.visible = false;
    return {
      mesh,
      setStrength(value: number) {
        strength.value = value;
        mesh.visible = value > 0 && positions.length > 0;
      },
    };
  };

  return { addLamp, build };
}
