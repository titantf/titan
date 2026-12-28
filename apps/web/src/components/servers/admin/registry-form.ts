import { playerAlertNumber } from "@hype/contracts/servers-limits";

import type { RegistryServer } from "./registry-list";

/** The form of a new server. */
export const EMPTY_SERVER = {
	address: "",
	alias: "",
	countryId: "",
	enabled: true,
	featured: false,
	flagId: "",
	host: "",
	locked: false,
	nodeId: "",
	pingUrl: "",
	playerAlertAbove: "",
	region: "SEA",
	tags: "",
};
export type ServerForm = typeof EMPTY_SERVER;

/** A server's settings as the form shows them. */
export const formOf = (s: RegistryServer): ServerForm => ({
	address: s.address,
	alias: s.alias,
	countryId: s.countryId,
	enabled: s.enabled,
	featured: s.featured,
	flagId: s.flagId,
	host: s.host,
	locked: s.locked,
	nodeId: s.nodeId,
	pingUrl: s.pingUrl,
	playerAlertAbove: `${s.playerAlertAbove ?? ""}`,
	region: s.region,
	tags: s.tags.join(", "),
});

/** The form as the API takes it. */
export const bodyOf = (form: ServerForm) => ({
	...form,
	playerAlertAbove: playerAlertNumber(form.playerAlertAbove),
	tags: form.tags
		.split(",")
		.map((t) => t.trim())
		.filter(Boolean),
});

/**
 * What an edit sends: only the fields that differ from the row the form
 * started from, and that row's version. The API then refuses it when somebody
 * changed the server in the meantime. Null when nothing was changed.
 */
export function editOf(
	from: RegistryServer,
	form: ServerForm
): Record<string, unknown> | null {
	const before: Record<string, unknown> = bodyOf(formOf(from));
	const changed = Object.entries(bodyOf(form)).filter(
		([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])
	);
	if (changed.length === 0) {
		return null;
	}
	return {
		...Object.fromEntries(changed),
		...(from.updatedAt ? { version: from.updatedAt } : {}),
	};
}
