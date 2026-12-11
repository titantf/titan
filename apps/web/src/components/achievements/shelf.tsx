import type { Route } from "next";
import Link from "next/link";
import type { ProfileView } from "@/components/social/types";
import {
	achievementStates,
	bestCoins,
	COIN_METALS,
	coinCount,
} from "./catalog";
import { AchievementCoin } from "./coin";
import { serviceOf } from "./service";
import { ServicePatch } from "./service-patch";

/**
 * The badge shelf in the profile header: the years-of-service patch, then the
 * player's best coins. It links to the Achievements tab. Renders nothing for
 * a recruit without a single coin.
 */
export function BadgeShelf({
	profile,
	steamId,
}: {
	profile: ProfileView;
	steamId: string;
}) {
	const states = achievementStates(profile);
	const service = serviceOf(profile.enlisted);
	const best = bestCoins(states, 4);
	const coins = coinCount(states);
	if (service.kind === "recruit" && best.length === 0) {
		return null;
	}
	const more = states.filter((s) => s.tier >= 0).length - best.length;
	return (
		<Link
			aria-label={`Badges: ${coins} coins struck. See all achievements`}
			className="ach-shelf"
			href={`/u/${steamId}?tab=achievements` as Route}
			scroll={false}
		>
			<ServicePatch service={service} size="sm" />
			{best.map((s) => (
				<span
					key={s.achievement.id}
					title={`${s.achievement.name}, ${COIN_METALS[s.tier]?.name}`}
				>
					<AchievementCoin
						achievement={s.achievement}
						size="sm"
						tier={s.tier}
					/>
				</span>
			))}
			{more > 0 ? <span className="ach-shelf-more">+{more}</span> : null}
		</Link>
	);
}
