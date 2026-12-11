// server-admin: snapshot sections `roles` / `bans`, the server sections of the
// bootstrap, and the change-stream rev watches that push website edits (role
// grants, staff changes, bans, Titan+ purchases) into the game within ~1 s.
import {
	bansSection,
	commandsSection,
	contentSection,
	rolesSection,
	serverInfoSection,
	sponsorSection,
	versionSection,
	welcomeSection,
} from "@hype/game-contract";

import {
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { loadBans } from "./bans";
import {
	commandsSectionBody,
	contentSectionBody,
	serverSectionBody,
	sponsorSectionBody,
	versionSectionBody,
	welcomeSectionBody,
} from "./reads";
import { loadRoles } from "./roles";

const str = (v: unknown): string | undefined =>
	v === null || v === undefined ? undefined : String(v);

export function registerServerAdminSections(): void {
	registerSnapshotSection(rolesSection.name as "roles", {
		load: ({ profile, steamId, userId }) =>
			loadRoles({ profile, steamId, userId }),
		visibility: "private",
	});
	registerSnapshotSection(bansSection.name as "bans", {
		load: ({ steamId }) => loadBans(steamId),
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
}
