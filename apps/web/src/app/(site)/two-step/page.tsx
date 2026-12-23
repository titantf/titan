import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";

import {
	ACTION_PATH,
	SETUP_PATH,
} from "@/components/security/two-step/destination";
import { SessionCheck } from "@/components/security/two-step/session-check";
import {
	TwoStepDone,
	TwoStepSetupPage,
} from "@/components/security/two-step/setup-page";
import { PageContainer } from "@/components/site/page-header";
import { ADMIN_HOME, adminPathOf } from "@/lib/admin-path";
import { NOINDEX } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { ...NOINDEX, title: "Two-step sign-in" };

type Search = Record<"for" | "next", string | string[] | undefined>;

/** The page to go on to; null when the address names none. */
function askedFor(search: Search): string | null {
	if (search.for === "action") {
		return ACTION_PATH;
	}
	return search.next === undefined ? null : adminPathOf(search.next);
}

/**
 * Where a staff page or a staff button sends a staff member whose session has
 * not passed the second step yet (#484): the setup, or the check. The link in
 * the setup email opens it without a query.
 */
export default async function TwoStepPage({
	searchParams,
}: {
	searchParams: Promise<Search>;
}) {
	const asked = askedFor(await searchParams);
	const me = await getMe();
	if (!me) {
		redirect(`/login?callbackURL=${encodeURIComponent(asked ?? SETUP_PATH)}`);
	}
	if (!me.twoStep) {
		redirect("/");
	}
	const { enforceAt, state } = me.twoStep;
	if (state === "confirm") {
		return (
			<PageContainer>
				<SessionCheck next={asked ?? ADMIN_HOME} />
			</PageContainer>
		);
	}
	// Before staff need a second step, the email's link still leads here.
	if (state === "setup" || (asked === null && enforceAt === null)) {
		return (
			<PageContainer>
				<TwoStepSetupPage accountName={me.user.name} destination={asked} />
			</PageContainer>
		);
	}
	if (asked === ACTION_PATH) {
		return (
			<PageContainer>
				<TwoStepDone />
			</PageContainer>
		);
	}
	redirect((asked ?? ADMIN_HOME) as Route);
}
