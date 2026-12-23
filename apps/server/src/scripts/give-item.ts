/**
 * Give one player one free copy of an item from the server, once (#1485):
 * for something a change took from them. The staff pages only give Titanium.
 *   bun run --cwd apps/server items:give --to <SteamID64> --item "<exact name>"
 *     --reason "old plugin choice" [--slot 83] [--write]
 * --slot wears it in the loadout the player uses now, unless they already
 * chose something for that slot. A second run for the same player and item
 * does nothing. A dry run without --write. Prints no names or SteamIDs.
 * On the server it runs in a container of its own, never inside the running
 * API container (docs/ops/two-step-sign-in.md has the command).
 */
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import {
	type GiveItemInput,
	type GiveItemPlan,
	giveItemOnServer,
	planGiveItem,
} from "../services/inventory/give-item";

const { values } = parseArgs({
	options: {
		item: { type: "string" },
		reason: { type: "string" },
		slot: { type: "string" },
		to: { type: "string" },
		write: { type: "boolean" },
	},
});
const write = values.write === true;
const say = (line: string) => console.log(`give-item: ${line}`);

function inputOf(): GiveItemInput {
	const itemName = values.item?.trim();
	const reason = values.reason?.trim();
	const steamId = values.to?.trim();
	if (!(itemName && reason && steamId)) {
		throw new Error("--to, --item and --reason are all needed");
	}
	if (values.slot === undefined) {
		return { itemName, reason, steamId };
	}
	const slot = Number(values.slot);
	if (!Number.isInteger(slot)) {
		throw new Error("--slot must be a slot number");
	}
	return { itemName, reason, slot, steamId };
}

const WEAR: Record<GiveItemPlan["wear"], string> = {
	equip: "worn in the slot",
	keep: "not worn, the player already chose something there",
	none: "not worn",
};

async function run(): Promise<void> {
	const input = inputOf();
	const plan = write
		? await giveItemOnServer(input)
		: await planGiveItem(input);
	if (plan.given) {
		say(`${input.itemName}: given before, nothing changed`);
		return;
	}
	say(
		`${write ? "gave" : "would give"} one ${input.itemName}, ${WEAR[plan.wear]} (the player had ${plan.owned})`
	);
}

say(
	`target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run, nothing is written)"}`
);
await createDb(ENV, {
	appName: "hype-give-item",
	autoCreate: false,
	autoIndex: false,
});
let code = 0;
try {
	await run();
} catch (error) {
	say(error instanceof Error ? error.message : String(error));
	code = 1;
}
await mongoose.disconnect();
process.exit(code);
