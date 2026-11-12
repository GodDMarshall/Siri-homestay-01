// Runs one depth stage: decides when it may hold a WebGL context, loads the right textures for its
// size, turns scroll progress, pointer and time into a frame, and draws only when that frame
// differs from the last one. Without WebGL it moves the still photographs with CSS transforms
// instead. The React component (components/cinema/stage-core.tsx) owns the DOM and hands it over.

import {
  REST_POSE,
  STAGE_LIMITS,
  frameProgress,
  sampleCamera,
  sequenceAt,
  stageMargin,
  stageOverscan,
  type CameraPose,
  type CameraTrack,
  type StageLimits,
} from './camera';
import { DepthRenderer, type FrameDraw, type LayerDraw } from './depth-renderer';
import { readDepthPixels, softenDepth } from './depth-soften';
import { clamp, clamp01, easeInOutSine, lerp } from './easing';
import { frameLoop } from './frame';
import {
  cameraWindow,
  percentTransformCss,
  restFraming,
  windowTransform,
  type Point,
  type StageFraming,
  type UvWindow,
} from './geometry';
import { acquireContext, releaseContext, touchContext, type ContextHolder } from './gl-budget';
import { currentLook, getTiltStatus, subscribeLook } from './inputs';
import {
  isAbortError,
  loadDecodedImage,
  releaseDecodedImage,
  type DecodedImage,
} from './texture-loader';
import { chooseVariant, type StageMedia } from './variants';

export interface StageFrameConfig {
  item: StageMedia;
  /** Camera track over the photograph's own time on screen (0 to 1). */
  camera?: CameraTrack;
  /** The uv point that zooms and pushes aim at. Defaults to the photograph's focus point. */
  anchor?: Point;
}

export interface StageDrift {
  /** Magnification reached at the end of the drift (1 = none). */
  zoom: number;
  /** Push reached at the end of the drift, 0 to 1 of the tier's limit. */
  push: number;
  durationMs: number;
}

export interface StageConfig {
  frames: readonly StageFrameConfig[];
  /** Progress at which each photograph is shown alone (see `sequenceAt`). */
  stops: readonly number[];
  /** Share of the gap between two stops taken by the dissolve. */
  overlap: number;
  /** How much dissolves follow depth (0 = plain cross-fade). */
  depthBias: number;
  /** Follow the pointer (full tier) or the tilt of the phone (lite tier, once allowed). */
  parallax: boolean;
  /** Share of the tier's shift limit, 0 to 1. */
  strength: number;
  /** The depth (0 far to 1 near) that stays put while the camera moves sideways. */
  focalDepth: number;
  /** A slow move that plays once while the stage is on screen, independent of scrolling. */
  drift: StageDrift | null;
  exposure: number;
  vignette: number;
  grain: number;
  tier: 'full' | 'lite';
  /** Whether this stage may use WebGL at all. */
  webgl: boolean;
}

export interface StageElements {
  /** The stage box. Receives `data-gl="on"` while the canvas is the picture. */
  root: HTMLElement;
  /** One element per photograph, in order, each holding its still photograph. */
  layers: readonly HTMLElement[];
  /** Empty element the canvas is put into. */
  canvasHost: HTMLElement;
  /** The layer that holds hotspots, if the stage has any: it is kept on the picture. */
  overlay: HTMLElement | null;
  canvasClassName: string;
}

interface FrameTextures {
  /** Uploaded and in use. */
  color: string | null;
  depth: string | null;
  /** Chosen for the current size; replaces the ones above once uploaded. */
  wantColor: string | null;
  wantDepth: string | null;
}

const RESIZE_DEBOUNCE_MS = 150;
/** A stage this long out of reach gives its context back. */
const RELEASE_DELAY_MS = 1500;
/** A stage that is near but not yet on screen opens its context once scrolling has paused this long. */
const SCROLL_QUIET_MS = 160;
const SCROLL_POLL_MS = 100;
const NEAR_MARGIN = '75% 0px 75% 0px';
const SIGNATURE_LENGTH = 28;

// Opening a WebGL context and compiling a shader block the main thread for a moment (a few
// milliseconds on a GPU, far longer on a software renderer). A stage that is only approaching the
// screen therefore waits for a pause in scrolling before it does so.
let lastScrollAt = 0;
let scrollWatchers = 0;

