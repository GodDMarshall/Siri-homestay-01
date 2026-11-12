// The WebGL side of the depth stage: one context on one canvas, one program, a handful of
// textures. It knows nothing about scrolling, React or the manifest; the stage controller feeds it
// bitmaps and a frame description and tells it when to let go.

import type { DepthPixels } from './depth-soften';
import type { UvWindow } from './geometry';
import {
  STAGE_UNIFORMS,
  STAGE_VERTEX_SHADER,
  stageFragmentShader,
  type StageUniform,
} from './shaders';
import { openWebglContext, releaseWebglContext } from './tier';

type Gl = WebGLRenderingContext | WebGL2RenderingContext;

export type TextureKind = 'color' | 'depth';

/** How one photograph is drawn in a frame. */
export interface LayerDraw {
  /** Texture keys as given to `upload`. */
  color: string;
  depth: string;
  window: UvWindow;
  /** Sideways shift in uv per unit of depth. */
  shiftX: number;
  shiftY: number;
  /** Extra magnification of the nearest plane. */
  push: number;
  /** The depth (0 far to 1 near) that does not move. */
  focal: number;
  /** The uv point the camera pushes towards. */
  pivotX: number;
  pivotY: number;
}

export interface FrameDraw {
  a: LayerDraw;
  /** The photograph being dissolved in, with `mix` above zero. */
  b: LayerDraw | null;
  mix: number;
  /** How much the dissolve follows depth, 0 for a plain cross-fade. */
  depthBias: number;
  /** Linear-light gain (1 = as shot). */
  gain: number;
  vignette: number;
  grain: number;
  grainSeed: number;
}

export interface DepthRendererOptions {
  /** Depth samples per pixel on the coarse walk. */
  steps: number;
  /** Halving steps after the coarse walk. */
  refine: number;
  /** The context was taken away by the browser; nothing can be drawn until `onRestored`. */
  onLost: () => void;
  /** The context is back and empty: every texture must be uploaded again. */
  onRestored: () => void;
}

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: false,
  preserveDrawingBuffer: false,
  // The shader is light; do not wake a discrete GPU for it.
  powerPreference: 'default',
};

const MOVEMENT_EPSILON = 1e-6;

function compile(gl: Gl, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

interface GlResources {
  program: WebGLProgram;
  vertex: WebGLShader;
  fragment: WebGLShader;
  buffer: WebGLBuffer;
  uniforms: Record<StageUniform, WebGLUniformLocation | null>;
}

function build(gl: Gl, steps: number, refine: number): GlResources | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, STAGE_VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, stageFragmentShader(steps, refine));
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  if (!vertex || !fragment || !program || !buffer) {
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    if (program) gl.deleteProgram(program);
    if (buffer) gl.deleteBuffer(buffer);
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.bindAttribLocation(program, 0, 'a_position');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    gl.deleteBuffer(buffer);
    return null;
  }

  // One triangle that covers the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.useProgram(program);
  const uniforms = {} as Record<StageUniform, WebGLUniformLocation | null>;
  for (const name of STAGE_UNIFORMS) uniforms[name] = gl.getUniformLocation(program, name);
  gl.uniform1i(uniforms.u_colorA, 0);
  gl.uniform1i(uniforms.u_depthA, 1);
  gl.uniform1i(uniforms.u_colorB, 2);
  gl.uniform1i(uniforms.u_depthB, 3);

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  return { program, vertex, fragment, buffer, uniforms };
}

