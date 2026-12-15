"use client";

import { type LegendsMe, legendsMeSchema } from "@hype/contracts/legends-hunt";
import { fullNumber } from "@hype/contracts/number-format";
import { useQuery } from "@tanstack/react-query";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

const LEGENDS_ME_PATH = "/api/legends/me";

/** The viewer's part in the hunt, or null on any failure (401, 404, shape). */
async function fetchLegendsMe(): Promise<LegendsMe | null> {
	try {
		const answer = legendsMeSchema.safeParse(
			await api.get<unknown>(LEGENDS_ME_PATH)
		);
		return answer.success ? answer.data : null;
	} catch {
		return null;
	}
}

/**
 * A signed-in viewer's own damage on one legend: "Your damage: 12,345, rank
 * 4". Asked only while signed in; shows nothing signed out, before the
 * answer, without damage or when the read fails.
 */
export function LegendsHuntYou({ slot }: { slot: number }) {
	const { data: me } = useMe();
	const { data } = useQuery({
		enabled: Boolean(me),
		queryFn: fetchLegendsMe,
		queryKey: ["legends", "me"],
		retry: false,
		staleTime: 30_000,
	});
	const you = data?.legends.find((l) => l.slot === slot);
	if (!(me && you) || you.damage <= 0) {
		return null;
	}
	const rank = you.rank === null ? "" : `, rank ${you.rank}`;
	const lines = [
		`Your damage: ${fullNumber(you.damage)}${rank}.`,
		you.finalBlow ? "You landed the final blow." : "",
		you.bannerEarned ? "Banner earned." : "",
	];
	return <p className="rotl-hunt-you">{lines.filter(Boolean).join(" ")}</p>;
}
