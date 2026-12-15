import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import {
	SettingsDescription,
	SettingsNav,
	SettingsSubNav,
} from "@/components/core/settings-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { getMe } from "@/lib/session";
import { settingsReturnPath } from "@/lib/settings-return";

export default async function SettingsLayout({
	children,
}: {
	children: ReactNode;
}) {
	const me = await getMe();
	if (!me) {
		// Back to the settings page that was asked for (set by proxy.ts), e.g.
		// Connections from the Discord bot's "Link my accounts" button.
		const back = settingsReturnPath((await headers()).get("x-request-path"));
		redirect(`/login?callbackURL=${encodeURIComponent(back)}`);
	}
	return (
		<PageContainer>
			<SettingsSubNav />
			<PageHeader description={<SettingsDescription />} title="Settings" />
			<div className="grid grid-cols-1 gap-6 md:grid-cols-[180px_minmax(0,1fr)]">
				<aside className="hidden min-w-0 md:sticky md:top-16 md:block md:self-start">
					<SettingsNav />
				</aside>
				<div className="min-w-0 space-y-4">{children}</div>
			</div>
		</PageContainer>
	);
}
