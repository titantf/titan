// The one WebGL context every 3D badge on a page shares (titan#450). It loads
// each badge model (GLB, meshopt) once, lights it as SPEC.md asks (a
// RoomEnvironment map plus a soft key light from the top left, without which
// metal renders black), dresses a copy per badge with what the site draws on
// top (number, season colour, a rank medal's face, the clasp's year), and
// renders a frame of any copy into a 2D canvas. Loaded on demand by
// badge-runtime.ts: nothing here runs until a badge is on screen.
import {
	ACESFilmicToneMapping,
	Box3,
	CanvasTexture,
	Color,
	DirectionalLight,
	Group,
	Mesh,
	MeshBasicMaterial,
	type MeshStandardMaterial,
	type Object3D,
	PerspectiveCamera,
	PlaneGeometry,
	PMREMGenerator,
	Raycaster,
	Scene,
	SRGBColorSpace,
	Vector3,
	WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { badgeNumberSize } from "./badge-keys";
import {
	type BadgeFace,
	cssColorRgb,
	type DecalFont,
	paintClasp,
	paintFace,
	paintNumber,
	paintRing,
} from "./badge-paint";

type Vec3 = [number, number, number];

/** A model's root `extras` (SPEC.md), as GLTFLoader puts them in userData. */
interface BadgeExtras {
	badge?: string;
	clasp?: { at: Vec3; color: string; size: number } | null;
	face?: {
		at: Vec3;
		radius: number;
		ringBottomRadius: number;
		ringTopRadius: number;
		unit: number;
	};
	number?: { at: Vec3; unit: number };
	ribbonMaterial?: string | null;
	seasonMaterial?: string;
}

/** How one badge is dressed. */
export interface BadgeLook {
	/** The Titan 2 clasp's enlist year. */
	clasp?: string | null;
	/** A season rank medal's face. */
	face?: BadgeFace | null;
	font: DecalFont;
	/** The number as shown ("812"); none for badges without one. */
	number?: string | null;
	/** The number's outline. */
	numberOutline?: string;
	/** The season's colour (any CSS colour) for `season` and ribbon parts. */
	seasonColor?: string | null;
	url: string;
}

interface Template {
	center: Vector3;
	extras: BadgeExtras;
	/** Front of a rank medal's ring, for its words. */
	ringZ: number | null;
	root: Object3D;
	size: Vector3;
}

/** Field of view: a long lens, as the model previews use. */
const FOV = 28;
const TAN = Math.tan((FOV / 2) * (Math.PI / 180));
/** Decals sit this far over the surface they are drawn on. */
const LIFT = 0.004;

/** The front-most surface along +z through (x, y) of `root`, or null. */
function frontZ(root: Object3D, points: [number, number][]): number | null {
	const ray = new Raycaster();
	const hits: number[] = [];
	for (const [x, y] of points) {
		ray.set(new Vector3(x, y, 10), new Vector3(0, 0, -1));
		const [hit] = ray.intersectObject(root, true);
		if (hit) {
			hits.push(hit.point.z);
		}
	}
	return hits.length > 0 ? Math.min(...hits) : null;
}

/** A flat picture laid on the badge, centred at `at`. */
function decal(canvas: HTMLCanvasElement, w: number, h: number, at: Vec3) {
	const map = new CanvasTexture(canvas);
	map.colorSpace = SRGBColorSpace;
	map.anisotropy = 4;
	const mesh = new Mesh(
		new PlaneGeometry(w, h),
		new MeshBasicMaterial({
			depthWrite: false,
			map,
			polygonOffset: true,
			polygonOffsetFactor: -2,
			toneMapped: false,
			transparent: true,
		})
	);
	mesh.position.set(at[0], at[1], at[2] + LIFT);
	mesh.renderOrder = 2;
	return mesh;
}

/** The level number, its baseline centred on the model's anchor. */
function numberDecal(extras: BadgeExtras, look: BadgeLook): Mesh[] {
	const { number: num } = extras;
	if (!(num && look.number)) {
		return [];
	}
	const art = paintNumber(
		look.number,
		badgeNumberSize(look.number),
		look.font,
		look.numberOutline ?? "rgb(0 0 0 / 0.55)"
	);
	if (!art) {
		return [];
	}
	const { at, unit } = num;
	const [x, y, z] = at;
	const middle: Vec3 = [x, y + (art.baseline - art.height / 2) * unit, z];
	return [decal(art.canvas, art.width * unit, art.height * unit, middle)];
}

/** A season rank medal's face, and the words round its ring. */
function faceDecals(template: Template, look: BadgeLook): Mesh[] {
	const { face } = template.extras;
	const { face: shown, font } = look;
	if (!(face && shown)) {
		return [];
	}
	const out: Mesh[] = [];
	const { at, radius, ringBottomRadius, ringTopRadius, unit } = face;
	const art = paintFace(shown, font, radius / unit);
	if (art) {
		const side = art.side * unit;
		out.push(decal(art.canvas, side, side, at));
	}
	if ((shown.top || shown.bottom) && !shown.small) {
		const ring = paintRing(
			shown,
			font,
			ringTopRadius / unit,
			ringBottomRadius / unit
		);
		if (ring) {
			const [x, y, z] = at;
			const side = ring.side * unit;
			const front = Math.max(template.ringZ ?? z, z);
			out.push(decal(ring.canvas, side, side, [x, y, front]));
		}
	}
	return out;
}

/** A four-digit year's width on the clasp canvas (badge-paint `paintClasp`). */
const CLASP_YEAR_WIDTH = 42;

/** The Titan 2 clasp's enlist year, or the Titan's name ("TITAN 3"). */
function claspDecal(extras: BadgeExtras, look: BadgeLook): Mesh[] {
	const { clasp } = extras;
	if (!(clasp && look.clasp)) {
		return [];
	}
	const art = paintClasp(look.clasp, look.font, clasp.color);
	if (!art) {
		return [];
	}
	// Longer text than a year ("TITAN 2", #1331) shrinks to a year's width,
	// so it stays on the clasp.
	const fit = Math.min(1, CLASP_YEAR_WIDTH / art.width);
	const unit = (clasp.size / art.size) * fit;
	return [decal(art.canvas, art.width * unit, art.height * unit, clasp.at)];
}

/** One badge, dressed: a copy of its model plus its own decals and paint. */
export class BadgeModel {
	readonly pivot = new Group();
	readonly size: Vector3;
	private readonly owned: { dispose: () => void }[] = [];

	constructor(template: Template, look: BadgeLook) {
		this.size = template.size;
		const root = template.root.clone(true);
		root.position.sub(template.center);
		this.pivot.add(root);
		this.tint(root, template.extras, look.seasonColor);
		for (const mesh of this.decals(template, look)) {
			mesh.position.sub(template.center);
			this.pivot.add(mesh);
		}
	}

	/** The season colour on the parts painted in greys for it (SPEC.md). */
	private tint(root: Object3D, extras: BadgeExtras, css?: string | null) {
		const rgb = css ? cssColorRgb(css) : null;
		if (!rgb) {
			return;
		}
		const color = new Color().setRGB(...rgb, SRGBColorSpace);
		const names = new Set([extras.seasonMaterial ?? "season"]);
		if (extras.ribbonMaterial) {
			names.add(extras.ribbonMaterial);
		}
		root.traverse((node) => {
			const mesh = node as Partial<Mesh>;
			const material = mesh.material as MeshStandardMaterial | undefined;
			if (!(mesh.isMesh && material && names.has(material.name))) {
				return;
			}
			const own = material.clone();
			own.color.copy(color);
			mesh.material = own;
			this.owned.push(own);
		});
	}

	private decals(template: Template, look: BadgeLook): Mesh[] {
		const out = [
			...numberDecal(template.extras, look),
			...faceDecals(template, look),
			...claspDecal(template.extras, look),
		];
		for (const mesh of out) {
			const material = mesh.material as MeshBasicMaterial;
			this.owned.push(mesh.geometry, material, material.map as CanvasTexture);
		}
		return out;
	}

	dispose() {
		for (const thing of this.owned) {
			thing.dispose();
		}
		this.owned.length = 0;
	}
}

/** The shared stage: one renderer, one scene, every badge model. */
export class BadgeStage {
	private readonly camera = new PerspectiveCamera(FOV, 1, 0.01, 100);
	readonly canvas: HTMLCanvasElement;
	private readonly loader: GLTFLoader;
	private readonly renderer: WebGLRenderer;
	private readonly scene = new Scene();
	private readonly templates = new Map<string, Promise<Template>>();
	private width = 0;
	private height = 0;

	constructor() {
		this.canvas = document.createElement("canvas");
		this.renderer = new WebGLRenderer({
			alpha: true,
			antialias: true,
			canvas: this.canvas,
			powerPreference: "low-power",
			premultipliedAlpha: true,
		});
		this.renderer.setPixelRatio(1);
		this.renderer.setClearColor(0x00_00_00, 0);
		this.renderer.outputColorSpace = SRGBColorSpace;
		this.renderer.toneMapping = ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 1;
		const pmrem = new PMREMGenerator(this.renderer);
		this.scene.environment = pmrem.fromScene(
			new RoomEnvironment(),
			0.04
		).texture;
		pmrem.dispose();
		const key = new DirectionalLight(0xff_ff_ff, 1.6);
		key.position.set(-2, 3, 4);
		this.scene.add(key);
		this.loader = new GLTFLoader();
		this.loader.setMeshoptDecoder(MeshoptDecoder);
	}

	private load(url: string): Promise<Template> {
		let template = this.templates.get(url);
		if (!template) {
			template = this.loader.loadAsync(url).then((gltf) => {
				const root = gltf.scene;
				root.updateMatrixWorld(true);
				let extras: BadgeExtras = {};
				root.traverse((node) => {
					if (!extras.badge && node.userData?.badge) {
						extras = node.userData as BadgeExtras;
					}
				});
				const box = new Box3().setFromObject(root);
				const { face } = extras;
				const r = face ? (face.ringTopRadius + face.ringBottomRadius) / 2 : 0;
				return {
					center: box.getCenter(new Vector3()),
					extras,
					ringZ: face
						? frontZ(root, [
								[face.at[0], face.at[1] - r],
								[face.at[0] - r, face.at[1]],
								[face.at[0] + r, face.at[1]],
							])
						: null,
					root,
					size: box.getSize(new Vector3()),
				};
			});
			// A failed load may work next time (a flaky network): forget it.
			template.catch(() => this.templates.delete(url));
			this.templates.set(url, template);
		}
		return template;
	}

	/** The badge `look` asks for, ready to draw. Rejects when it won't load. */
	async build(look: BadgeLook): Promise<BadgeModel> {
		return new BadgeModel(await this.load(look.url), look);
	}

	/**
	 * Draws `model` into `ctx` (`w` x `h` device pixels), turned `yaw` and
	 * tilted `pitch` (radians), filling `fit` of the box.
	 */
	draw(
		model: BadgeModel,
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
		yaw: number,
		pitch: number,
		fit = 0.92
	) {
		if (w > this.width || h > this.height) {
			this.width = Math.max(w, this.width);
			this.height = Math.max(h, this.height);
			this.renderer.setSize(this.width, this.height, false);
		}
		const aspect = w / h;
		const { size } = model;
		const distance =
			Math.max(size.y / 2 / TAN, size.x / 2 / (TAN * aspect)) / fit +
			size.z / 2;
		this.camera.aspect = aspect;
		this.camera.position.set(0, 0, distance);
		this.camera.near = distance / 20;
		this.camera.far = distance * 4;
		this.camera.updateProjectionMatrix();
		model.pivot.rotation.set(pitch, yaw, 0);
		this.scene.add(model.pivot);
		this.renderer.setViewport(0, 0, w, h);
		this.renderer.setScissor(0, 0, w, h);
		this.renderer.setScissorTest(true);
		this.renderer.render(this.scene, this.camera);
		this.scene.remove(model.pivot);
		ctx.clearRect(0, 0, w, h);
		// The frame is the canvas's bottom-left corner (GL counts from there).
		ctx.drawImage(this.canvas, 0, this.height - h, w, h, 0, 0, w, h);
	}
}