function noteScroll(): void {
  lastScrollAt = performance.now();
}

function watchScroll(on: boolean): void {
  scrollWatchers += on ? 1 : -1;
  if (on && scrollWatchers === 1) {
    lastScrollAt = performance.now();
    window.addEventListener('scroll', noteScroll, { passive: true });
  } else if (!on && scrollWatchers === 0) {
    window.removeEventListener('scroll', noteScroll);
  }
}

export class StageController {
  private readonly elements: StageElements;
  private config: StageConfig;
  private limits: StageLimits;

  private progress = 0;
  private near = false;
  private visible = false;
  private width = 0;
  private height = 0;
  private framings: StageFraming[] = [];

  private renderer: DepthRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private glFailed = false;
  private glShown = false;
  private textures: FrameTextures[] = [];
  private readonly loading = new Map<string, 'loading' | 'failed'>();
  private abort: AbortController | null = null;

  private stopFrame: (() => void) | null = null;
  private stopLook: (() => void) | null = null;
  private resizeTimer: number | null = null;
  private releaseTimer: number | null = null;
  private openTimer: number | null = null;
  private driftStart: number | null = null;
  private driftDone = false;
  private grainSeed = 0;
  /** The photograph the loaded textures were chosen around. */
  private textureIndex = -1;
  /** Counts texture changes, so a sharper variant arriving triggers a redraw. */
  private textureEpoch = 0;
  private readonly signature = new Float64Array(SIGNATURE_LENGTH);
  private readonly lastSignature = new Float64Array(SIGNATURE_LENGTH).fill(Number.NaN);
  private readonly poseA: CameraPose = { ...REST_POSE };
  private readonly poseB: CameraPose = { ...REST_POSE };
  private destroyed = false;

  private readonly nearObserver: IntersectionObserver;
  private readonly visibleObserver: IntersectionObserver;
  private readonly resizeObserver: ResizeObserver;

  private readonly holder: ContextHolder = {
    isVisible: () => this.visible,
    evict: () => this.releaseRenderer(),
  };

