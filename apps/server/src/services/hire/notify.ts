// Notifications of player hire. The copy is built by a pure function and
// written inside the caller's transaction.
import { HIRE_END_TEXT, type HireEnd } from "@hype/contracts/hire-rules";
import { ProfileModel } from "@hype/db";

import { notify } from "../core/notifications";
import { debtPaidText } from "../tradebot/collect-debt";
import { gemsText } from "./money";
import type { Id, Session } from "./types";

export type HireNews =
	| {
			/** What the reader would be. */
			as: "hirer" | "target";
			kind: "asked";
			minutes: number;
			total: number;
	  }
	| { kind: "accepted" }
	| { kind: "declined" }
	| {
			as: "hirer" | "target";
			/** How many of the hirer's gems paid what they still owed. */
			debtPaid?: number;
			gems: number;
			kind: "ended";
			minutes: number;
			why: HireEnd;
	  };

const minutesText = (n: number) => `${n} minute${n === 1 ? "" : "s"}`;

/** Title and message for the player who reads it; `other` is the other one. */
export function hireCopy(
	other: string,
	news: HireNews
): { message: string; title: string } {
	switch (news.kind) {
		case "asked":
			return {
				message:
					news.as === "target"
						? `${other} wants to hire you as a target for ${minutesText(news.minutes)}, ${gemsText(news.total)} in total. You have 2 minutes to answer.`
						: `${other} wants to stand as your target for ${minutesText(news.minutes)}, ${gemsText(news.total)} in total. You have 2 minutes to answer.`,
				title: "Someone answered your offer",
			};
		case "accepted":
			return {
				message: `${other} said yes. Titan holds the gems. The clock starts when you are both on the Idle server on opposite teams.`,
				title: "Your job is on",
			};
		case "declined":
			return {
				message: `${other} said no. No gems were taken.`,
				title: "Not this time",
			};
		default: {
			const money =
				news.as === "target"
					? `You were paid ${gemsText(news.gems)}.`
					: `${gemsText(news.gems)} came back to you.${debtPaidText(news.debtPaid ?? 0)}`;
			return {
				message: `${HIRE_END_TEXT[news.why]} Your job with ${other} ran for ${minutesText(news.minutes)}. ${money}`,
				title: "Your job has ended",
			};
		}
	}
}

/** Tell `recipientId` what happened with their job with `other`. */
export async function notifyHire(
	jobId: Id,
	people: { other: Id; recipient: Id },
	news: HireNews,
	session: Session
): Promise<void> {
	const other = await ProfileModel.findOne(
		{ userId: people.other },
		{ name: 1 }
	)
		.session(session)
		.lean<{ name?: string } | null>();
	await notify(
		{
			category: "market",
			href: "/hire",
			...hireCopy(other?.name || "The other player", news),
			payload: { hireJobId: String(jobId) },
			recipientId: people.recipient,
			senderId: people.other,
			type: `hire.${news.kind}`,
		},
		session
	);
}
