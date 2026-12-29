// What the pages of the `!invite` menu share (./referral.ts, ./referral-invited.ts).
import { REFERRAL_RULES } from "../../core/referral-rules";
import { hoursOf, stripGameMarkup } from "../players-chat/util";
import type { MenuRow, MenuScreen } from "./types";

export const gems = (amount: number) =>
	`${amount.toLocaleString("en-US")} gems`;

/** What the new player has to reach before both sides are paid. */
export const BAR = `level ${REFERRAL_RULES.minLevel} and ${hoursOf(REFERRAL_RULES.minPlaySeconds)} h of play`;

export const shownName = (name: string | null | undefined) =>
	stripGameMarkup(name ?? "") || "A player";

export const pageOf = (
	name: string,
	text: string[],
	rows: MenuRow[] = []
): MenuScreen => ({
	rows,
	site: "/referrals",
	text,
	title: name ? `Referrals -> ${name}` : "Referrals",
});