export class DepthRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: Gl;
  private readonly options: DepthRendererOptions;
  private resources: GlResources | null;
  private readonly textures = new Map<string, WebGLTexture>();
  private lost = false;
  private disposed = false;

  private constructor(
    canvas: HTMLCanvasElement,
    gl: Gl,
    resources: GlResources,
    options: DepthRendererOptions,
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.resources = resources;
    this.options = options;
    canvas.addEventListener('webglcontextlost', this.handleLost);
    canvas.addEventListener('webglcontextrestored', this.handleRestored);
  }

  /** Null when the browser will not give a context or the shader does not compile. */
  static create(canvas: HTMLCanvasElement, options: DepthRendererOptions): DepthRenderer | null {
    const gl = openWebglContext(canvas, CONTEXT_ATTRIBUTES);
    if (!gl) return null;
    const resources = build(gl, options.steps, options.refine);
    if (!resources) {
      releaseWebglContext(gl);
      return null;
    }
    return new DepthRenderer(canvas, gl, resources, options);
  }

  /** False while the context is lost. */
  get usable(): boolean {
    return !this.lost && !this.disposed && this.resources !== null;
  }

  get maxTextureSize(): number {
    const value: unknown = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE);
    return typeof value === 'number' ? value : 2048;
  }

  has(key: string): boolean {
    return this.textures.has(key);
  }

  private store(key: string, write: (gl: Gl) => void): boolean {
    if (!this.usable) return false;
    const { gl } = this;
    const texture = this.textures.get(key) ?? gl.createTexture();
    if (!texture) return false;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    write(gl);
    // The variants are not powers of two: WebGL 1 then allows neither mipmaps nor repeat, and
    // neither is wanted (a variant close to the drawn size is chosen instead).
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.textures.set(key, texture);
    return true;
  }

  /** Uploads a decoded image. Photographs keep their colour; depth maps become one channel. */
  upload(key: string, source: TexImageSource, kind: TextureKind): boolean {
    return this.store(key, (gl) => {
      const format = kind === 'depth' ? gl.LUMINANCE : gl.RGB;
      gl.texImage2D(gl.TEXTURE_2D, 0, format, format, gl.UNSIGNED_BYTE, source);
    });
  }

  /** Uploads a depth map that was prepared on the CPU (see depth-soften.ts). */
  uploadDepthPixels(key: string, pixels: DepthPixels): boolean {
    return this.store(key, (gl) => {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.LUMINANCE,
        pixels.width,
        pixels.height,
        0,
        gl.LUMINANCE,
        gl.UNSIGNED_BYTE,
        pixels.data,
      );
    });
  }

  /** Deletes every texture whose key is not in `keys`. */
  retain(keys: ReadonlySet<string>): void {
    for (const [key, texture] of this.textures) {
      if (keys.has(key)) continue;
      this.gl.deleteTexture(texture);
      this.textures.delete(key);
    }
  }

  /** Sets the drawing-buffer size; returns true when it changed (the canvas is then blank). */
  resize(width: number, height: number): boolean {
    if (this.canvas.width === width && this.canvas.height === height) return false;
    this.canvas.width = width;
    this.canvas.height = height;
    return true;
  }

  private bind(unit: number, key: string): boolean {
    const texture = this.textures.get(key);
    if (!texture) return false;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    return true;
  }

  /** Draws one frame. Returns false if it could not (context lost, a texture missing). */
  draw(frame: FrameDraw): boolean {
    const { gl, resources } = this;
    if (!this.usable || !resources) return false;
    const { a } = frame;
    const b = frame.b && frame.mix > 0 ? frame.b : null;
    if (!this.bind(0, a.color) || !this.bind(1, a.depth)) return false;
    if (b) {
      if (!this.bind(2, b.color) || !this.bind(3, b.depth)) return false;
    } else {
      // Samplers must point at complete textures even when the shader does not read them.
      this.bind(2, a.color);
      this.bind(3, a.depth);
    }

    const moves = (layer: LayerDraw) =>
      Math.abs(layer.shiftX) > MOVEMENT_EPSILON ||
      Math.abs(layer.shiftY) > MOVEMENT_EPSILON ||
      layer.push > MOVEMENT_EPSILON;
    const second = b ?? a;
    const { uniforms } = resources;

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(resources.program);
    gl.uniform4f(uniforms.u_windowA, a.window.u, a.window.v, a.window.width, a.window.height);
    gl.uniform4f(
      uniforms.u_windowB,
      second.window.u,
      second.window.v,
      second.window.width,
      second.window.height,
    );
    gl.uniform4f(uniforms.u_cameraA, a.shiftX, a.shiftY, a.push, a.focal);
    gl.uniform4f(uniforms.u_cameraB, second.shiftX, second.shiftY, second.push, second.focal);
    gl.uniform4f(uniforms.u_pivot, a.pivotX, a.pivotY, second.pivotX, second.pivotY);
    gl.uniform4f(
      uniforms.u_blend,
      b ? frame.mix : 0,
      frame.depthBias,
      moves(a) ? 1 : 0,
      b && moves(b) ? 1 : 0,
    );
    gl.uniform4f(uniforms.u_grade, frame.gain, frame.vignette, frame.grain, frame.grainSeed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  /** Deletes everything and gives the context back to the browser at once. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.handleLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestored);
    const { gl, resources } = this;
    if (!this.lost) {
      for (const texture of this.textures.values()) gl.deleteTexture(texture);
      if (resources) {
        gl.deleteBuffer(resources.buffer);
        gl.deleteProgram(resources.program);
        gl.deleteShader(resources.vertex);
        gl.deleteShader(resources.fragment);
      }
    }
    this.textures.clear();
    this.resources = null;
    releaseWebglContext(gl);
  }

  private readonly handleLost = (event: Event): void => {
    // Without preventDefault the browser never restores the context.
    event.preventDefault();
    this.lost = true;
    this.textures.clear();
    this.resources = null;
    this.options.onLost();
  };

  private readonly handleRestored = (): void => {
    if (this.disposed) return;
    this.resources = build(this.gl, this.options.steps, this.options.refine);
    this.lost = this.resources === null;
    if (!this.lost) this.options.onRestored();
  };
}
