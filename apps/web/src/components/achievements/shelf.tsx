import {
	type FeaturedBadgeKind,
	parseFeaturedBadge,
} from "@hype/contracts/featured-badges";
import { FeaturedBadgesEdit } from "@/components/social/featured-badges-edit";
import type { StaffLevels } from "@/components/social/profile-medals-staff";
import { ProfileTabLink } from "@/components/social/profile-tab-link";
import type { ProfileView } from "@/components/social/types";
import {
	type AchievementState,
	achievementStates,
	bestCoins,
	COIN_METALS,
	coinCount,
} from "./catalog";
import { AchievementCoin } from "./coin";
import { serviceOf } from "./service";
import { ServicePatch } from "./service-patch";
import { ShelfLevel, ShelfMedal } from "./shelf-badge-lazy";
import { ShelfCoin } from "./shelf-coin";
import "@/achievements.css";

/** The coins of the automatic row. */
const AUTO_COINS = 4;

interface ShelfPick {
	key: string;
	kind: FeaturedBadgeKind;
	/** The achievement of a coin. */
	state?: AchievementState;
}

/** What the row shows: the player's choice in order, or their best coins. */
function shelfPicks(
	struck: AchievementState[],
	saved: readonly string[]
): ShelfPick[] {
	if (saved.length === 0) {
		return bestCoins(struck, AUTO_COINS).map((state) => ({
			key: state.achievement.id,
			kind: "coin",
			state,
		}));
	}
	return saved.flatMap((id): ShelfPick[] => {
		const pick = parseFeaturedBadge(id);
		if (pick?.kind !== "coin") {
			return pick ? [pick] : [];
		}
		const state = struck.find((s) => s.achievement.id === pick.key);
		return state ? [{ ...pick, state }] : [];
	});
}

/**
 * The badge shelf in the profile header: the years-of-service patch, then the
 * medals, level badges and coins the player picked (#1430), or their best
 * coins. Each opens the badge window; the patch and the count link to the
 * Achievements tab. On your own profile a button opens the picker. Renders
 * nothing for a recruit with nothing to show.
 */
export function BadgeShelf({
	levels = {},
	profile,
	steamId,
}: {
	/** The player's team and role levels. */
	levels?: StaffLevels;
	profile: ProfileView;
	steamId: string;
}) {
	const { user } = profile;
	const states = achievementStates(profile);
	const struck = states.filter((s) => s.tier >= 0);
	const service = serviceOf(profile.enlisted);
	const saved = profile.featuredBadges ?? [];
	const picks = shelfPicks(struck, saved);
	const bare = service.kind === "recruit" && picks.length === 0;
	if (bare && !profile.isOwner) {
		return null;
	}
	const more = struck.length - picks.filter((p) => p.state).length;
	const who = profile.isOwner ? "You" : user.name;
	const tiles = picks.map(({ key, kind, state }) => {
		if (state) {
			const { achievement, tier, value } = state;
			return (
				<ShelfCoin
					id={key}
					key={key}
					tier={tier}
					title={`${achievement.name}, ${COIN_METALS[tier]?.name}`}
					value={value}
					who={who}
				>
					<AchievementCoin achievement={achievement} size="sm" tier={tier} />
				</ShelfCoin>
			);
		}
		return kind === "level" ? (
			<ShelfLevel key={key} kind={key} levels={levels} who={who} />
		) : (
			<ShelfMedal
				career={user.level}
				id={key}
				key={key}
				rebirths={user.rebirths}
				steamId={steamId}
				who={who}
			/>
		);
	});
	// The count stays beside the last badge, never alone on a second line.
	const last = more > 0 ? tiles.pop() : null;
	return (
		<div className="flex items-center gap-2">
			{bare ? null : (
				<div className="ach-shelf">
					{service.kind === "recruit" ? null : (
						<ProfileTabLink
							aria-label={`Badges: ${coinCount(states)} coins struck. See all achievements`}
							className="ach-shelf-item"
							scroll={false}
							steamId={steamId}
							tab="achievements"
						>
							<ServicePatch service={service} size="sm" />
						</ProfileTabLink>
					)}
					{tiles}
					{more > 0 ? (
						<span className="inline-flex items-center gap-1.5">
							{last}
							<ProfileTabLink
								aria-label={`${more} more. See all achievements`}
								className="ach-shelf-more"
								scroll={false}
								steamId={steamId}
								tab="achievements"
							>
								+{more}
							</ProfileTabLink>
						</span>
					) : null}
				</div>
			)}
			{profile.isOwner ? (
				<FeaturedBadgesEdit
					bare={bare}
					coins={struck.map((s) => ({ id: s.achievement.id, tier: s.tier }))}
					key={steamId}
					levels={levels}
					saved={saved}
					steamId={steamId}
				/>
			) : null}
		</div>
	);
}
