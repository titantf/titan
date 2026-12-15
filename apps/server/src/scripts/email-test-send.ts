/**
 * Staff test send: every email kind (or the ones named with --kind), with the
 * made-up sample data, straight to one address through useSend. Writes no
 * outbox row and needs no verified address; subjects start with "[Test]".
 *   docker exec <server> env-from-files bun dist/email-test-send.mjs \
 *     --to someone@titan.tf [--user <userId>] [--kind receipt,news]
 * --user: render that player's name and real unsubscribe links, and the
 * birthday email with their real avatar, join date and stats (this year's hat
 * name; the test send does not give the hat).
 */
import { parseArgs } from "node:util";

import { birthdayHatName } from "@hype/contracts/flair-birthday";
import { createDb, mongoose, ProfileModel } from "@hype/db";

import { ENV } from "../env.server";
import { absoluteSiteUrl } from "../lib/site";
import {
	BIRTHDAY_DATA_PROJECTION,
	birthdayEmailData,
	type Candidate,
} from "../services/email/birthdays";
import { emailSendConfig } from "../services/email/config";
import { isEmailAddress, unsubscribeUrls } from "../services/email/outbox";
import { EMAIL_KINDS, renderEmail } from "../services/email/templates";
import { EMAIL_SETTINGS_PATH } from "../services/email/templates/layout";
import {
	SAMPLE_CONTEXT,
	SAMPLE_DATA,
} from "../services/email/templates/samples";
import { KIND_CATEGORY } from "../services/email/types";
import { sendWithUseSend } from "../services/email/usesend";

const { values } = parseArgs({
	options: {
		kind: { type: "string" },
		to: { type: "string" },
		user: { type: "string" },
	},
});

const to = (values.to ?? "").trim().toLowerCase();
if (!isEmailAddress(to)) {
	console.error("email-test-send: --to <address> is required");
	process.exit(64);
}
const config = emailSendConfig();
if (!config) {
	console.error(
		"email-test-send: USESEND_URL, USESEND_API_KEY and EMAIL_FROM must be set"
	);
	process.exit(78);
}
const wanted = values.kind?.split(",").map((k) => k.trim());
const kinds = EMAIL_KINDS.filter((k) => !wanted || wanted.includes(k));
const userId =
	values.user && /^[a-f0-9]{24}$/i.test(values.user) ? values.user : null;

let { name } = SAMPLE_CONTEXT;
const data: Record<string, Record<string, unknown>> = { ...SAMPLE_DATA };
if (userId) {
	await createDb(ENV, {
		appName: "hype-email-test-send",
		autoCreate: false,
		autoIndex: false,
	});
	const profile = await ProfileModel.findOne({ userId })
		.select({ ...BIRTHDAY_DATA_PROJECTION, name: 1 })
		.lean<Candidate & { name?: string }>();
	name = profile?.name || name;
	const now = new Date();
	const year = now.getUTCFullYear();
	const hatName = birthdayHatName(year);
	if (profile && hatName) {
		data.birthday = {
			...(await birthdayEmailData(profile, { hatName, now, year })),
		};
	}
	await mongoose.disconnect();
}

const stamp = Date.now();
let failed = 0;
for (const kind of kinds) {
	const category = KIND_CATEGORY[kind];
	// Without --user the footer links to the settings page (no token).
	const links =
		category === "required" || !userId
			? null
			: unsubscribeUrls(userId, category);
	const mail = renderEmail(kind, data[kind] ?? {}, {
		locale: "en",
		name,
		unsubscribeUrl:
			category === "required"
				? null
				: (links?.page ?? absoluteSiteUrl(EMAIL_SETTINGS_PATH)),
	});
	// biome-ignore lint/performance/noAwaitInLoops: one mail at a time, in order
	const result = await sendWithUseSend(config, {
		headers: links
			? {
					"List-Unsubscribe": `<${links.oneClick}>`,
					"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
				}
			: {},
		html: mail.html,
		idempotencyKey: `test-send:${kind}:${stamp}`,
		subject: `[Test] ${mail.subject}`,
		text: mail.text,
		to,
	});
	if (result.ok) {
		console.log(`sent ${kind} (${result.providerId})`);
	} else {
		failed += 1;
		console.error(`FAILED ${kind}: ${result.error}`);
	}
}
console.log(
	`email-test-send: ${kinds.length - failed}/${kinds.length} sent to ${to}`
);
process.exit(failed > 0 ? 1 : 0);
