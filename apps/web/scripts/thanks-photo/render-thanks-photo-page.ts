// The browser half of render-thanks-photo.ts: stands every guest of /thanks
// in the page's own 3D scene (components/thanks/group-world.ts) in full
// detail, then answers one still at a time with where each guest stands.
import type { WornLooks } from "@hype/contracts/worn-look";
import {
	DEFAULT_ASSET_BASE,
	fetchCatalog,
	type ItemPick,
} from "@hype/tf-stage";

import {
	bare,
	createWardrobe,
	dressAll,
	inLanes,
} from "@/components/thanks/dressing";
import { createGroupWorld } from "@/components/thanks/group-world";
import { GUESTS, guestKey } from "@/components/thanks/guests";

import type { PhotoPage, Still } from "./photo-page";

const LANES = 6;
/** Every one of these many guests cheers, so the photo is not a parade. */
const CHEER_EVERY = 4;

const page = window as unknown as PhotoPage;

async function gather() {
	const looks = new Map<string, WornLooks>();
	const players = GUESTS.filter((guest) => guest.steamId);
	await inLanes(players, LANES, async (guest) => {
		const answer = await fetch(`/api/worn-look/players/${guest.steamId}`);
		if (!answer.ok) {
			throw new Error(`look of ${guest.steamId}: HTTP ${answer.status}`);
		}
		looks.set(guestKey(guest), (await answer.json()) as WornLooks);
	});
	const dressed = [...dressAll(looks).values()];
	const canvas = document.querySelector("canvas") as HTMLCanvasElement;
	const world = await createGroupWorld(canvas, dressed.map(bare));
	world.resize(160, 80);
	const wardrobe = createWardrobe((cls) =>
		fetchCatalog(DEFAULT_ASSET_BASE, cls)
	);
	const worn = new Map<string, ItemPick[]>();
	await inLanes(dressed, LANES, async (guest) => {
		const cosmetics = await wardrobe(guest);
		worn.set(guest.key, cosmetics);
		await world.add({ ...bare(guest), cosmetics });
		// Each merc's clip starts as they arrive, so no two stand the same.
		world.frame(0.31, true);
	});
	const missing = world
		.frame(0, true)
		.filter((head) => !head.shown)
		.map((head) => head.key);

	page.cheer = async () => {
		const [first, second] = [0, 2].map((from) =>
			dressed.filter((_, i) => i % CHEER_EVERY === from % CHEER_EVERY)
		);
		for (const [group, wait] of [
			[first, 0.5],
			[second?.filter((_, i) => i % 2 === 0), 0.7],
		] as const) {
			for (const guest of group ?? []) {
				world.cheer(guest.key);
			}
			// The cheer clips load on the first call.
			// biome-ignore lint/performance/noAwaitInLoops: one group after the other, so they are at different points of the cheer
			await new Promise((resolve) => setTimeout(resolve, 8000));
			world.frame(wait, true);
		}
	};
	page.still = (width, height): Still => {
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
		world.resize(width, height);
		const heads = new Map(
			world.frame(0, true).map((head) => [head.key, head] as const)
		);
		return {
			guests: dressed.map(({ cls, key }) => {
				const head = heads.get(key);
				return {
					cls,
					tall: Number(((head?.tall ?? 0) / height).toFixed(4)),
					x: Number(((head?.x ?? 0) / width).toFixed(4)),
					y: Number(((head?.y ?? 0) / height).toFixed(4)),
				};
			}),
		};
	};
	page.gathered = {
		looks: dressed.map(({ key, team }) => ({
			cosmetics: worn.get(key) ?? [],
			team,
		})),
		missing,
	};
}

gather().catch((e: unknown) => {
	page.failed = String((e as Error).stack ?? e);
});
