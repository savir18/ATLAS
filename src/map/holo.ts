/**
 * The hologram: the world as light above a projector, with real relief from the climate file's heights.
 * Loaded only when its screen opens. Everything it shows comes from bundled files.
 */
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon, Position } from 'geojson';
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, ClampToEdgeWrapping, CylinderGeometry, DataTexture, DataUtils, DoubleSide, Group,
  HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, Mesh, NoToneMapping, PerspectiveCamera,
  PlaneGeometry, Points, RedFormat, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, Texture, UnsignedByteType, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { ClimateGrid } from '../core/climate';
import { greatCirclePoints, type LonLat } from '../core/geo/arc';
import { bleed, cellAt, heightGrid, rasterize, softMask, toLatLon, toVec, weatherPixels, type Vec3, type WeatherLayer } from '../core/holo';
import * as G from './holoShaders';

type Areas = FeatureCollection<Polygon | MultiPolygon>;
export interface Beam { id: string; lat: number; lon: number; height: number; colour: Vec3 }
export interface Label { iso2: string; name: string; rank: number; lat: number; lon: number }
export interface HoloOptions {
  canvas: HTMLCanvasElement;
  labels: HTMLElement;
  climate: ClimateGrid;
  countries: Areas;
  names: FeatureCollection<Point>;
  /** Longitude, latitude and people of the larger cities, for the lights at night. */
  cities: { lat: number; lon: number; population: number }[];
  still: boolean;
  start: { lat: number; lon: number };
  onHover: (iso2: string | null, x: number, y: number) => void;
  onPick: (p: { iso2: string | null; beam: string | null; lat: number; lon: number } | null) => void;
  onLost: () => void;
}

const BASE = new Vector3(0.1, 0.66, 1.0);
/** Heights are drawn far taller than life: true to scale, Everest would be thinner than a hair. */
const RELIEF = 0.0155;
const FOV = 30;
const NEAR = 1.42;
const FAR = 7.5;
const MONTH_FADE = 0.7;

