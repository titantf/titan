// How the stage draws: TF2's own shading ("team", as in Meet the Team), an
// anime cel look ("cel"): flat tones in three steps, an ink line round
// every merc and item, and a soft rim of light on the edges; or one of the
// painted styles of look-styles (anime hero, comic ink, pop art, noir,
// pencil sketch, poster print, blueprint, Australium, retro). All but the
// two-ink prints and the gold keep TF2's paint and tints, so an item looks
// like itself in each.

import type * as Three from "three";

import type { StageKit } from "./kit";
import { fullFor, roomGain, STUDIO_LEVEL, seenLight } from "./look-level";
import type { LookStyle, StyleId } from "./look-styles";
import {
	STYLE_FRAGMENT,
	STYLE_UNIFORMS,
	STYLE_VERTEX,
	STYLE_VERTEX_UNIFORMS,
	STYLES,
} from "./look-styles";
import { paintOf, paintShader } from "./materials";
import { eachMesh } from "./tree";

export const LOOK_IDS = [
	"team",
	"cel",
	"anime",
	"comic",
	"pop",
	"noir",
	"sketch",
	"poster",
	"blueprint",
	"gold",
	"retro",
] as const;

export type LookId = (typeof LOOK_IDS)[number];

export const LOOKS: Readonly<Record<LookId, { name: string; note: string }>> = {
	anime: {
		name: "Anime hero",
		note: "Soft two-tone, warm shadows, bright rim",
	},
	blueprint: { name: "Blueprint", note: "Pale lines on drafting blue" },
	cel: { name: "Anime cel", note: "Flat tones, ink lines, soft rim light" },
	comic: { name: "Comic ink", note: "Thick ink, hard shade, hatched shadows" },
	gold: { name: "Australium", note: "Cast in solid gold" },
	noir: { name: "Noir", note: "Black and white, one hard shadow" },
	pop: { name: "Pop art", note: "Loud colour, halftone dots" },
	poster: { name: "Poster print", note: "Two inks, red on cream" },
	retro: { name: "Retro 32-bit", note: "Wobbly polygons, few colours" },
	sketch: { name: "Pencil sketch", note: "Graphite lines, hatched shade" },
	team: { name: "Meet the Team", note: "TF2's own shading" },
};

function isStyle(look: LookId): look is StyleId {
	return look in STYLES;
}

/** Frames are drawn as if 720 pixels tall: patterns keep their size in a
 * big export. */
const PATTERN_HEIGHT = 720;

export function isLookId(value: string): value is LookId {
	return (LOOK_IDS as readonly string[]).includes(value);
}

/**
 * The cel look's tones by how squarely a lamp meets the surface, out of
 * 255: the back half of the gradient (a lamp behind the surface) gives no
 * light, the front half three flat steps. A toon gradient that lit the back
 * half too added every rim and fill lamp to every face and washed the mercs
 * out to white.
 */
const TONES = [0, 0, 0, 72, 150, 230];
/** Ink: a warm near-black, as thick as TF2's own cel-ish linework reads. */
const INK = { color: [0.09, 0.06, 0.05], thickness: 0.0045 } as const;
const RIM_COLOR = 0xff_f2_e0;
const RIM_STRENGTH = 0.38;

/** The rim light, laid on after the toon light: brighter where the surface
 * turns away from the camera. */
const RIM_FRAGMENT = `float celRim = 1.0 - max( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0 );
	outgoingLight += celRimColor * smoothstep( 0.6, 0.92, celRim ) * celRimStrength;
	#include <opaque_fragment>`;

/** Outline settings OutlineEffect reads off each material. */
interface OutlineParameters {
	alpha?: number;
	color?: readonly number[];
	thickness?: number;
	visible: boolean;
}

/** Keeps a mesh out of the ink pass (a floor shadow, a sprite). */
export function noInk(material: Three.Material): void {
	material.userData.outlineParameters = {
		visible: false,
	} satisfies OutlineParameters;
}

export interface LookRenderer {
	dispose: () => void;
	/** Draws the root in the look now, and again whenever it changes. */
	dress: (root: Three.Object3D) => void;
	/** The look now. */
	readonly id: LookId;
	/** Draws a frame in the look. */
	render: (scene: Three.Scene, camera: Three.Camera) => void;
	set: (look: LookId) => void;
	/** Gives the root back its own materials and stops following it. */
	undress: (root: Three.Object3D) => void;
}

