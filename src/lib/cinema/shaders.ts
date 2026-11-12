// GLSL for the depth stage. Written in GLSL ES 1.00 so the same source runs in WebGL 1 and in a
// WebGL 2 context.
//
// One full-screen triangle; all the work is in the fragment shader. For every pixel the shader
// finds which point of the photograph is seen there once the camera has moved. A point of depth d
// (1 = near, 0 = far) lands on screen at
//
//     screen = pivot + (source - pivot) * (1 + push * d) + shift * (d - focal)
//
// so near things grow more when the camera pushes in and slide further when it moves sideways.
// The shader walks that relation backwards from the near plane to the far plane and stops at the
// first depth that matches the depth map: the nearest surface wins, as it would in front of a real
// camera. A few halving steps and a final interpolation then place the hit precisely, which
// keeps the edges of near things clean.

export const STAGE_VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_st;

void main() {
  // 0..1 across the canvas, origin at the top-left like the photograph's own coordinates.
  v_st = vec2(a_position.x * 0.5 + 0.5, 0.5 - a_position.y * 0.5);
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

/**
 * @param steps  depth samples of the coarse walk from near to far (more on desktop, fewer on phones)
 * @param refine halving steps that then close in on the surface
 */
export function stageFragmentShader(steps: number, refine: number): string {
  return `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

#define STEPS ${Math.max(2, Math.round(steps))}
#define REFINE ${Math.max(0, Math.round(refine))}

varying vec2 v_st;

uniform sampler2D u_colorA;
uniform sampler2D u_depthA;
uniform sampler2D u_colorB;
uniform sampler2D u_depthB;

// xy: uv of the canvas's top-left corner in the photograph, zw: uv size of the canvas.
uniform vec4 u_windowA;
uniform vec4 u_windowB;
// xy: sideways shift in uv per unit of depth, z: push, w: the depth that stays put.
uniform vec4 u_cameraA;
uniform vec4 u_cameraB;
// xy: the point the camera pushes towards in photograph A (uv), zw: the same for B.
uniform vec4 u_pivot;
// x: dissolve from A to B, y: how much the dissolve follows depth (far first),
// z: 1 when A must be displaced, w: 1 when B must be displaced.
uniform vec4 u_blend;
// x: gain, y: vignette, z: grain, w: grain seed.
uniform vec4 u_grade;

vec2 sourceAt(vec2 uv, vec4 camera, vec2 pivot, float height) {
  return pivot + (uv - camera.xy * (height - camera.w) - pivot) / (1.0 + camera.z * height);
}

float gapAt(sampler2D depthMap, vec2 uv, vec4 camera, vec2 pivot, float height) {
  return texture2D(depthMap, sourceAt(uv, camera, pivot, height)).r - height;
}

vec2 displace(sampler2D depthMap, vec2 uv, vec4 camera, vec2 pivot) {
  // Coarse walk: the first height at or below the surface, and the last one above it.
  float below = 0.0;
  float above = 1.0;
  float gapBelow = 1.0;
  float gapAbove = -1.0;
  for (int i = 0; i <= STEPS; i++) {
    float height = 1.0 - float(i) / float(STEPS);
    float gap = gapAt(depthMap, uv, camera, pivot, height);
    if (gap >= 0.0) {
      below = height;
      gapBelow = gap;
      break;
    }
    above = height;
    gapAbove = gap;
  }
  // Halve the stretch between them a few times, so edges do not come out as steps.
  for (int j = 0; j < REFINE; j++) {
    float middle = 0.5 * (below + above);
    float gap = gapAt(depthMap, uv, camera, pivot, middle);
    if (gap >= 0.0) {
      below = middle;
      gapBelow = gap;
    } else {
      above = middle;
      gapAbove = gap;
    }
  }
  float span = gapBelow - gapAbove;
  float t = span > 0.0001 ? clamp(-gapAbove / span, 0.0, 1.0) : 1.0;
  return sourceAt(uv, camera, pivot, mix(above, below, t));
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 uvA = u_windowA.xy + v_st * u_windowA.zw;
  if (u_blend.z > 0.5) {
    uvA = displace(u_depthA, uvA, u_cameraA, u_pivot.xy);
  }
  vec3 color = texture2D(u_colorA, uvA).rgb;

  if (u_blend.x > 0.0) {
    vec2 uvB = u_windowB.xy + v_st * u_windowB.zw;
    if (u_blend.w > 0.5) {
      uvB = displace(u_depthB, uvB, u_cameraB, u_pivot.zw);
    }
    float amount = u_blend.x;
    if (u_blend.y > 0.0) {
      // The far parts of the outgoing photograph change first: light arrives in the sky before
      // it reaches the ground.
      float near = texture2D(u_depthA, uvA).r;
      amount = clamp(u_blend.x * (1.0 + u_blend.y) - u_blend.y * near, 0.0, 1.0);
      amount = amount * amount * (3.0 - 2.0 * amount);
    }
    color = mix(color, texture2D(u_colorB, uvB).rgb, amount);
  }

  color *= u_grade.x;

  float edge = length((v_st - 0.5) * 2.0);
  color *= 1.0 - u_grade.y * smoothstep(0.55, 1.45, edge);

  if (u_grade.z > 0.0) {
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    float noise = hash(gl_FragCoord.xy + u_grade.w) - 0.5;
    color += noise * u_grade.z * 0.14 * (1.0 - 0.6 * luma);
  }

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;
}

/** Names of the uniforms above, in one place so the renderer and the shader cannot drift apart. */
export const STAGE_UNIFORMS = [
  'u_colorA',
  'u_depthA',
  'u_colorB',
  'u_depthB',
  'u_windowA',
  'u_windowB',
  'u_cameraA',
  'u_cameraB',
  'u_pivot',
  'u_blend',
  'u_grade',
] as const;

export type StageUniform = (typeof STAGE_UNIFORMS)[number];