export class Hologram {
  private gl: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.02, 40);
  private earth = new Group();
  private stage = new Group();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finish: ShaderPass;
  private shared: Record<string, { value: unknown }>;
  private globe: Mesh<BufferGeometry, ShaderMaterial>;
  private dots: Points<BufferGeometry, ShaderMaterial>;
  private lights: Points<BufferGeometry, ShaderMaterial>;
  private beams: Mesh<InstancedBufferGeometry, ShaderMaterial> | null = null;
  private arcs: Mesh<BufferGeometry, ShaderMaterial> | null = null;
  private stageMaterials: ShaderMaterial[] = [];
  private grid: ReturnType<typeof heightGrid>;
  private ids: Uint16Array;
  private isoOf: string[] = [''];
  private names: (Label & { el: HTMLSpanElement; w: number })[] = [];
  private beamList: Beam[] = [];
  private lat: number;
  private lon: number;
  private dist = 4.4;
  private want: { lat: number; lon: number; dist: number } | null = null;
  private spinV = { lat: 0, lon: 0 };
  private fingers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private lastTouch = 0;
  private frame = 0;
  private rest = 1;
  private stuck = 0;
  private beat = 0;
  private marked: { lat: number; lon: number; name: string; el: HTMLSpanElement } | null = null;
  private last = 0;
  private clock = 0;
  private slow = 0;
  private quick = 0;
  private scale = 1;
  private fine = false;
  private glitch = 0;
  private rise = { now: 0, to: 0 };
  private chosen: string | null = null;
  private travels: Texture | null = null;
  private empty: DataTexture;
  private size = { w: 2, h: 2 };
  private inset = { left: 0, right: 0, bottom: 0 };
  private off: AbortController = new AbortController();
  /** Set to draw four views for a clear pyramid laid on the screen. */
  private pyramid: CanvasRenderingContext2D | null = null;
  spinning = true;
  private dead = false;

  constructor(private o: HoloOptions) {
    this.lat = o.start.lat;
    this.lon = o.start.lon;
    this.gl = new WebGLRenderer({ canvas: o.canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = LinearSRGBColorSpace; // the shaders already give screen colours
    this.gl.toneMapping = NoToneMapping;
    this.gl.setClearColor(0x000000, 1);
    this.gl.autoClear = false;

    this.grid = heightGrid(o.climate);
    const { cols, rows, km } = this.grid;
    const half = new Uint16Array(km.length);
    for (let i = 0; i < km.length; i++) half[i] = DataUtils.toHalfFloat(km[i]);
    const height = this.data(half, cols, rows, RedFormat, HalfFloatType);
    const iso = new Map<string, number>();
    const idOf = (f: Feature) => {
      const c = String(f.properties?.iso2 ?? '');
      if (!c) return 0;
      if (!iso.has(c)) iso.set(c, this.isoOf.push(c) - 1);
      return iso.get(c)!;
    };
    this.ids = rasterize(o.countries.features, idOf, cols, rows);
    this.empty = this.data(new Uint8Array(4), 1, 1, RGBAFormat, UnsignedByteType);

    this.shared = {
      uHeight: { value: height }, uLift: { value: this.data(new Uint8Array(1), 1, 1, RedFormat, UnsignedByteType) }, uRelief: { value: RELIEF }, uRise: { value: 0 },
      uCam: { value: new Vector3(0, 0, 4) }, uTime: { value: 0 }, uTintA: { value: this.empty }, uTintB: { value: this.empty }, uMix: { value: 0 }, uBase: { value: BASE },
      uSun: { value: new Vector3(0, 0, 1) }, uDay: { value: 0 }, uFade: { value: 1 }, uNear: { value: 0 }, uMap: { value: this.empty },
    };
    this.globe = new Mesh(sphereGrid(720, 360), this.light(G.GLOBE_VERT, G.GLOBE_FRAG, {
      uFill: { value: 0.5 }, uSweep: { value: -2 }, uLines: { value: 1 }, uGrid: { value: new Vector2(1 / cols, 1 / rows) },
    }));
    this.dots = new Points(this.grains(), this.light(G.DOT_VERT, G.DOT_FRAG, { uSize: { value: 10 } }));
    this.lights = new Points(points(o.cities.map((c) => [(c.lon + 180) / 360, (c.lat + 90) / 180, Math.min(1, Math.max(0, Math.log10(Math.max(1, c.population)) - 4.6) / 2.6)])), this.light(G.CITY_VERT, G.DOT_FRAG, { uSize: { value: 10 } }));
    this.lights.visible = false;
    this.earth.add(this.globe, this.dots, this.lights);
    this.earth.traverse((x) => (x.frustumCulled = false));
    this.build();
    this.scene.add(this.earth, this.stage);

    const target = new WebGLRenderTarget(2, 2, { type: HalfFloatType });
    this.composer = new EffectComposer(this.gl, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new Vector2(2, 2), 0.42, 0.65, 0.32);
    this.composer.addPass(this.bloom);
    this.finish = new ShaderPass(G.FINISH);
    this.composer.addPass(this.finish);

    this.label(o.names);
    this.listen();
    this.setMap(this.paintMap(null));
    this.pulse();
    this.frame = requestAnimationFrame(this.tick);
  }

  // ---------- building ----------
  private light(vertexShader: string, fragmentShader: string, own: Record<string, { value: unknown }> = {}): ShaderMaterial {
    return new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...this.shared, ...own }, blending: AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, side: DoubleSide });
  }
  private data(px: Uint8Array | Uint16Array, w: number, h: number, format: typeof RedFormat | typeof RGBAFormat, type: typeof UnsignedByteType | typeof HalfFloatType): DataTexture {
    const t = new DataTexture(px as Uint8Array<ArrayBuffer>, w, h, format, type);
    t.minFilter = t.magFilter = LinearFilter;
    t.wrapS = RepeatWrapping;
    t.wrapT = ClampToEdgeWrapping;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  }
  /** One grain per land cell, thinned towards the poles; coarse ones first so that fewer can be drawn. */
  private grains(): BufferGeometry {
    const { cols, rows, cell } = this.grid;
    const levels: [number, number, number][][] = [[], [], []];
    for (let r = 0; r < rows; r++) {
      const thin = Math.max(1, Math.round(1 / Math.max(0.05, Math.cos((((r + 0.5) / rows) * 180 - 90) * (Math.PI / 180)))));
      for (let c = 0; c < cols; c += thin) {
        if (cell[r * cols + c] < 0) continue;
        const k = c / thin;
        levels[r % 4 === 0 && k % 4 === 0 ? 0 : r % 2 === 0 && k % 2 === 0 ? 1 : 2].push([(c + 0.5) / cols, (r + 0.5) / rows, ((r * 7919 + c * 104729) % 1000) / 1000]);
      }
    }
    const g = points(levels.flat());
    g.userData.levels = [levels[0].length, levels[0].length + levels[1].length, levels.flat().length];
    return g;
  }
  private build(): void {
    const own = (v: string, f: string) => {
      const m = this.light(v, f, { uSize: { value: 8 } });
      this.stageMaterials.push(m);
      return m;
    };
    const plate = new Mesh(new PlaneGeometry(3.6, 3.6), own(G.PLATE_VERT, G.PLATE_FRAG));
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = -1.5;
    const cone = new Mesh(new CylinderGeometry(1.32, 0.6, 1.9, 128, 1, true), own(G.PLATE_VERT, G.CONE_FRAG));
    cone.position.y = -0.55;
    const n = 700;
    const dust = new BufferGeometry();
    const rnd = (i: number) => (Math.sin(i * 127.1) * 43758.5453) % 1;
    dust.setAttribute('position', new BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? Math.abs(rnd(i)) * 3 : rnd(i) * 1.9)), 3));
    dust.setAttribute('aSeed', new BufferAttribute(Float32Array.from({ length: n }, (_, i) => Math.abs(rnd(i + 0.5))), 1));
    this.stage.add(plate, cone, new Points(dust, own(G.DUST_VERT, G.DUST_FRAG)));
    this.stage.traverse((x) => (x.frustumCulled = false));
  }

  /** Red: land. Green: coasts and borders. Blue: state borders. */
  private paintMap(states: Areas | null): HTMLCanvasElement {
    const W = Math.min(this.gl.capabilities.maxTextureSize, innerWidth < 700 ? 4096 : 8192);
    const { ctx, trace } = plane(W);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, W / 2);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const f of this.o.countries.features) trace(f.geometry);
    ctx.fillStyle = '#f00';
    ctx.fill('evenodd');
    ctx.strokeStyle = '#0f0';
    ctx.lineWidth = W / 3400;
    ctx.stroke();
    if (states) {
      ctx.beginPath();
      for (const f of states.features) trace(f.geometry);
      ctx.strokeStyle = '#00f';
      ctx.lineWidth = W / 5200;
      ctx.stroke();
    }
    return ctx.canvas;
  }
  private picture(c: HTMLCanvasElement): CanvasTexture {
    const t = new CanvasTexture(c);
    t.wrapS = RepeatWrapping;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    return t;
  }
  private setMap(c: HTMLCanvasElement): void {
    const u = this.shared.uMap;
    if (u.value !== this.empty) (u.value as Texture).dispose();
    u.value = this.picture(c);
  }

  // ---------- what is shown ----------
  /** State borders come after the first picture, because the file is large. */
  addStates(states: Areas): void {
    this.setMap(this.paintMap(states));
  }
  /** Colours areas by travel status. */
  setTravels(areas: { features: Feature<Polygon | MultiPolygon>[]; colour: string }[]): void {
    const { ctx, trace } = plane(innerWidth < 700 ? 2048 : 4096);
    for (const a of areas) {
      if (!a.features.length) continue;
      ctx.beginPath();
      for (const f of a.features) trace(f.geometry);
      ctx.fillStyle = a.colour;
      ctx.fill('evenodd');
    }
    const was = this.travels;
    this.travels = this.picture(ctx.canvas);
    this.travels.premultiplyAlpha = false;
    if (this.shared.uTintB.value === (was ?? (this.onTravels ? this.empty : null))) this.shared.uTintB.value = this.travels;
    if (this.shared.uTintA.value === was) this.shared.uTintA.value = this.travels;
    was?.dispose();
  }
  /** Blends to another colouring of the land. */
  show(layer: WeatherLayer | 'travels' | 'day', month: number): void {
    this.onTravels = layer === 'travels';
    const next = layer === 'travels' ? (this.travels ?? this.empty) : layer === 'day' ? this.empty : this.data(bleed(weatherPixels(this.o.climate, this.grid.cell, layer, month), this.grid.cols, this.grid.rows), this.grid.cols, this.grid.rows, RGBAFormat, UnsignedByteType);
    const u = this.shared;
    // A quick second change starts from what was coming, not from the start.
    this.drop(u.uTintA.value as Texture, u.uTintB.value as Texture, next);
    u.uTintA.value = u.uTintB.value;
    u.uTintB.value = next;
    u.uMix.value = this.o.still ? 1 : 0;
    this.globe.material.uniforms.uFill.value = layer === 'travels' ? 0.62 : layer === 'good' ? 0.34 : 0.42;
    this.globe.material.uniforms.uLines.value = layer === 'travels' || layer === 'day' ? 1 : 0.7;
    this.lights.visible = layer === 'day';
    this.dayTo = layer === 'day' ? 1 : 0;
    if (this.o.still) u.uDay.value = this.dayTo;
  }
  private dayTo = 0;
  private onTravels = false;
  private drop(t: Texture, ...keep: Texture[]): void {
    if (t !== this.empty && t !== this.travels && !keep.includes(t)) t.dispose();
  }
  setSun(at: { lat: number; lon: number }): void {
    (this.shared.uSun.value as Vector3).set(...toVec(at.lat, at.lon));
  }
  setBeams(list: Beam[]): void {
    if (this.beams) {
      this.earth.remove(this.beams);
      this.beams.geometry.dispose();
      this.beams.material.dispose();
      this.beams = null;
    }
    this.beamList = list;
    if (!list.length) return;
    const g = new InstancedBufferGeometry();
    const quad = (z: number) => [-1, 0, z, 1, 0, z, 1, 1, z, -1, 0, z, 1, 1, z, -1, 1, z];
    g.setAttribute('position', new BufferAttribute(new Float32Array([...quad(0), ...quad(1)]), 3));
    g.setAttribute('aSpot', new InstancedBufferAttribute(Float32Array.from(list.flatMap((b, i) => [(b.lon + 180) / 360, (b.lat + 90) / 180, b.height, (i * 0.37) % 1])), 4));
    g.setAttribute('aTone', new InstancedBufferAttribute(Float32Array.from(list.flatMap((b) => b.colour)), 3));
    this.beams = new Mesh(g, this.light(G.BEAM_VERT, G.BEAM_FRAG));
    this.beams.frustumCulled = false;
    this.earth.add(this.beams);
  }
  setArcs(legs: [LonLat, LonLat][]): void {
    if (this.arcs) {
      this.earth.remove(this.arcs);
      this.arcs.geometry.dispose();
      this.arcs.material.dispose();
      this.arcs = null;
    }
    if (!legs.length) return;
    this.arcs = new Mesh(tubes(legs), this.light(G.ARC_VERT, G.ARC_FRAG));
    this.arcs.frustumCulled = false;
    this.earth.add(this.arcs);
  }
  /** Raises a country out of the globe. */
  choose(iso2: string | null): void {
    if (iso2 === this.chosen) return;
    this.chosen = iso2;
    const id = iso2 ? this.isoOf.indexOf(iso2) : -1;
    if (id > 0) {
      (this.shared.uLift.value as Texture).dispose();
      this.shared.uLift.value = this.data(softMask(this.ids, id, this.grid.cols, this.grid.rows), this.grid.cols, this.grid.rows, RedFormat, UnsignedByteType);
      this.rise.now = 0;
    }
    this.rise.to = id > 0 ? 0.042 : 0;
    this.pulse();
  }
  flyTo(lat: number, lon: number, dist = Math.min(this.dist, 2.9)): void {
    this.lastTouch = performance.now();
    this.spinV = { lat: 0, lon: 0 };
    this.want = { lat, lon: this.lon + ((((lon - this.lon + 180) % 360) + 360) % 360) - 180, dist };
    if (this.o.still) {
      Object.assign(this, this.want);
      this.want = null;
    }
  }
  zoom(by: number): void {
    this.lastTouch = performance.now();
    const base = this.want ?? { lat: this.lat, lon: this.lon, dist: this.dist };
    this.want = { ...base, dist: clamp(1 + (base.dist - 1) * by, NEAR, FAR) };
  }
  turn(dLat: number, dLon: number): void {
    const base = this.want ?? { lat: this.lat, lon: this.lon, dist: this.dist };
    this.lastTouch = performance.now();
    this.want = { ...base, lat: clamp(base.lat + dLat, -88, 88), lon: base.lon + dLon };
  }
  /** The short flicker when the picture changes. */
  pulse(): void {
    if (!this.o.still) this.glitch = 1;
  }

  // ---------- size and quality ----------
  resize(w: number, h: number, inset = this.inset): void {
    if (w < 2 || h < 2) return;
    this.size = { w, h };
    this.inset = inset;
    if (this.pyramid) return;
    // Never more pixels than a 4K screen has.
    const full = Math.min(devicePixelRatio, Math.sqrt((3840 * 2160) / (w * h)));
    this.buffer(w, h, full * this.scale);
    this.shift();
  }
  private buffer(w: number, h: number, ratio: number): void {
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const px = h * ratio;
    this.dots.material.uniforms.uSize.value = px * 0.0062;
    this.lights.material.uniforms.uSize.value = px * 0.0085;
    for (const m of this.stageMaterials) m.uniforms.uSize.value = px * 0.008;
    // From afar the finest grains would merge into a flat fill.
    const lv = this.dots.geometry.userData.levels as number[];
    this.dots.geometry.setDrawRange(0, px > 1500 ? lv[2] : px > 650 ? lv[1] : lv[0]);
  }
  /** Keeps the globe centred in the part of the screen that no panel covers. */
  private shift(): void {
    const { w, h } = this.size;
    const { left, right, bottom } = this.inset;
    this.camera.setViewOffset(w, h, (right - left) / 2, bottom / 2, w, h);
  }
  /** The distance at which the whole globe fits into the free part. */
  fitDistance(): number {
    const { w, h } = this.size;
    const free = Math.min(w - this.inset.left - this.inset.right, (h - this.inset.bottom) * 0.92);
    const half = Math.tan((FOV / 2) * (Math.PI / 180)) * (free / h);
    return clamp(1.24 / Math.sin(Math.atan(half)), 2, FAR);
  }
  reset(): void {
    this.want = { lat: 18, lon: this.lon, dist: this.fitDistance() };
    this.choose(null);
  }
  fitNow(): void {
    this.dist = this.fitDistance();
  }
  private adapt(ms: number): void {
    if (ms > 250) {
      // Once: the tab was asleep. Again and again: no real graphics chip, so straight to the lightest picture.
      if (++this.stuck < 4) return;
      this.stuck = 0;
      if (this.bloom.enabled) {
        this.scale = 0.5;
        this.bloom.enabled = false;
        this.resize(this.size.w, this.size.h);
      } else this.rest = Math.min(8, this.rest * 2);
      return;
    }
    this.stuck = 0;
    this.slow = ms > 42 ? this.slow + 1 : Math.max(0, this.slow - 1);
    this.quick = ms < 14 ? this.quick + 1 : 0;
    if (this.slow > 14) {
      this.slow = 0;
      if (this.scale > 0.5) this.scale = Math.max(0.5, this.scale * 0.75);
      else if (this.bloom.enabled) this.bloom.enabled = false;
      else {
        // As light as it gets and still slow (no real graphics chip): draw less often, so that buttons still answer at once.
        this.rest = Math.min(6, this.rest + 1);
        return;
      }
      this.resize(this.size.w, this.size.h);
    } else if (this.quick > 120 && !this.fine) {
      // Room to spare: a vertex for every height in the file.
      this.fine = true;
      this.globe.geometry.dispose();
      this.globe.geometry = sphereGrid(1440, 720);
    }
  }

  // ---------- drawing ----------
  private tick = (now: number): void => {
    if (this.dead) return;
    this.frame = requestAnimationFrame(this.tick);
    if (document.hidden) {
      this.last = 0;
      return;
    }
    if (this.rest > 1 && ++this.beat % this.rest) return;
    const ms = this.last ? now - this.last : 16;
    this.last = now;
    this.adapt(ms / this.rest);
    const dt = Math.min(0.1, ms / 1000);
    this.step(now, dt);
    if (this.pyramid) this.drawPyramid();
    else {
      this.pose(this.lat, this.lon, this.dist);
      this.composer.render(dt);
      this.placeLabels();
    }
  };
  private step(now: number, dt: number): void {
    const u = this.shared;
    const still = this.o.still;
    if (!still) this.clock += dt;
    u.uTime.value = this.clock;
    this.finish.uniforms.uTime.value = this.clock;
    this.glitch = Math.max(0, this.glitch - dt * 2.6);
    this.finish.uniforms.uGlitch.value = this.glitch * this.glitch;
    u.uMix.value = Math.min(1, (u.uMix.value as number) + dt / MONTH_FADE);
    u.uDay.value = towards(u.uDay.value as number, this.dayTo, dt * 2);
    this.rise.now = still ? this.rise.to : this.rise.now + (this.rise.to - this.rise.now) * (1 - Math.exp(-dt * 6));
    u.uRise.value = this.rise.now < 0.0005 ? 0 : this.rise.now;
    this.globe.material.uniforms.uSweep.value = still ? -3 : ((this.clock * 0.28) % 3.4) - 1.7;
    if (this.want) {
      const k = 1 - Math.exp(-dt * 4.2);
      this.lat += (this.want.lat - this.lat) * k;
      this.lon += (this.want.lon - this.lon) * k;
      this.dist += (this.want.dist - this.dist) * k;
      if (Math.abs(this.want.lat - this.lat) + Math.abs(this.want.lon - this.lon) + Math.abs(this.want.dist - this.dist) * 10 < 0.02) this.want = null;
    } else if (!this.fingers.size) {
      this.lon += this.spinV.lon * dt;
      this.lat = clamp(this.lat + this.spinV.lat * dt, -88, 88);
      const slow = Math.exp(-dt * 2.4);
      this.spinV.lon *= slow;
      this.spinV.lat *= slow;
      if (this.spinning && !still && now - this.lastTouch > 3500) this.lon += dt * 3.2;
    }
  }
  /** Turns the globe so that a point faces us; the plate stays where it is. */
  private pose(lat: number, lon: number, dist: number): void {
    const far = clamp((dist - 1.9) / 1.8, 0, 1);
    const up = 0.2 * far;
    // Close up the view leans back, so mountains and beams stand up from the ground.
    const lean = clamp((2.9 - dist) / 1.5, 0, 1);
    const tip = 0.95 * lean;
    const gap = dist - 1;
    this.camera.position.set(0, Math.sin(up) * dist - Math.sin(tip) * gap, lean ? 1 + Math.cos(tip) * gap : Math.cos(up) * dist);
    this.camera.lookAt(0, -0.14 * far, lean ? 1 : 0);
    this.earth.rotation.set((lat * Math.PI) / 180 - up, (-lon * Math.PI) / 180, 0, 'XYZ');
    this.earth.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);
    this.earth.worldToLocal((this.shared.uCam.value as Vector3).copy(this.camera.position));
    this.shared.uFade.value = far;
    this.shared.uNear.value = 1 - clamp((dist - 2.5) / 1.5, 0, 1);
    this.bloom.strength = 0.2 + 0.22 * clamp((dist - 1.8) / 2.4, 0, 1);
    this.stage.visible = far > 0.02 && !this.pyramid;
  }

  /** Four views on black. A clear pyramid standing on its tip in the middle folds them into one floating globe. */
  setPyramid(ctx: CanvasRenderingContext2D | null): void {
    this.pyramid = ctx;
    this.finish.uniforms.uFringe.value = ctx ? 0 : 1; // the room must be truly black, up to the edges of each view
    for (const n of this.names) n.el.hidden = true;
    if (this.marked) this.marked.el.hidden = true;
    if (!ctx) this.resize(this.size.w, this.size.h);
  }
  private drawPyramid(): void {
    const ctx = this.pyramid!;
    const c = ctx.canvas;
    const side = Math.floor(Math.min(c.width, c.height) * 0.36);
    if (this.gl.domElement.width !== side) {
      this.camera.clearViewOffset();
      this.buffer(side, side, 1);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let k = 0; k < 4; k++) {
      // Someone at the next edge sees the globe from a quarter turn further round.
      this.pose(12, this.lon + k * 90, 4.5);
      this.composer.render(0);
      ctx.setTransform(1, 0, 0, 1, c.width / 2, c.height / 2);
      ctx.rotate((-k * Math.PI) / 2);
      ctx.scale(1, -1); // the plastic mirrors the picture; this undoes it
      ctx.drawImage(this.gl.domElement, -side / 2, -side * 1.36);
    }
  }

  /** The view without panels as a 3840 x 2160 picture. */
  async snapshot(): Promise<Blob | null> {
    const was = { ...this.size };
    this.camera.clearViewOffset();
    this.buffer(1920, 1080, 2);
    this.pose(this.lat, this.lon, this.dist);
    this.finish.uniforms.uGlitch.value = 0;
    this.composer.render(0);
    const made = new Promise<Blob | null>((done) => this.gl.domElement.toBlob(done, 'image/png'));
    const blob = await made;
    this.resize(was.w, was.h);
    return blob;
  }

  // ---------- names ----------
  private label(names: FeatureCollection<Point>): void {
    for (const f of names.features) {
      const el = document.createElement('span');
      el.textContent = String(f.properties?.name ?? '');
      el.hidden = true;
      this.o.labels.append(el);
      this.names.push({ iso2: String(f.properties?.iso2), name: el.textContent, rank: Number(f.properties?.rank ?? 9), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], el, w: 0 });
    }
    this.names.sort((a, b) => a.rank - b.rank);
  }
  private project(lat: number, lon: number, above = 0.012): { x: number; y: number; front: number } {
    const at = cellAt(this.grid.cols, this.grid.rows, lat, lon);
    const r = 1 + this.grid.km[at] * RELIEF + above;
    const p = new Vector3(...toVec(lat, lon, r));
    const cam = this.shared.uCam.value as Vector3;
    const front = p.clone().normalize().dot(cam.clone().sub(p).normalize());
    p.applyMatrix4(this.earth.matrixWorld).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.size.w, y: ((1 - p.y) / 2) * this.size.h, front };
  }
  /** Points at one place by name. */
  mark(at: { lat: number; lon: number; name: string } | null): void {
    this.marked?.el.remove();
    this.marked = null;
    if (!at) return;
    const el = document.createElement('span');
    el.className = 'mark';
    el.textContent = at.name;
    this.o.labels.append(el);
    this.marked = { ...at, el };
  }
  private placeLabels(): void {
    if (this.marked) {
      const m = this.marked;
      const p = this.project(m.lat, m.lon, this.rise.now + 0.004);
      m.el.hidden = p.front < 0.05 || p.x < this.inset.left || p.y > this.size.h - this.inset.bottom;
      m.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
    const boxes: [number, number, number, number][] = [];
    const deepest = this.dist > 4 ? 2 : this.dist > 3 ? 3 : this.dist > 2.3 ? 4 : this.dist > 1.8 ? 5 : 9;
    let n = 0;
    const order = this.chosen ? [...this.names.filter((l) => l.iso2 === this.chosen), ...this.names] : this.names;
    const done = new Set<string>();
    for (const l of order) {
      if (done.has(l.iso2)) continue;
      done.add(l.iso2);
      const chosen = l.iso2 === this.chosen;
      const p = chosen || (l.rank <= deepest && n < 70) ? this.project(l.lat, l.lon, chosen ? 0.06 : 0.012) : null;
      let on = !!p && p.front > 0.18 && p.x > this.inset.left && p.x < this.size.w && p.y > 0 && p.y < this.size.h - this.inset.bottom;
      if (on) {
        if (!l.w) {
          l.el.hidden = false;
          l.w = l.el.offsetWidth;
        }
        const b: [number, number, number, number] = [p!.x - l.w / 2 - 5, p!.y - 10, p!.x + l.w / 2 + 5, p!.y + 10];
        on = chosen || !boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
        if (on) {
          boxes.push(b);
          n++;
          l.el.style.transform = `translate(${p!.x.toFixed(1)}px, ${p!.y.toFixed(1)}px) translate(-50%, -50%)`;
          l.el.style.opacity = String(Math.min(1, (p!.front - 0.18) * 4).toFixed(2));
        }
      }
      if (l.el.hidden === on) l.el.hidden = !on;
      l.el.classList.toggle('chosen', chosen);
    }
  }

  // ---------- pointer ----------
  /** The place on the globe under a point of the screen. */
  private hit(x: number, y: number): { lat: number; lon: number; iso2: string | null } | null {
    const cam = this.camera;
    const near = new Vector3((x / this.size.w) * 2 - 1, 1 - (y / this.size.h) * 2, 0.5).unproject(cam);
    this.earth.worldToLocal(near);
    const o = (this.shared.uCam.value as Vector3).clone();
    const d = near.sub(o).normalize();
    const b = o.dot(d);
    const k = b * b - (o.dot(o) - 1);
    if (k < 0) return null;
    const p = o.addScaledVector(d, -b - Math.sqrt(k));
    const { lat, lon } = toLatLon([p.x, p.y, p.z]);
    const id = this.ids[cellAt(this.grid.cols, this.grid.rows, lat, lon)];
    if (id) return { lat, lon, iso2: this.isoOf[id] };
    // Island states are smaller than a cell: take a name that is very near.
    const c = Math.cos((lat * Math.PI) / 180);
    const tiny = this.names.map((l) => ({ l, d: Math.hypot(l.lat - lat, (l.lon - lon) * c) })).filter((q) => q.d < 1.6 && !this.ids[cellAt(this.grid.cols, this.grid.rows, q.l.lat, q.l.lon)]).sort((a, q) => a.d - q.d)[0];
    return { lat, lon, iso2: tiny?.l.iso2 ?? null };
  }
  private beamAt(x: number, y: number): string | null {
    let best: string | null = null;
    let near = 18;
    for (const b of this.beamList) {
      for (const up of [0, b.height * 0.5, b.height]) {
        const p = this.project(b.lat, b.lon, up);
        const d = Math.hypot(p.x - x, p.y - y);
        if (p.front > 0 && d < near) {
          near = d;
          best = b.id;
        }
      }
    }
    return best;
  }
  private listen(): void {
    const c = this.o.canvas;
    const on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, opt: AddEventListenerOptions = {}) => c.addEventListener(k, f, { signal: this.off.signal, ...opt });
    const at = (e: PointerEvent | WheelEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const degrees = () => (Math.max(0.12, this.dist - 1) * FOV * 1.05) / this.size.h;
    on('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      if (!this.fingers.size) this.moved = 0;
      this.fingers.set(e.pointerId, at(e));
      this.want = null;
      this.spinV = { lat: 0, lon: 0 };
      this.lastTouch = performance.now();
    });
    on('pointermove', (e) => {
      const p = at(e);
      const was = this.fingers.get(e.pointerId);
      if (!was) {
        if (e.pointerType === 'mouse') this.o.onHover(this.hit(p.x, p.y)?.iso2 ?? null, p.x, p.y);
        return;
      }
      if (this.fingers.size === 2) {
        const gap = () => {
          const [a, b] = [...this.fingers.values()];
          return Math.hypot(a.x - b.x, a.y - b.y);
        };
        const before = gap();
        this.fingers.set(e.pointerId, p);
        this.dist = clamp(1 + (this.dist - 1) * (before / Math.max(1, gap())), NEAR, FAR);
        this.moved += 10;
        return;
      }
      const dx = p.x - was.x;
      const dy = p.y - was.y;
      this.moved += Math.abs(dx) + Math.abs(dy);
      this.fingers.set(e.pointerId, p);
      const k = degrees();
      const kx = k / Math.max(0.3, Math.cos((this.lat * Math.PI) / 180));
      this.lon -= dx * kx;
      this.lat = clamp(this.lat + dy * k, -88, 88);
      this.spinV = { lon: clamp(-dx * kx * 45, -160, 160), lat: clamp(dy * k * 45, -120, 120) };
      this.lastTouch = performance.now();
      this.o.onHover(null, 0, 0);
    });
    const end = (e: PointerEvent) => {
      const p = this.fingers.get(e.pointerId);
      this.fingers.delete(e.pointerId);
      this.lastTouch = performance.now();
      if (e.type !== 'pointerup' || !p || this.moved > 6 || this.fingers.size) return;
      const beam = this.beamAt(p.x, p.y);
      const h = this.hit(p.x, p.y);
      this.o.onPick(h || beam ? { iso2: h?.iso2 ?? null, beam, lat: h?.lat ?? 0, lon: h?.lon ?? 0 } : null);
    };
    on('pointerup', end);
    on('pointercancel', end);
    on('pointerleave', () => this.o.onHover(null, 0, 0));
    on('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(clamp(e.deltaY, -240, 240) * 0.0022));
    }, { passive: false });
    on('webglcontextlost' as 'pointerup', (e) => {
      (e as Event).preventDefault();
      this.o.onLost();
    });
  }

  /** For the end-to-end tests. */
  state(): { lat: number; lon: number; dist: number; chosen: string | null; beams: number; arcs: boolean; coloured: boolean; scale: number; bloom: boolean; at: (lat: number, lon: number) => { x: number; y: number; front: number } } {
    return { lat: this.lat, lon: this.lon, dist: this.dist, chosen: this.chosen, beams: this.beamList.length, arcs: !!this.arcs, coloured: this.shared.uTintB.value !== this.empty, scale: this.scale, bloom: this.bloom.enabled, at: (a, b) => this.project(a, b) };
  }

  destroy(): void {
    this.dead = true;
    cancelAnimationFrame(this.frame);
    this.off.abort();
    this.scene.traverse((x) => {
      const m = x as Mesh<BufferGeometry, ShaderMaterial>;
      m.geometry?.dispose();
      for (const u of Object.values(m.material?.uniforms ?? {})) if (u.value instanceof Texture) u.value.dispose();
      m.material?.dispose();
    });
    this.travels?.dispose();
    this.bloom.dispose();
    this.composer.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
    this.o.labels.replaceChildren();
  }
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const towards = (v: number, to: number, by: number): number => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));

