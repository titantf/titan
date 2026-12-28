/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { SubmissionRow } from "@hype/contracts/support";
import { renderToStaticMarkup } from "react-dom/server";

import { SubmissionTable } from "./submission-table";

const TICKET_LINK = /<a [^>]*href="\/tickets\/7"[^>]*>Bug Report</;
const PHONE_DATE = /<time class="[^"]*sm:hidden"[^>]*>Dec 18, 2026</;

const REPORT: SubmissionRow = {
	createdAt: "2026-12-18T12:00:00.000Z",
	id: "a",
	status: 0,
	statusLabel: "Closed",
	ticketNumber: 7,
	type: "Bug Report",
};

const page = (item: SubmissionRow) =>
	renderToStaticMarkup(<SubmissionTable empty="No reports." items={[item]} />);

describe("a player's own reports and applications", () => {
	test("the words open the ticket, not only its small number", () => {
		expect(page(REPORT)).toMatch(TICKET_LINK);
	});

	test("the date shows on a phone too", () => {
		expect(page(REPORT)).toMatch(PHONE_DATE);
	});

	test("a row without a ticket has no link", () => {
		const text = page({ ...REPORT, ticketNumber: null });
		expect(text).toContain("Bug Report");
		expect(text).not.toContain("<a ");
	});
});
