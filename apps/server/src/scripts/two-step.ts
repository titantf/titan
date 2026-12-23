/**
 * Staff two-step sign-in (#484): the switch, and the way back in when a phone
 * is lost and nobody on the site can help (docs/ops/two-step-sign-in.md).
 *   bun run --cwd apps/server two-step                      status, changes nothing
 *   bun run --cwd apps/server two-step --on                 switch the rule on, at once
 *   bun run --cwd apps/server two-step --off                switch the rule off
 *   bun run --cwd apps/server two-step --reset <SteamID64> --reason "lost phone"
 * On the server it runs in a container of its own, never inside the running
 * API container: that one has no memory to spare, and going over its limit
 * stops the site (docs/ops/two-step-sign-in.md has the command).
 * --on asks staff without a second step to set one up on their next staff
 * page; nobody is locked out. --reset also lets the person set up a new one
 * without the code by email for 24 hours.
 * Everything but the status is a dry run without --write. Prints counts and
 * roles, never names or SteamIDs. API servers follow within 30 seconds.
 */
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import {
	findStaff,
	resetOnServer,
	rolloutStatus,
	switchOff,
	switchOn,
} from "../services/two-step/rollout";

const { values } = parseArgs({
	options: {
		off: { type: "boolean" },
		on: { type: "boolean" },
		reason: { type: "string" },
		reset: { type: "string" },
		write: { type: "boolean" },
	},
});
const write = values.write === true;
const say = (line: string) => console.log(`two-step: ${line}`);

async function printStatus(): Promise<void> {
	const { enforceAt, ownersEnding, staff } = await rolloutStatus();
	if (enforceAt) {
		say(`the rule is on since ${enforceAt.toISOString()}`);
	} else {
		say("the rule is off: nothing is asked of anybody");
	}
	for (const role of ["root", "admin", "mod"]) {
		const people = staff.filter((person) => person.role === role);
		const done = people.filter((person) => person.hasTwoStep).length;
		say(`${role}: ${done} of ${people.length} have a second step`);
	}
	say(`${ownersEnding} owner roles end on a date`);
}

async function on(): Promise<void> {
	if (!write) {
		const { enforceAt, staff } = await rolloutStatus();
		const missing = staff.filter((person) => !person.hasTwoStep).length;
		say(
			enforceAt
				? "would change nothing: the rule is on already"
				: `would switch the rule on now and tell ${missing} people to set it up`
		);
		return;
	}
	const { told } = await switchOn();
	say(`switched on, told ${told}`);
}

async function off(): Promise<void> {
	if (!write) {
		say("would switch the rule off for everyone");
		return;
	}
	say((await switchOff()) ? "switched off" : "was off already");
}

async function reset(steamId: string): Promise<void> {
	const reason = values.reason?.trim();
	if (!reason) {
		throw new Error("--reset needs --reason, it goes in the staff log");
	}
	const person = await findStaff(steamId);
	if (!write) {
		say(
			`would reset one ${person.role} account (second step set up: ${person.hasTwoStep ? "yes" : "no"})`
		);
		return;
	}
	const { sessions } = await resetOnServer(steamId, reason);
	say(`reset one ${person.role} account, ${sessions} sessions signed out`);
}

async function run(): Promise<void> {
	const picked = [values.on, values.off, values.reset !== undefined].filter(
		Boolean
	);
	if (picked.length > 1) {
		throw new Error("Pick one of --on, --off, --reset");
	}
	if (values.on) {
		await on();
	} else if (values.off) {
		await off();
	} else if (values.reset !== undefined) {
		await reset(values.reset);
	}
	await printStatus();
}

say(
	`target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run, nothing is written)"}`
);
await createDb(ENV, {
	appName: "hype-two-step",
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
