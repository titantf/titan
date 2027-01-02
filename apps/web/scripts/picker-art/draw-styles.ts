// An item in each of its styles, side by side (#7074): the models the 3D view
// wears, in its studio light, without the merc. One frame holds all styles, so
// what is larger in one is larger in its picture. For paint there is the item
// in white, and where the paint goes: the page lays the picked paint over it.
import type { TeamId } from "@hype/tf-stage";
import type * as Three from "three";

import {
	assetBase,
	itemModelUrl,
} from "../../../../packages/tf-stage/src/assets";
import { STAGE_YAW } from "../../../../packages/tf-stage/src/classes";
import {
	loadStageKit,
	type StageKit,
} from "../../../../packages/tf-stage/src/kit";
import { createLighting } from "../../../../packages/tf-stage/src/lighting";
import {
	paintItem,
	paintOf,
	tameMetal,
} from "../../../../packages/tf-stage/src/materials";
import { createTeamSkins } from "../../../../packages/tf-stage/src/team-skins";
import {
	disposeTree,
	drawnBounds,
	eachMesh,
	materialsOf,
} from "../../../../packages/tf-stage/src/tree";
import { pixelsOf, sheet, webpOf } from "./canvas";
import { type PickerPage, type StyleSheets, TEAMS } from "./picker-page";
import { looksSame, paintMask, shownIn } from "./style-pixels";

const BASE = assetBase(undefined);
/** Drawn this many times as large and made smaller, for clean edges. */
const SHARP = 2;
/** The picture is this many times as large as the item. */
const ROOM = 1.08;
/** How far above the front the camera stands, radians. */
const TILT = 0.15;
const WHITE = 0xff_ff_ff;
const BLACK = 0x00_00_00;

/** The item's own colours, or a paint. */
type Coat = "black" | "own" | "white";

interface Dressed {
	/** Gives its painted parts another colour. */
	coat: (coat: Coat) => void;
	root: Three.Group;
}

/** What the camera shows, in metres in its plane. */
interface View {
	high: number;
	x: number;
	y: number;
}

type Studio = Awaited<ReturnType<typeof openStudio>>;

async function openStudio() {
	const kit = await loadStageKit();
	const { THREE } = kit;
	const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
	renderer.setClearColor(0x00_00_00, 0);
	const scene = new THREE.Scene();
	createLighting(kit, renderer, scene, "studio");
	const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
	const loader = new kit.GLTFLoader();
	loader.setMeshoptDecoder(kit.MeshoptDecoder);
	loader.register((parser) => {
		parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
		return { name: "TITAN_textures" };
	});
	return { camera, kit, loader, renderer, scene };
}

let studio: Promise<Studio> | undefined;

/** The colours a material can have: where TF2 paints through a mask the paint
 * is a colour of its own, else it takes the place of the material's tint. */
function coatOf(
	{ THREE }: StageKit,
	material: Three.Material
): ((coat: Coat) => void) | null {
	const own = new THREE.Color(
		typeof material.userData.rn_tint === "string"
			? material.userData.rn_tint
			: WHITE
	);
	const paints = {
		black: new THREE.Color(BLACK),
		white: new THREE.Color(WHITE),
	};
	const mask = paintOf(material);
	if (mask) {
		return (coat) => {
			mask.copy(coat === "own" ? own : paints[coat]);
		};
	}
	if (typeof material.userData.rn_tint !== "string") {
		return null;
	}
	const { color } = material as Three.MeshStandardMaterial;
	// paintItem has painted it white, which leaves what is under the tint.
	const under = color.clone();
	return (coat) => {
		color.copy(under).multiply(coat === "own" ? own : paints[coat]);
	};
}

/** A model in a team's colours, standing in the middle of the scene. */
async function dressed(
	{ kit, loader }: Studio,
	model: string,
	wear: (root: Three.Object3D) => Promise<void>
): Promise<Dressed> {
	const { THREE } = kit;
	const { scene } = await loader.loadAsync(itemModelUrl(BASE, model));
	await wear(scene);
	paintItem(THREE, scene, WHITE);
	tameMetal(scene);
	const coats = new Set<(coat: Coat) => void>();
	const done = new Set<Three.Material>();
	eachMesh(scene, (mesh) => {
		for (const material of materialsOf(mesh)) {
			const coat = done.has(material) ? null : coatOf(kit, material);
			done.add(material);
			if (coat) {
				coats.add(coat);
			}
		}
	});
	const root = new THREE.Group();
	root.rotation.y = STAGE_YAW;
	root.add(scene);
	return {
		coat: (coat) => {
			for (const put of coats) {
				put(coat);
			}
		},
		root,
	};
}

function boundsOf({ kit: { THREE } }: Studio, looks: readonly Dressed[]) {
	const bounds = new THREE.Box3();
	for (const { root } of looks) {
		root.updateMatrixWorld(true);
		eachMesh(root, (mesh) => {
			bounds.union(drawnBounds(THREE, mesh));
		});
	}
	return bounds;
}

