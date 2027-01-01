// server-admin: snapshot sections `roles` / `bans`, the server sections of the
// bootstrap, and the change-stream rev watches that push website edits (role
// grants, staff changes, bans, Titan+ purchases) into the game within ~1 s.
import {
	applicationsSection,
	banLiftsSection,
	bansSection,
	commandsSection,
	commsSection,
	contentSection,
	eventHostsSection,
	ipBansSection,
	rolesSection,
	serverInfoSection,
	shadowBanSection,
	sponsorSection,
	versionSection,
	welcomeSection,
} from "@hype/game-contract";

import {
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { banLiftsSectionBody } from "./ban-lifts";
import { loadBans } from "./bans";
import { loadComms } from "./comms";
import { eventHostsSectionBody } from "./event-hosts";
import { ipBansSectionBody } from "./ip-bans";
import {
	applicationsSectionBody,
	commandsSectionBody,
	contentSectionBody,
	serverSectionBody,
	sponsorSectionBody,
	versionSectionBody,
	welcomeSectionBody,
} from "./reads";
import { loadRoles } from "./roles";
import { loadShadowBan } from "./shadow-ban";

const str = (v: unknown): string | undefined =>
	v === null || v === undefined ? undefined : String(v);

export function registerServerAdminSections(): void {
	registerSnapshotSection(rolesSection.name as "roles", {
		load: ({ profile, server, steamId, userId }) =>
			loadRoles({ profile, server, steamId, userId }),
		visibility: "private",
	});
	registerSnapshotSection(bansSection.name as "bans", {
		load: ({ server, steamId }) => loadBans(steamId, new Date(), server),
		visibility: "private",
	});
	registerSnapshotSection(shadowBanSection.name as "shadowBan", {
		load: ({ server, steamId }) => loadShadowBan(steamId, new Date(), server),
		visibility: "private",
	});
	registerSnapshotSection(commsSection.name as "comms", {
		load: ({ server, steamId }) => loadComms(steamId, new Date(), server),
		visibility: "private",
	});

	registerServerSection(serverInfoSection.name, {
		load: ({ server }) => serverSectionBody(server),
	});
	registerServerSection(versionSection.name, {
		load: () => versionSectionBody(),
	});
	registerServerSection(sponsorSection.name, {
		load: ({ server }) => sponsorSectionBody(server),
	});
	registerServerSection(welcomeSection.name, {
		load: () => welcomeSectionBody(),
	});
	registerServerSection(commandsSection.name, {
		load: () => commandsSectionBody(),
	});
	registerServerSection(contentSection.name, {
		load: () => contentSectionBody(),
	});
	registerServerSection(applicationsSection.name, {
		load: () => applicationsSectionBody(),
	});
	registerServerSection(ipBansSection.name, {
		load: ({ server }) => ipBansSectionBody(server),
	});
	registerServerSection(banLiftsSection.name, {
		load: ({ server }) => banLiftsSectionBody(server),
	});
	// Event host over the head while the host's event runs here (#836).
	registerServerSection(eventHostsSection.name, {
		load: ({ server }) => eventHostsSectionBody(server),
	});

	// Website edits reach connected players without waiting for the 10 min revalidation.
	registerRevWatch({
		collection: "role_grants",
		keyOf: (doc) => ({ steamId: str(doc.steamId) }),
		sections: ["roles"],
	});
	registerRevWatch({
		collection: "user",
		fields: ["role", "banned", "banExpires", "banReason"],
		keyOf: (doc) => ({ steamId: str(doc.steamId), userId: str(doc._id) }),
		sections: ["roles", "bans"],
	});
	registerRevWatch({
		collection: "profiles",
		fields: ["plusUntil"],
		keyOf: (doc) => ({ steamId: str(doc.steamId) }),
		sections: ["roles"],
	});
	registerRevWatch({
		collection: "bans",
		keyOf: (doc) => ({ steamId: str(doc.steamId) }),
		sections: ["bans"],
	});
	registerRevWatch({
		collection: "shadow_bans",
		keyOf: (doc) => ({ steamId: str(doc.steamId) }),
		sections: ["shadowBan"],
	});
}