export function createLookRenderer(
	kit: StageKit,
	renderer: Three.WebGLRenderer,
	look: LookId = "team"
): LookRenderer {
	const { OutlineEffect, THREE } = kit;
	const ink = new OutlineEffect(renderer, {
		defaultAlpha: 1,
		defaultColor: [...INK.color],
		defaultKeepAlive: true,
		defaultThickness: INK.thickness,
	});
	// three's OutlineEffect (r181) never sets its own autoClear, so its main
	// pass ran with the renderer's autoClear undefined: nothing was cleared,
	// and on a stage that keeps its drawing buffer (the SFM stage) the last
	// frame's depth hid the class bodies. Clear like a plain render does.
	ink.autoClear = true;
	const gradient = new THREE.DataTexture(
		new Uint8Array(TONES),
		TONES.length,
		1,
		THREE.RedFormat
	);
	gradient.minFilter = THREE.NearestFilter;
	gradient.magFilter = THREE.NearestFilter;
	gradient.needsUpdate = true;
	const rimColor = new THREE.Color(RIM_COLOR);

	/** Each material's cel twin, made once. */
	const twins = new Map<Three.Material, Three.Material>();
	/** Each material's twin in each painted style, made once. */
	const styled = new Map<StyleId, Map<Three.Material, Three.Material>>();
	/** Shared by every styled shader: the frame's size and the scene's
	 * light, set as it draws. */
	const frame = {
		aspect: { value: 16 / 9 },
		full: { value: STUDIO_LEVEL },
		room: { value: 1 },
		scale: { value: 1 },
	};
	const drawSize = new THREE.Vector2();
	const toCamera = new THREE.Vector3();
	/** Every mesh dressed, with its own materials. */
	const own = new Map<Three.Mesh, Three.Material | Three.Material[]>();
	const roots = new Set<Three.Object3D>();
	let current = look;

	function celTwin(material: Three.Material): Three.Material {
		const found = twins.get(material);
		if (found) {
			return found;
		}
		const source = material as Three.MeshStandardMaterial;
		if (!source.isMeshStandardMaterial) {
			twins.set(material, material);
			return material;
		}
		const twin = new THREE.MeshToonMaterial({
			alphaTest: source.alphaTest,
			color: source.color.clone(),
			depthWrite: source.depthWrite,
			gradientMap: gradient,
			map: source.map,
			opacity: source.opacity,
			side: source.side,
			transparent: source.transparent,
		});
		const paint = paintOf(source);
		twin.onBeforeCompile = (shader) => {
			if (paint) {
				paintShader(shader, paint);
			}
			shader.uniforms.celRimColor = { value: rimColor };
			shader.uniforms.celRimStrength = { value: RIM_STRENGTH };
			shader.fragmentShader = `uniform vec3 celRimColor;\nuniform float celRimStrength;\n${shader.fragmentShader.replace(
				"#include <opaque_fragment>",
				RIM_FRAGMENT
			)}`;
		};
		twin.customProgramCacheKey = () =>
			`cel-${paint ? paint.getHexString() : "plain"}`;
		twins.set(material, twin);
		return twin;
	}

	function styleTwin(material: Three.Material, id: StyleId): Three.Material {
		let made = styled.get(id);
		if (!made) {
			made = new Map();
			styled.set(id, made);
		}
		const found = made.get(material);
		if (found) {
			return found;
		}
		const source = material as Three.MeshStandardMaterial;
		if (!source.isMeshStandardMaterial) {
			made.set(material, material);
			return material;
		}
		const style: LookStyle = STYLES[id];
		const twin = new THREE.MeshLambertMaterial({
			alphaTest: source.alphaTest,
			color: source.color.clone(),
			depthWrite: source.depthWrite,
			map: source.map,
			opacity: source.opacity,
			side: source.side,
			transparent: source.transparent,
		});
		twin.userData.outlineParameters = (
			style.ink
				? {
						color: [...style.ink.color],
						thickness: style.ink.thickness,
						visible: true,
					}
				: { visible: false }
		) satisfies OutlineParameters;
		const paint = paintOf(source);
		const v3 = (c: readonly number[]) => new THREE.Vector3(c[0], c[1], c[2]);
		twin.onBeforeCompile = (shader) => {
			if (paint) {
				paintShader(shader, paint);
			}
			Object.assign(shader.uniforms, {
				styleAspect: frame.aspect,
				styleBands: { value: style.bands },
				styleContour: { value: style.contour },
				styleDots: { value: style.dots },
				styleFull: frame.full,
				styleHatch: { value: style.hatch },
				styleLevels: { value: style.levels },
				styleLight: { value: v3(style.light) },
				styleLit: { value: style.lit },
				styleRimColor: { value: v3(style.rim.color) },
				styleRimStrength: { value: style.rim.strength },
				styleRimWidth: { value: style.rim.width },
				styleRoom: frame.room,
				styleSaturation: { value: style.saturation },
				styleScale: frame.scale,
				styleShadow: { value: v3(style.shadow) },
				styleSoft: { value: style.soft },
				styleTint: { value: style.tint?.amount ?? 0 },
				styleTintDark: { value: v3(style.tint?.dark ?? [0, 0, 0]) },
				styleTintLight: { value: v3(style.tint?.light ?? [1, 1, 1]) },
				styleTintPeak: {
					value: v3(style.tint?.peak ?? style.tint?.light ?? [1, 1, 1]),
				},
				styleWobble: { value: style.wobble },
			});
			shader.fragmentShader = `${STYLE_UNIFORMS}${shader.fragmentShader.replace(
				"#include <opaque_fragment>",
				STYLE_FRAGMENT
			)}`;
			shader.vertexShader = `${STYLE_VERTEX_UNIFORMS}${shader.vertexShader.replace(
				"#include <project_vertex>",
				STYLE_VERTEX
			)}`;
		};
		twin.customProgramCacheKey = () =>
			`style-${id}-${paint ? paint.getHexString() : "plain"}`;
		made.set(material, twin);
		return twin;
	}

	/** The material a mesh wears in the look now. */
	function dressed(mine: Three.Material): Three.Material {
		if (current === "cel") {
			return celTwin(mine);
		}
		return isStyle(current) ? styleTwin(mine, current) : mine;
	}

	function apply(root: Three.Object3D) {
		eachMesh(root, (mesh) => {
			if (!own.has(mesh)) {
				own.set(mesh, mesh.material);
			}
			const mine = own.get(mesh) as Three.Material | Three.Material[];
			mesh.material = Array.isArray(mine) ? mine.map(dressed) : dressed(mine);
		});
	}

	function restore(root: Three.Object3D) {
		eachMesh(root, (mesh) => {
			const mine = own.get(mesh);
			if (mine) {
				mesh.material = mine;
				own.delete(mesh);
			}
		});
	}

	return {
		dispose() {
			for (const root of roots) {
				restore(root);
			}
			roots.clear();
			for (const [material, twin] of twins) {
				if (twin !== material) {
					twin.dispose();
				}
			}
			twins.clear();
			for (const made of styled.values()) {
				for (const [material, twin] of made) {
					if (twin !== material) {
						twin.dispose();
					}
				}
			}
			styled.clear();
			gradient.dispose();
		},
		dress(root) {
			roots.add(root);
			apply(root);
		},
		get id() {
			return current;
		},
		render(scene, camera) {
			renderer.getDrawingBufferSize(drawSize);
			frame.scale.value = Math.max(drawSize.y / PATTERN_HEIGHT, 0.25);
			frame.aspect.value = drawSize.x / Math.max(drawSize.y, 1);
			if (isStyle(current)) {
				camera.getWorldDirection(toCamera).negate();
				const seen = seenLight(THREE, scene, toCamera);
				frame.full.value = fullFor(seen, STYLES[current].lit);
				frame.room.value = roomGain(seen.full);
			}
			const inked =
				current === "cel" || (isStyle(current) && STYLES[current].ink);
			if (inked) {
				ink.render(scene, camera);
			} else {
				renderer.render(scene, camera);
			}
		},
		set(next) {
			current = next;
			for (const root of roots) {
				apply(root);
			}
		},
		undress(root) {
			roots.delete(root);
			restore(root);
		},
	};
}