/** Every style in one coat, one canvas each. */
function drawn(
	{ camera, renderer, scene }: Studio,
	looks: readonly Dressed[],
	coat: Coat,
	{ height, view, width }: { height: number; view: View; width: number }
): HTMLCanvasElement[] {
	const wide = view.high * (width / height);
	camera.left = view.x - wide;
	camera.right = view.x + wide;
	camera.top = view.y + view.high;
	camera.bottom = view.y - view.high;
	camera.updateProjectionMatrix();
	renderer.setSize(width * SHARP, height * SHARP, false);
	return looks.map((look) => {
		look.coat(coat);
		scene.add(look.root);
		renderer.render(scene, camera);
		look.root.removeFromParent();
		const { canvas, ink } = sheet(width, height);
		ink.imageSmoothingQuality = "high";
		ink.drawImage(renderer.domElement, 0, 0, width, height);
		return canvas;
	});
}

/** The view that just holds all styles. Found in the picture itself: the box
 * round a turned model is a lot larger than the model. */
function viewOf(
	room: Studio,
	looks: readonly Dressed[],
	size: { height: number; width: number }
): View {
	const { camera, kit } = room;
	const { THREE } = kit;
	const ball = boundsOf(room, looks).getBoundingSphere(new THREE.Sphere());
	if (!(ball.radius > 0)) {
		throw new Error("the models are empty");
	}
	const far = 50;
	camera.position.set(
		ball.center.x,
		ball.center.y + Math.sin(TILT) * far,
		ball.center.z + Math.cos(TILT) * far
	);
	camera.lookAt(ball.center);
	camera.updateMatrixWorld(true);
	const high = ball.radius;
	const pictures = drawn(room, looks, "own", {
		...size,
		view: { high, x: 0, y: 0 },
	}).map((canvas) => pixelsOf(canvas).data);
	const box = shownIn(pictures, size.width);
	if (!box) {
		throw new Error("it draws nothing");
	}
	/** Metres in one pixel. */
	const pixel = (high * 2) / size.height;
	const aspect = size.width / size.height;
	return {
		high:
			(Math.max(box.bottom - box.top, (box.right - box.left) / aspect) / 2) *
			pixel *
			ROOM,
		x: ((box.left + box.right - size.width) / 2) * pixel,
		y: ((size.height - box.top - box.bottom) / 2) * pixel,
	};
}

/** The pictures of one row side by side; with `below` a second row. */
function inRows(
	rows: readonly (readonly HTMLCanvasElement[])[],
	width: number,
	height: number
): HTMLCanvasElement {
	const { canvas, ink } = sheet(
		width * (rows[0]?.length ?? 1),
		height * rows.length
	);
	rows.forEach((row, y) => {
		row.forEach((picture, x) => {
			ink.drawImage(picture, x * width, y * height);
		});
	});
	return canvas;
}

/** White where the paint goes, for each style; null when it goes nowhere. */
function masksOf(
	white: readonly HTMLCanvasElement[],
	black: readonly HTMLCanvasElement[]
): HTMLCanvasElement[] | null {
	let any = false;
	const masks = white.map((canvas, style) => {
		const other = black[style];
		const mask =
			other && paintMask(pixelsOf(canvas).data, pixelsOf(other).data);
		const made = sheet(canvas.width, canvas.height);
		if (mask) {
			any = true;
			const picture = made.ink.createImageData(canvas.width, canvas.height);
			picture.data.set(mask);
			made.ink.putImageData(picture, 0, 0);
		}
		return made.canvas;
	});
	return any ? masks : null;
}

export const drawStyles: PickerPage["styles"] = async ({
	height,
	models,
	painted,
	quality,
	width,
}) => {
	studio ??= openStudio();
	const room = await studio;
	const { THREE } = room.kit;
	const skins = createTeamSkins(room.kit, BASE);
	let view: View | undefined;
	const sheets: Partial<
		Record<
			TeamId,
			{ paint: HTMLCanvasElement | null; plain: HTMLCanvasElement }
		>
	> = {};
	let tell = false;
	for (const team of TEAMS) {
		// biome-ignore lint/performance/noAwaitInLoops: one team at a time on the runner's processor
		const skin = await skins.skin(team);
		const looks = await Promise.all(
			models.map((model) =>
				dressed(room, model, async (root) => skin?.wearItem(root))
			)
		);
		view ??= viewOf(room, looks, { height, width });
		const size = { height, view, width };
		const plain = drawn(room, looks, "own", size);
		const white = painted ? drawn(room, looks, "white", size) : [];
		const masks = painted
			? masksOf(white, drawn(room, looks, "black", size))
			: null;
		sheets[team] = {
			paint: masks && inRows([white, masks], width, height),
			plain: inRows([plain], width, height),
		};
		const [first] = plain;
		tell ||= plain.some(
			(canvas) =>
				first && !looksSame(pixelsOf(first).data, pixelsOf(canvas).data)
		);
		for (const { root } of looks) {
			disposeTree(THREE, root);
		}
	}
	skins.dispose();
	const { blu, red } = sheets;
	if (!(blu && red)) {
		throw new Error("a team was not drawn");
	}
	const same = (a: HTMLCanvasElement | null, b: HTMLCanvasElement | null) =>
		a && b ? looksSame(pixelsOf(a).data, pixelsOf(b).data) : a === b;
	const files = ({ paint, plain }: typeof red): StyleSheets => ({
		paint: paint && webpOf(paint, quality),
		plain: webpOf(plain, quality),
	});
	return {
		blu:
			same(red.plain, blu.plain) && same(red.paint, blu.paint)
				? null
				: files(blu),
		red: files(red),
		tell,
	};
};
