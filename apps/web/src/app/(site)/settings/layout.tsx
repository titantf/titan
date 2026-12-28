import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import {
	SettingsDescription,
	SettingsNav,
	SettingsSubNav,
} from "@/components/core/settings-nav";
import { SettingsSearch } from "@/components/core/settings-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { MoreMessages } from "@/i18n/provider";
import { getT, messagesFor } from "@/i18n/server";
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
	const [t, settings, options] = await Promise.all([
		getT(),
		messagesFor("settings"),
		messagesFor("options"),
	]);
	return (
		<PageContainer>
			<MoreMessages messages={{ ...settings, ...options }}>
				{/* The open side menu takes up to 288px of the window: the tabs stand
				    beside the settings by the room there is, else above the title. */}
				<div className="@container/settings">
					<SettingsSubNav />
					<PageHeader
						description={<SettingsDescription />}
						title={t("Settings")}
					/>
					<div className="grid grid-cols-1 gap-6 md:@min-[40rem]/settings:grid-cols-[180px_minmax(0,1fr)]">
						<aside className="sticky top-16 hidden min-w-0 self-start md:@min-[40rem]/settings:block">
							<SettingsNav />
						</aside>
						<div className="min-w-0 space-y-4">
							<SettingsSearch>{children}</SettingsSearch>
						</div>
					</div>
				</div>
			</MoreMessages>
		</PageContainer>
	);
}
