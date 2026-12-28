import * as THREE from 'three';

/**
 * Infinite dual-scale metric CAD floor grid using fwidth() screen-space derivatives
 * (1 single quad, razor-sharp at any zoom level, smooth radial horizon fade).
 */
export function createInfiniteCadGrid(floorY = -92): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(2400, 2400);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMinorStep: { value: 10.0 },
      uMajorStep: { value: 50.0 },
      uMinorColor: { value: new THREE.Color('#cbd5e1') },
      uMajorColor: { value: new THREE.Color('#94a3b8') },
      uFadeRadius: { value: 1100.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uMinorStep;
      uniform float uMajorStep;
      uniform vec3 uMinorColor;
      uniform vec3 uMajorColor;
      uniform float uFadeRadius;
      varying vec3 vWorldPos;

      float gridLine(vec2 coord, float stepSize, float thickness) {
        vec2 scaled = coord / stepSize;
        vec2 grid = abs(fract(scaled - 0.5) - 0.5) / fwidth(scaled);
        float line = min(grid.x, grid.y);
        return 1.0 - min(line / thickness, 1.0);
      }

      void main() {
        float minor = gridLine(vWorldPos.xz, uMinorStep, 1.0) * 0.35;
        float major = gridLine(vWorldPos.xz, uMajorStep, 1.25) * 0.65;
        float dist = length(vWorldPos.xz);
        float fade = smoothstep(uFadeRadius, uFadeRadius * 0.12, dist);

        vec3 color = mix(uMinorColor, uMajorColor, clamp(major / max(minor + major, 0.001), 0.0, 1.0));
        float alpha = clamp(max(minor, major), 0.0, 0.72) * fade;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, floorY, 0);
  mesh.renderOrder = -10;
  mesh.name = 'cad-infinite-grid';
  return mesh;
}
