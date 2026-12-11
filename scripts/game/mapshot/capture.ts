/**
 * One map's capture: load the map, put the render client in the free
 * camera, shoot each view the plugin lists, then the overview (the map's own
 * file, or the rig's tiles), and build the manifest and pictures.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "bun";

import type { Rcon } from "../live/rcon";
import { bspCrc, bspPakfile } from "./bsp";
import type { RenderClient } from "./client";
import { OVERVIEW_OFF, OVERVIEW_ON, VIEW_SETTINGS } from "./client";
import type { MapshotConfig } from "./config";
import type { Rgba } from "./image";
import {
	averageColour,
	blank,
	brightnessSpread,
	clearOverviewGreen,
	crop,
	decodeTga,
	paste,
	visibleShare,
} from "./image";
import type { CaptureManifest, ManifestShot } from "./manifest";
import { cameraCaption, MANIFEST_VERSION, shotFile, shotId } from "./manifest";
import { OVERVIEW_PX, planOverview } from "./overview";
import { findMapOverview, gameFiles } from "./overview-file";
import type { MapView, Vec3 } from "./protocol";
import {
	isAt,
	parseArea,
	parseClient,
	parseViews,
	parseWhere,
} from "./protocol";
import type { CapturePicture } from "./publish";
import { encodeWebp } from "./webp";

/** TF2's free camera (OBS_MODE_ROAMING) and the spectator team. */
const OBS_ROAMING = 7;
const TEAM_SPECTATOR = 1;
/** A frame with less brightness spread than this is black, white or one colour: not a picture. */
const MIN_SPREAD = 4;
/** An overview with less of its area drawn than this missed the map. */
const MIN_OVERVIEW_VISIBLE = 0.03;
/** Spectators cannot look further down than this (cl_pitchdown). */
const OVERVIEW_PITCH = 89;

export interface CaptureSession {
	cfg: MapshotConfig;
	client: RenderClient;
	server: Rcon;
}

export interface MapRun {
	manifest: CaptureManifest;
	pictures: CapturePicture[];
}

/** The server's BSP of a map: tf/maps, tf/download/maps or a custom addon's maps folder. */
export function findBsp(serverDir: string, map: string): string | null {
	const tf = join(serverDir, "tf");
	const dirs = [join(tf, "maps"), join(tf, "download/maps")];
	const custom = join(tf, "custom");
	if (existsSync(custom)) {
		for (const addon of readdirSync(custom).sort()) {
			dirs.push(join(custom, addon, "maps"));
		}
	}
	for (const dir of dirs) {
		const file = join(dir, `${map}.bsp`);
		if (existsSync(file)) {
			return file;
		}
	}
	return null;
}

/** Waits until the render client is in game on `map`; returns its userid. */
async function waitForClient(
	server: Rcon,
	map: string,
	timeoutMs = 300_000
): Promise<number> {
	const end = Date.now() + timeoutMs;
	let last = "";
	while (Date.now() < end) {
		const state = parseClient(await server.exec("sm_mapshot_client"));
		if (
			state.userid !== null &&
			state.map.toLowerCase() === map.toLowerCase()
		) {
			return state.userid;
		}
		last = `${state.map}, client ${state.userid ?? "not in game"}`;
		await sleep(2000);
	}
	throw new Error(
		`the render client did not get into ${map} in ${timeoutMs / 1000} s (${last})`
	);
}

function command(parts: (number | string)[]): string {
	return parts.map((p) => (typeof p === "number" ? p.toFixed(2) : p)).join(" ");
}

class MapCapture {
	private readonly s: CaptureSession;
	private readonly map: string;
	private userid = 0;
	readonly warnings: string[] = [];

	constructor(session: CaptureSession, map: string) {
		this.s = session;
		this.map = map;
	}

	async enter(first: boolean) {
		if (!first) {
			await this.s.server.exec(`changelevel ${this.map}`);
			// The old map answers until the change starts.
			await sleep(5000);
		}
		this.userid = await waitForClient(this.s.server, this.map);
		// Let the client finish loading (textures, sounds) before the first shot.
		await sleep(5000);
		await this.s.client.exec(VIEW_SETTINGS);
		for (let attempt = 0; attempt < 3; attempt += 1) {
			await this.s.server.exec(`sm_mapshot_prepare ${this.userid}`);
			await sleep(1500);
			const where = parseWhere(
				await this.s.server.exec(`sm_mapshot_where ${this.userid}`)
			);
			if (where.team === TEAM_SPECTATOR && where.observerMode === OBS_ROAMING) {
				return;
			}
		}
		throw new Error(
			"the render client did not go into the free spectator camera"
		);
	}

	/** Puts the eye at `pos`, waits, checks it is there, and takes the screenshot. */
	async shoot(
		pos: Vec3,
		ang: Vec3,
		fov: number,
		checkAngles: boolean
	): Promise<Rgba> {
		for (let attempt = 0; attempt < 2; attempt += 1) {
			const placed = await this.s.server.exec(
				command(["sm_mapshot_place", String(this.userid), ...pos, ...ang, fov])
			);
			if (!placed.includes("MAPSHOT PLACED")) {
				throw new Error(`sm_mapshot_place answered: ${placed.trim()}`);
			}
			await sleep(this.s.cfg.settleMs);
			const where = parseWhere(
				await this.s.server.exec(`sm_mapshot_where ${this.userid}`)
			);
			const ok = checkAngles
				? isAt(where, pos, ang)
				: isAt(where, pos, where.ang);
			if (!ok) {
				continue;
			}
			const image = decodeTga(await this.s.client.screenshot());
			if (brightnessSpread(image) >= MIN_SPREAD) {
				return image;
			}
		}
		throw new Error(
			`no usable picture at ${pos.map((v) => v.toFixed(0)).join(" ")}`
		);
	}

