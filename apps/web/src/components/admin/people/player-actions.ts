// What staff may do to a player on their staff page (#1702). Pure (bun-tested
// in player-actions.test.ts); the server checks each action again.
import { hasRole, outranks } from "@hype/auth/role-rank";
import type { AdminUserDetail, StaffMeta } from "@hype/contracts/admin";

import { plusState } from "./people-format";

export type PlayerAction =
	| "balance"
	| "ban"
	| "end-plus"
	| "grant-plus"
	| "move"
	| "role"
	| "season"
	| "sign-out"
	| "unban";

export interface Viewer {
	id: string;
	role: string;
}

type Player = Pick<
	AdminUserDetail,
	"accountMove" | "profile" | "serverBan" | "staff" | "user"
>;

/** Same rule as the API: never yourself, only below your own role (an owner: anyone). */
export const canModerate = (
	{ user }: { user: Pick<Player["user"], "id" | "role"> },
	viewer: Viewer
) =>
	viewer.id !== user.id &&
	(hasRole(viewer.role, "root") || outranks(viewer.role, user.role));

/** What an admin may do with the player's Titan+ (staff have it by role). */
function plusActions(player: Player): PlayerAction[] {
	if (!player.profile || hasRole(player.user.role, "mod")) {
		return [];
	}
	switch (plusState(player.profile).kind) {
		case "active":
			return ["grant-plus", "end-plus"];
		case "lifetime":
			return ["end-plus"];
		case "staff":
			return [];
		default:
			return ["grant-plus"];
	}
}

/** The role a player has now, as the role window starts from it. */
export function roleDialogCurrent({
	staff,
	user,
}: Pick<Player, "staff" | "user">): StaffMeta | null {
	if (staff) {
		return staff;
	}
	return user.role === "user"
		? null
		: {
				expiresAt: null,
				flags: "",
				nickname: "",
				role: user.role,
				servers: ["*"],
			};
}

/** Everything this viewer may do to this player, in the order of the menu. */
export function playerActions(player: Player, viewer: Viewer): PlayerAction[] {
	const { user } = player;
	// Left behind by a move (#246): the player is on the other account.
	if (player.accountMove?.locked) {
		return [];
	}
	const admin = hasRole(viewer.role, "admin");
	const root = hasRole(viewer.role, "root");
	const moderate = canModerate(player, viewer);
	const allowed: PlayerAction[] = [];
	if (admin) {
		allowed.push(...plusActions(player));
	}
	if (admin) {
		// An admin adjusts reward tickets, a root admin every balance.
		allowed.push("balance");
	}
	if (root && viewer.id !== user.id) {
		allowed.push("role");
	}
	if (admin) {
		allowed.push("season");
	}
	if (moderate && admin) {
		allowed.push("sign-out");
	}
	// Unban lifts every ban. Ban stays while there is something to add: a
	// game-only ban (chosen servers) can be widened to every server, a timed one
	// (in game: 7 days at most) made longer or permanent. The longest counts.
	if (moderate && (user.banned || player.serverBan)) {
		allowed.push("unban");
	}
	if (moderate && !(user.banned && user.banExpires === null)) {
		allowed.push("ban");
	}
	// Staff have to lose their role first, a banned player their ban.
	const clear = user.role === "user" && !(user.banned || player.serverBan);
	if (root && moderate && clear) {
		allowed.push("move");
	}
	return allowed;
}
