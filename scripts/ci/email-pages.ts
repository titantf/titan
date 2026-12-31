/**
 * Writes every email, filled with the made-up sample data, to <MAIL_OUT> as
 * <kind>.html, with its subject and preview line in subjects.txt. MAIL_KINDS
 * names some of them, split by spaces. Sends nothing. Run from apps/server by
 * .github/workflows/email-shots.yml.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
	EMAIL_KINDS,
	renderEmail,
} from "../../apps/server/src/services/email/templates";
import {
	SAMPLE_CONTEXT,
	SAMPLE_DATA,
} from "../../apps/server/src/services/email/templates/samples";

const out = process.env.MAIL_OUT ?? "mail";
const wanted = (process.env.MAIL_KINDS ?? "").split(" ").filter(Boolean);
const unknown = wanted.filter((kind) => !EMAIL_KINDS.some((k) => k === kind));
if (unknown.length > 0) {
	console.error(
		`No such email: ${unknown.join(", ")}. Known: ${EMAIL_KINDS.join(", ")}`
	);
	process.exit(64);
}

mkdirSync(out, { recursive: true });
const subjects: string[] = [];
for (const kind of EMAIL_KINDS) {
	if (wanted.length > 0 && !wanted.includes(kind)) {
		continue;
	}
	const mail = renderEmail(kind, SAMPLE_DATA[kind], SAMPLE_CONTEXT);
	writeFileSync(join(out, `${kind}.html`), mail.html);
	subjects.push(`${kind}\t${mail.subject}`);
}
writeFileSync(join(out, "subjects.txt"), `${subjects.join("\n")}\n`);
console.log(subjects.join("\n"));
