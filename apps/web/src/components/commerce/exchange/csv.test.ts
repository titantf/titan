/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { LedgerItem } from "@hype/contracts/ledger";

import { csvAmount, csvFileName, csvText, ledgerCsv } from "./csv";
import { formatPlayTime, formatSigned, signTone } from "./ledger-format";

const row = (fields: Partial<LedgerItem>): LedgerItem => ({
	balanceAfter: 1000,
	createdAt: "2026-12-01T10:00:00.000Z",
	currency: "credits",
	delta: 250,
	group: "market",
	href: null,
	id: "a",
	reason: "market.listing.buy",
	text: "Sold Skull Charm on the market",
	...fields,
});

describe("ledgerCsv", () => {
	test("writes a header and one line per entry, credits in dollars", () => {
		const csv = ledgerCsv([
			row({}),
			row({
				balanceAfter: 40,
				currency: "gems",
				delta: -10,
				group: "exchange",
				reason: "exchange.sell",
				text: "Converted gems to credits",
			}),
		]);
		expect(csv.split("\r\n")).toEqual([
			"Date (UTC),Group,Description,Currency,Amount,Balance after,Reason,Link",
			"2026-12-01T10:00:00.000Z,Market,Sold Skull Charm on the market,credits,2.50,10.00,market.listing.buy,",
			"2026-12-01T10:00:00.000Z,Exchange,Converted gems to credits,gems,-10,40,exchange.sell,",
			"",
		]);
	});

	test("XP rows and links to where an entry came from", () => {
		const csv = ledgerCsv(
			[
				row({
					balanceAfter: 2400,
					currency: "xp",
					delta: 150,
					group: "rewards",
					href: "/arcade/farm",
					reason: "farm.harvest",
					text: "Harvested a crop on Titan Farm",
				}),
			],
			"https://titan.tf"
		);
		expect(csv.split("\r\n")[1]).toBe(
			"2026-12-01T10:00:00.000Z,Rewards,Harvested a crop on Titan Farm,xp,150,2400,farm.harvest,https://titan.tf/arcade/farm"
		);
	});

	test("quotes commas and quotes, and defuses cells a spreadsheet would run", () => {
		expect(csvText('Trade with "Hal, the 9th"')).toBe(
			'"Trade with ""Hal, the 9th"""'
		);
		expect(csvText("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
		expect(csvText("+1")).toBe("'+1");
		expect(csvText("@name")).toBe("'@name");
		expect(csvText("-2+3")).toBe("'-2+3");
		expect(csvText("plain")).toBe("plain");
		const csv = ledgerCsv([row({ text: "Trade with =cmd|' /C calc'!A0" })]);
		expect(csv).toContain(",Trade with =cmd|' /C calc'!A0,");
		const evil = ledgerCsv([row({ text: "=1+1" })]);
		expect(evil).toContain(",'=1+1,");
	});

	test("amounts and the file name", () => {
		expect(csvAmount("credits", -1234)).toBe("-12.34");
		expect(csvAmount("luckycoins", 7)).toBe("7");
		expect(csvAmount("xp", 1500)).toBe("1500");
		expect(csvFileName(new Date("2026-12-01T23:59:00Z"))).toBe(
			"titan-ledger-2026-12-01.csv"
		);
		expect(csvFileName(new Date("2026-12-01T23:59:00Z"), "Hal [9th]")).toBe(
			"titan-ledger-hal-9th-2026-12-01.csv"
		);
	});
});

describe("amounts on the exchange pages", () => {
	test("the sign is always written, zero has none", () => {
		expect(formatSigned("credits", 1250)).toBe("+$12.50");
		expect(formatSigned("credits", -1250)).toBe("−$12.50");
		expect(formatSigned("gems", 1200)).toBe("+1,200");
		expect(formatSigned("gems", 0)).toBe("0");
		expect(signTone(5)).toBe("text-success");
		expect(signTone(-5)).toBe("text-destructive");
		expect(signTone(0)).toBe("text-muted-foreground");
	});

	test("play time reads like the referral page says it", () => {
		expect(formatPlayTime(70 * 60)).toBe("1 h 10 min");
		expect(formatPlayTime(2 * 3600)).toBe("2 h");
		expect(formatPlayTime(45 * 60)).toBe("45 min");
		expect(formatPlayTime(0)).toBe("0 min");
		expect(formatPlayTime(-5)).toBe("0 min");
	});
});