/** A flat world picture to draw areas on: longitude across, latitude down. */
function plane(W: number): { ctx: CanvasRenderingContext2D; trace: (g: Polygon | MultiPolygon) => void } {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = W / 2;
  const ctx = c.getContext('2d')!;
  const k = W / 360;
  const ring = (r: Position[]) => {
    r.forEach(([lon, lat], i) => (i ? ctx.lineTo((lon + 180) * k, (90 - lat) * k) : ctx.moveTo((lon + 180) * k, (90 - lat) * k)));
    ctx.closePath();
  };
  return { ctx, trace: (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach((p) => p.forEach(ring)) };
}

function points(list: number[][]): BufferGeometry {
  const g = new BufferGeometry();
  const a = new BufferAttribute(Float32Array.from(list.flat()), 3);
  g.setAttribute('aCell', a);
  g.setAttribute('position', a); // three.js reads the number of points from it
  return g;
}

/** Only texture coordinates: the shader works out where each point sits. */
function sphereGrid(cols: number, rows: number): BufferGeometry {
  const uv = new Float32Array((cols + 1) * (rows + 1) * 2);
  const index = new Uint32Array(cols * rows * 6);
  let i = 0;
  for (let r = 0; r <= rows; r++)
    for (let c = 0; c <= cols; c++) {
      uv[i++] = c / cols;
      uv[i++] = r / rows;
    }
  i = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + cols + 1;
      index.set([a, a + 1, b + 1, a, b + 1, b], i);
      i += 6;
    }
  const g = new BufferGeometry();
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('position', new BufferAttribute(new Float32Array((uv.length / 2) * 3), 3));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

/** Thin tubes along great circles, higher for longer trips. */
function tubes(legs: [LonLat, LonLat][]): BufferGeometry {
  const N = 56;
  const SIDES = 5;
  const pos: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  legs.forEach(([a, b], leg) => {
    const line = greatCirclePoints(a, b, N).map(([lon, lat]) => new Vector3(...toVec(lat, lon)));
    if (line.length < N) return;
    const angle = line[0].angleTo(line[line.length - 1]);
    const n = line[0].clone().cross(line[Math.floor(N / 2)]).normalize();
    const start = pos.length / 3;
    line.forEach((p, i) => {
      const f = i / (line.length - 1);
      const r = 1.012 + Math.sin(Math.PI * f) * (0.03 + angle * 0.13);
      for (let s = 0; s < SIDES; s++) {
        const w = (s / SIDES) * 2 * Math.PI;
        const q = p.clone().multiplyScalar(r + Math.cos(w) * 0.0021).addScaledVector(n, Math.sin(w) * 0.0021);
        pos.push(q.x, q.y, q.z);
        along.push(f, (leg * 0.618) % 1);
      }
    });
    for (let i = 0; i < line.length - 1; i++)
      for (let s = 0; s < SIDES; s++) {
        const p = start + i * SIDES + s;
        const q = start + i * SIDES + ((s + 1) % SIDES);
        index.push(p, q, p + SIDES, q, q + SIDES, p + SIDES);
      }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aAlong', new BufferAttribute(new Float32Array(along), 2));
  g.setIndex(index);
  return g;
}
