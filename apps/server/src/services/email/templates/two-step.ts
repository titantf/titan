// The one-time code a staff account needs for its first second step (#484,
// services/two-step/setup-email.ts). The code rides in the fragment of the
// link, so it is in no server log, and the page waits for a click: a mail
// scanner that opens the link uses nothing up.
import { z } from "zod";

import { button, note, paragraph, renderLayout, statTable } from "./layout";
import { parseData, type Template } from "./registry";

export const twoStepSetupData = z.object({
	code: z.string().regex(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/),
	expiresInMinutes: z.number().int().min(1).max(60).default(15),
});

export const twoStepSetup: Template = (data, ctx) => {
	const d = parseData("two-step-setup", twoStepSetupData, data);
	return renderLayout({
		blocks: [
			paragraph(
				"Someone signed in to your Titan staff account is setting up two-step sign-in. If it is you, open the link in the same browser, or type the code on the page that asks for it."
			),
			button("Continue the setup", `/two-step#code=${d.code}`),
			statTable([{ label: "Code", value: d.code }]),
			note(
				`It works once, for ${d.expiresInMinutes} minutes, only on the device that asked. Not you? Do not share the code, change your Steam password and tell an owner.`
			),
		],
		ctx,
		kicker: { label: "Two-step sign-in", tone: "blue" },
		preheader: `Your one-time setup code. It works for ${d.expiresInMinutes} minutes.`,
		reason: null,
		subject: "Your two-step sign-in setup code",
		// A hyphen no line ends at: on a phone the title broke as "SIGN-" and "IN".
		title: "Set up two-step sign\u2011in",
	});
};