	async spectatorShots(
		views: MapView[],
		crc: string,
		pictures: CapturePicture[],
		shots: ManifestShot[]
	) {
		for (const view of views) {
			const label = view.name || `view ${view.index}`;
			try {
				const image = await this.shoot(view.pos, view.ang, view.fov, true);
				const file = shotFile("spectator", shots.length + 1);
				pictures.push({
					bytes: await encodeWebp(image),
					contentType: "image/webp",
					name: file,
				});
				shots.push({
					camera: cameraCaption(view.name),
					file,
					height: image.height,
					id: shotId(crc, file),
					kind: "spectator",
					takenAt: new Date().toISOString(),
					tint: averageColour(image),
					width: image.width,
				});
				console.log(`mapshot: ${this.map}: ${file} from ${label}`);
			} catch (error) {
				this.warnings.push(`${label}: ${String(error)}`);
				console.log(
					`mapshot: ${this.map}: ${label} skipped (${String(error)})`
				);
			}
		}
	}

	/** The rig's overview: tiles of cl_leveloverview pasted into one square. */
	async rigOverview(): Promise<{
		image: Rgba;
		posX: number;
		posY: number;
		scale: number;
	}> {
		const area = parseArea(await this.s.server.exec("sm_mapshot_area"));
		const plan = planOverview(area, this.s.cfg.window);
		console.log(
			`mapshot: ${this.map}: overview ${plan.tiles.length} tiles, pos ${plan.posX} ${plan.posY}, ` +
				`${plan.scale} units/px, cl_leveloverview ${plan.levelOverview}, ${area.samples} entities, sky ${area.sky}`
		);
		const picture = blank(plan.size, plan.size);
		await this.s.client.exec([
			...OVERVIEW_ON,
			`cl_leveloverview ${plan.levelOverview}`,
		]);
		try {
			for (const tile of plan.tiles) {
				const frame = await this.shoot(
					tile.eye,
					[OVERVIEW_PITCH, 90, 0],
					90,
					false
				);
				paste(
					picture,
					crop(frame, plan.crop.x, plan.crop.y, plan.crop.size, plan.crop.size),
					tile.at.x,
					tile.at.y
				);
			}
		} finally {
			await this.s.client.exec(OVERVIEW_OFF);
		}
		clearOverviewGreen(picture);
		const drawn = visibleShare(picture);
		if (drawn < MIN_OVERVIEW_VISIBLE) {
			throw new Error(
				`the overview is empty (${(drawn * 100).toFixed(1)} % drawn)`
			);
		}
		return {
			image: picture,
			posX: plan.posX,
			posY: plan.posY,
			scale: plan.scale,
		};
	}

	async run(first: boolean, startedAt: string): Promise<MapRun> {
		const bspPath = findBsp(this.s.cfg.serverDir, this.map);
		if (!bspPath) {
			throw new Error(`${this.map}.bsp is not on the render server`);
		}
		const bsp = new Uint8Array(readFileSync(bspPath));
		const crc = bspCrc(bsp);
		const pictures: CapturePicture[] = [];
		const shots: ManifestShot[] = [];
		const manifest: CaptureManifest = {
			bspCrc: crc,
			cameraSource: null,
			camerasFound: 0,
			error: null,
			finishedAt: startedAt,
			map: this.map,
			overview: null,
			overviewSource: null,
			rig: { overviewPx: OVERVIEW_PX, window: this.s.cfg.window },
			shots,
			startedAt,
			status: "failed",
			version: MANIFEST_VERSION,
			warnings: this.warnings,
		};
		try {
			await this.enter(first);
			const list = parseViews(await this.s.server.exec("sm_mapshot_views"));
			manifest.cameraSource = list.source;
			manifest.camerasFound = list.found;
			console.log(
				`mapshot: ${this.map}: ${list.views.length} views (${list.source}, ${list.found} in the map)`
			);
			await this.spectatorShots(list.views, crc, pictures, shots);
			if (shots.length === 0) {
				throw new Error("no view gave a picture");
			}
			const own = findMapOverview(
				this.map,
				gameFiles(bspPakfile(bsp), [
					join(this.s.cfg.serverDir, "tf"),
					join(this.s.cfg.clientDir, "tf"),
				])
			);
			const overview = own ?? (await this.rigOverview());
			manifest.overviewSource = own ? "map-file" : "rig";
			const file = shotFile("overview");
			const id = shotId(crc, file);
			pictures.push({
				bytes: await encodeWebp(overview.image),
				contentType: "image/webp",
				name: file,
			});
			shots.push({
				camera: null,
				file,
				height: overview.image.height,
				id,
				kind: "overview",
				takenAt: new Date().toISOString(),
				tint: averageColour(overview.image),
				width: overview.image.width,
			});
			manifest.overview = {
				posX: overview.posX,
				posY: overview.posY,
				rotate: own?.rotate ?? false,
				scale: overview.scale,
				shotId: id,
			};
			manifest.status = "done";
		} catch (error) {
			manifest.error = error instanceof Error ? error.message : String(error);
			// A failed run publishes no pictures: staff see the error and run it again.
			pictures.length = 0;
			shots.length = 0;
			manifest.overview = null;
		}
		manifest.finishedAt = new Date().toISOString();
		return { manifest, pictures };
	}
}

/** Captures one map; `first` when the server already runs it. Throws only when the map's BSP is missing. */
export function captureMap(
	session: CaptureSession,
	map: string,
	first: boolean
): Promise<MapRun> {
	return new MapCapture(session, map).run(first, new Date().toISOString());
}