  constructor(elements: StageElements, config: StageConfig) {
    this.elements = elements;
    this.config = config;
    this.limits = STAGE_LIMITS[config.tier];
    this.textures = config.frames.map(() => ({
      color: null,
      depth: null,
      wantColor: null,
      wantDepth: null,
    }));

    this.nearObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (entry) this.setNear(entry.isIntersecting);
      },
      { rootMargin: NEAR_MARGIN },
    );
    this.visibleObserver = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) this.setVisible(entry.isIntersecting);
    });
    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (this.width === 0 || this.height === 0) {
        this.applySize(width, height);
        return;
      }
      if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(() => {
        this.resizeTimer = null;
        this.applySize(width, height);
      }, RESIZE_DEBOUNCE_MS);
    });

    this.nearObserver.observe(elements.root);
    this.visibleObserver.observe(elements.root);
    this.resizeObserver.observe(elements.root);
  }

  /** Scroll progress of the scene the stage sits in, 0 to 1. */
  setProgress(progress: number): void {
    if (progress === this.progress) return;
    this.progress = progress;
    const { index } = sequenceAt(this.config.stops, this.config.overlap, progress);
    if (index !== this.textureIndex) this.requestTextures();
    this.invalidate();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.nearObserver.disconnect();
    this.visibleObserver.disconnect();
    this.resizeObserver.disconnect();
    if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
    if (this.releaseTimer !== null) window.clearTimeout(this.releaseTimer);
    this.cancelOpen();
    this.stopFrame?.();
    this.stopFrame = null;
    this.stopLook?.();
    this.stopLook = null;
    this.releaseRenderer();
    for (const layer of this.elements.layers) {
      layer.style.transform = '';
      layer.style.opacity = '';
    }
    const { overlay } = this.elements;
    if (overlay) {
      overlay.style.transform = '';
      overlay.style.removeProperty('--look-x');
      overlay.style.removeProperty('--look-y');
    }
  }

  // -------------------------------------------------------------------------------------------
  // Visibility and size.

  private setNear(near: boolean): void {
    if (near === this.near) return;
    this.near = near;
    if (this.releaseTimer !== null) {
      window.clearTimeout(this.releaseTimer);
      this.releaseTimer = null;
    }
    if (near) {
      this.openWhenQuiet();
    } else {
      this.cancelOpen();
      // Textures and the context are given back once the stage has stayed out of reach.
      this.releaseTimer = window.setTimeout(() => {
        this.releaseTimer = null;
        this.releaseRenderer();
      }, RELEASE_DELAY_MS);
    }
  }

  private setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    if (visible) {
      // On screen: the context is needed now. (This is also where a stage that lost its context
      // to a busier one asks again.)
      this.cancelOpen();
      this.ensureRenderer();
      touchContext(this.holder);
      if (this.config.parallax && !this.stopLook) {
        this.stopLook = subscribeLook(() => this.invalidate());
      }
      this.invalidate();
    } else {
      this.stopLook?.();
      this.stopLook = null;
      this.stopFrame?.();
      this.stopFrame = null;
    }
  }

  private applySize(width: number, height: number): void {
    if (this.destroyed || !(width > 0) || !(height > 0)) return;
    this.width = width;
    this.height = height;
    const viewAspect = width / height;
    const { strength, focalDepth } = this.config;
    this.framings = this.config.frames.map(({ item }) =>
      restFraming(
        viewAspect,
        item.aspectRatio,
        item.focus,
        stageMargin(item.aspectRatio, strength, focalDepth),
        stageOverscan(item.aspectRatio, strength, focalDepth),
      ),
    );
    this.framings.forEach((framing, index) => {
      const layer = this.elements.layers[index];
      if (!layer) return;
      layer.style.setProperty('--ox', framing.origin.x.toFixed(4));
      layer.style.setProperty('--oy', framing.origin.y.toFixed(4));
    });
    if (this.renderer) {
      const { width: canvasWidth, height: canvasHeight } = this.canvasSize();
      if (this.renderer.resize(canvasWidth, canvasHeight)) this.lastSignature.fill(Number.NaN);
      this.requestTextures();
      // Setting the size blanks the canvas: draw again before the browser paints.
      if (this.visible) this.render(performance.now());
    }
    this.invalidate();
  }

  private canvasSize(): { width: number; height: number } {
    const ratio = Math.min(window.devicePixelRatio || 1, this.limits.dpr);
    const width = Math.max(1, Math.min(Math.round(this.width * ratio), this.limits.maxCanvasWidth));
    const height = Math.max(1, Math.round((width * this.height) / this.width));
    return { width, height };
  }

  // -------------------------------------------------------------------------------------------
  // WebGL context and textures.

  /** Opens the context at the next pause in scrolling, or at once if the stage is on screen. */
  private openWhenQuiet(): void {
    if (this.renderer || this.glFailed || !this.config.webgl || this.openTimer !== null) return;
    if (this.visible) {
      this.ensureRenderer();
      return;
    }
    watchScroll(true);
    const check = () => {
      if (performance.now() - lastScrollAt < SCROLL_QUIET_MS) {
        this.openTimer = window.setTimeout(check, SCROLL_POLL_MS);
        return;
      }
      this.cancelOpen();
      this.ensureRenderer();
    };
    this.openTimer = window.setTimeout(check, SCROLL_POLL_MS);
  }

  private cancelOpen(): void {
    if (this.openTimer === null) return;
    window.clearTimeout(this.openTimer);
    this.openTimer = null;
    watchScroll(false);
  }

  private ensureRenderer(): void {
    if (this.renderer || this.glFailed || this.destroyed || !this.config.webgl) return;
    if (!acquireContext(this.holder, this.limits.maxContexts)) return;
    const canvas = document.createElement('canvas');
    canvas.className = this.elements.canvasClassName;
    canvas.setAttribute('aria-hidden', 'true');
    const renderer = DepthRenderer.create(canvas, {
      steps: this.limits.steps,
      refine: this.limits.refine,
      onReady: () => this.invalidate(),
      onFailed: () => {
        // No shader: stay on the photograph for good.
        this.glFailed = true;
        this.releaseRenderer();
      },
      onLost: () => {
        this.forgetTextures();
        this.setGlShown(false);
        this.invalidate();
      },
      onRestored: () => {
        this.requestTextures();
        this.invalidate();
      },
    });
    if (!renderer) {
      // No context: stay on the photograph for good.
      this.glFailed = true;
      releaseContext(this.holder);
      return;
    }
    this.renderer = renderer;
    this.canvas = canvas;
    this.abort = new AbortController();
    this.elements.canvasHost.appendChild(canvas);
    if (this.width > 0 && this.height > 0) {
      const size = this.canvasSize();
      renderer.resize(size.width, size.height);
    }
    this.lastSignature.fill(Number.NaN);
    this.requestTextures();
    this.invalidate();
  }

  private releaseRenderer(): void {
    this.abort?.abort();
    this.abort = null;
    this.setGlShown(false);
    this.renderer?.dispose();
    this.renderer = null;
    this.canvas?.remove();
    this.canvas = null;
    this.forgetTextures();
    releaseContext(this.holder);
  }

  private forgetTextures(): void {
    this.loading.clear();
    this.textureIndex = -1;
    for (const entry of this.textures) {
      entry.color = null;
      entry.depth = null;
      entry.wantColor = null;
      entry.wantDepth = null;
    }
  }

  /** Chooses and loads textures for the photographs on screen now and next. */
  private requestTextures(): void {
    const { renderer } = this;
    if (!renderer || !renderer.alive || this.width === 0) return;
    const { index } = sequenceAt(this.config.stops, this.config.overlap, this.progress);
    this.textureIndex = index;
    const canvasWidth = this.canvasSize().width;
    const maxSize = renderer.maxTextureSize;
    const wanted = new Set<string>();

    for (const offset of [0, 1, -1]) {
      const frameIndex = index + offset;
      const frame = this.config.frames[frameIndex];
      const framing = this.framings[frameIndex];
      const entry = this.textures[frameIndex];
      if (!frame || !framing || !entry) continue;
      // Device pixels the whole photograph would need for the visible part to be drawn 1:1.
      const needed = canvasWidth / framing.window.width;
      entry.wantColor = chooseVariant(
        frame.item.webp,
        needed,
        Math.min(this.limits.maxTextureWidth, maxSize),
      ).src;
      // The depth map is drawn small and softened before use, so the smallest file that is at
      // least that wide is enough.
      entry.wantDepth = chooseVariant(frame.item.depth, this.limits.depthWidth).src;
      this.load(entry.wantColor, 'color');
      this.load(entry.wantDepth, 'depth');
      for (const key of [entry.color, entry.depth, entry.wantColor, entry.wantDepth]) {
        if (key) wanted.add(key);
      }
    }

    this.textures.forEach((entry, frameIndex) => {
      if (Math.abs(frameIndex - index) <= 1) return;
      entry.color = null;
      entry.depth = null;
    });
    renderer.retain(wanted);
    this.adoptTextures();
  }

  private load(url: string, kind: 'color' | 'depth'): void {
    const { renderer, abort } = this;
    if (!renderer || !abort || renderer.has(url) || this.loading.has(url)) return;
    this.loading.set(url, 'loading');
    loadDecodedImage(url, abort.signal)
      .then((image) => {
        if (this.renderer !== renderer || abort.signal.aborted) {
          releaseDecodedImage(image);
          return;
        }
        const uploaded = this.upload(renderer, url, image, kind);
        releaseDecodedImage(image);
        if (uploaded) this.loading.delete(url);
        else this.loading.set(url, 'failed');
        this.adoptTextures();
        this.invalidate();
      })
      .catch((error: unknown) => {
        if (isAbortError(error) || this.renderer !== renderer) return;
        // The still photograph stays in place of a texture that cannot be loaded.
        this.loading.set(url, 'failed');
      });
  }

  private upload(
    renderer: DepthRenderer,
    url: string,
    image: DecodedImage,
    kind: 'color' | 'depth',
  ): boolean {
    if (kind === 'color') return renderer.upload(url, image, 'color');
    const { depthWidth, depthDilate, depthBlur } = this.limits;
    const pixels = readDepthPixels(image, depthWidth);
    if (!pixels) return renderer.upload(url, image, 'depth');
    return renderer.uploadDepthPixels(url, softenDepth(pixels, depthDilate, depthBlur));
  }

  private adoptTextures(): void {
    const { renderer } = this;
    if (!renderer) return;
    for (const entry of this.textures) {
      const { color, depth } = entry;
      if (entry.wantColor && renderer.has(entry.wantColor)) entry.color = entry.wantColor;
      if (entry.wantDepth && renderer.has(entry.wantDepth)) entry.depth = entry.wantDepth;
      if (entry.color && !renderer.has(entry.color)) entry.color = null;
      if (entry.depth && !renderer.has(entry.depth)) entry.depth = null;
      if (entry.color !== color || entry.depth !== depth) this.textureEpoch += 1;
    }
  }

  private setGlShown(shown: boolean): void {
    if (shown === this.glShown) return;
    this.glShown = shown;
    if (shown) this.elements.root.dataset.gl = 'on';
    else delete this.elements.root.dataset.gl;
  }

  // -------------------------------------------------------------------------------------------
  // Frames.

  private invalidate(): void {
    if (this.stopFrame || !this.visible || this.destroyed) return;
    this.stopFrame = frameLoop().subscribe(this.tick, 'render');
  }

  private readonly tick = (time: number): void => {
    const animating = this.render(time);
    if (!animating) {
      this.stopFrame?.();
      this.stopFrame = null;
    }
  };

  private layerDraw(
    frameIndex: number,
    pose: CameraPose,
    lookX: number,
    lookY: number,
  ): { layer: LayerDraw | null; window: UvWindow | null } {
    const frame = this.config.frames[frameIndex];
    const framing = this.framings[frameIndex];
    const entry = this.textures[frameIndex];
    if (!frame || !framing) return { layer: null, window: null };
    const { strength, focalDepth } = this.config;
    const aspect = frame.item.aspectRatio;
    const anchor = frame.anchor ?? frame.item.focus;
    const margin = stageMargin(aspect, strength, focalDepth);
    const window = cameraWindow(
      framing.window,
      pose.zoom,
      { x: pose.panX, y: pose.panY },
      anchor,
      margin,
    );
    if (!entry?.color || !entry.depth) return { layer: null, window };
    // The limit is a share of the stage width; in uv that is a share of the visible window.
    const reach = this.limits.shift * clamp01(strength) * window.width;
    return {
      window,
      layer: {
        color: entry.color,
        depth: entry.depth,
        window,
        // The camera moves with the pointer, so near things slide the other way.
        shiftX: -clamp(lookX + pose.lookX, -1, 1) * reach,
        shiftY: -clamp(lookY + pose.lookY, -1, 1) * reach * aspect,
        push: clamp01(pose.push) * this.limits.push,
        focal: focalDepth,
        pivotX: clamp(anchor.x, window.u, window.u + window.width),
        pivotY: clamp(anchor.y, window.v, window.v + window.height),
      },
    };
  }

  /**
   * Keeps the hotspot layer on the picture: it takes the same zoom and pan as the photograph, and
   * each hotspot shifts with the parallax according to its own depth (`--look-x` and `--look-y`
   * are the shift in the layer's pixels per unit of depth; see `.hotspot` in cinema.module.css).
   */
  private placeOverlay(
    frameIndex: number,
    part: { layer: LayerDraw | null; window: UvWindow | null },
  ): void {
    const { overlay } = this.elements;
    const framing = this.framings[frameIndex];
    if (!overlay || !framing || !part.window) return;
    const transform = windowTransform(framing, part.window);
    overlay.style.transform = percentTransformCss(transform);
    // uv of the photograph to pixels of the (scaled) layer, on each axis.
    const perU = this.width / part.window.width / transform.scale;
    const perV = this.height / part.window.height / transform.scale;
    overlay.style.setProperty('--look-x', `${((part.layer?.shiftX ?? 0) * perU).toFixed(2)}px`);
    overlay.style.setProperty('--look-y', `${((part.layer?.shiftY ?? 0) * perV).toFixed(2)}px`);
  }

  /** Works out the current frame and shows it. Returns true while something is still moving. */
  private render(time: number): boolean {
    if (this.destroyed || this.framings.length === 0) return false;
    const { config } = this;

    let drift = 0;
    let drifting = false;
    if (config.drift && !this.driftDone) {
      this.driftStart ??= time;
      const linear = clamp01((time - this.driftStart) / Math.max(1, config.drift.durationMs));
      drift = easeInOutSine(linear);
      drifting = linear < 1;
      this.driftDone = !drifting;
    } else if (config.drift) {
      drift = 1;
    }

    const follows = config.parallax && (config.tier === 'full' || getTiltStatus() === 'granted');
    const look = currentLook();
    const lookX = follows ? look.x : 0;
    const lookY = follows ? look.y : 0;

    const moment = sequenceAt(config.stops, config.overlap, this.progress);
    const poseOf = (frameIndex: number, out: CameraPose): CameraPose => {
      const local = frameProgress(config.stops, config.overlap, frameIndex, this.progress);
      sampleCamera(config.frames[frameIndex]?.camera, local, REST_POSE, out);
      if (config.drift) {
        out.zoom *= lerp(1, config.drift.zoom, drift);
        out.push += config.drift.push * drift;
      }
      return out;
    };

    const poseA = poseOf(moment.index, this.poseA);
    const first = this.layerDraw(moment.index, poseA, lookX, lookY);
    const mixing = moment.mix > 0 && moment.index + 1 < config.frames.length;
    const poseB = mixing ? poseOf(moment.index + 1, this.poseB) : null;
    const second = poseB ? this.layerDraw(moment.index + 1, poseB, lookX, lookY) : null;
    const blend = mixing ? moment.mix : 0;

    const exposure =
      config.exposure + lerp(poseA.exposure, poseB?.exposure ?? poseA.exposure, blend);
    const vignette =
      config.vignette + lerp(poseA.vignette, poseB?.vignette ?? poseA.vignette, blend);
    const grain = config.grain + lerp(poseA.grain, poseB?.grain ?? poseA.grain, blend);

    const glReady =
      this.renderer !== null &&
      this.renderer.usable &&
      first.layer !== null &&
      (!mixing || (second?.layer ?? null) !== null);

    // Skip everything when this frame is the one already on screen.
    const signature = this.signature;
    signature.fill(0);
    let slot = 0;
    const put = (value: number) => {
      signature[slot] = value;
      slot += 1;
    };
    put(moment.index);
    put(blend);
    put(glReady ? 1 : 0);
    put(exposure);
    put(vignette);
    put(grain);
    put(this.canvas?.width ?? 0);
    put(this.canvas?.height ?? 0);
    put(this.textureEpoch);
    for (const part of [first, second]) {
      put(part?.window?.u ?? 0);
      put(part?.window?.v ?? 0);
      put(part?.window?.width ?? 0);
      put(part?.window?.height ?? 0);
      put(part?.layer?.shiftX ?? 0);
      put(part?.layer?.shiftY ?? 0);
      put(part?.layer?.push ?? 0);
    }
    let changed = false;
    for (let index = 0; index < SIGNATURE_LENGTH; index += 1) {
      if (signature[index] !== this.lastSignature[index]) {
        changed = true;
        break;
      }
    }
    if (!changed) return drifting;
    this.lastSignature.set(signature);

    this.placeOverlay(moment.index, first);

    if (glReady && this.renderer && first.layer) {
      this.grainSeed = (this.grainSeed + 17.13) % 1000;
      const frame: FrameDraw = {
        a: first.layer,
        b: second?.layer ?? null,
        mix: blend,
        depthBias: config.depthBias,
        // A gain in linear light is a power of it on gamma-encoded pixels.
        gain: 2 ** (exposure / 2.2),
        vignette: clamp01(vignette),
        grain: clamp01(grain),
        grainSeed: grain > 0 ? this.grainSeed : 0,
      };
      if (this.renderer.draw(frame)) {
        touchContext(this.holder);
        this.setGlShown(true);
        return drifting;
      }
    }

    // No WebGL (or not yet): move the still photographs instead.
    this.setGlShown(false);
    this.elements.layers.forEach((layer, frameIndex) => {
      const isFirst = frameIndex === moment.index;
      const isSecond = mixing && frameIndex === moment.index + 1;
      if (this.elements.layers.length > 1) {
        layer.style.opacity = isFirst ? '1' : isSecond ? blend.toFixed(3) : '0';
      }
      const part = isFirst ? first : isSecond ? second : null;
      const framing = this.framings[frameIndex];
      if (!part?.window || !framing) return;
      layer.style.transform = percentTransformCss(windowTransform(framing, part.window));
    });
    return drifting;
  }
}
