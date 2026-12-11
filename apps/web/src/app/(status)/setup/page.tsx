import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SetupActions } from "@/components/core/setup-actions";
import { StatusScreen } from "@/components/core/status-screen";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Setup" };

export default async function SetupPage() {
	const me = await getMe();
	if (!me) {
		redirect("/login?callbackURL=/setup");
	}
	return (
		<StatusScreen
			description={
				<div className="space-y-3">
					<p>
						We have completely redesigned the website from the ground up, with
						new and awesome features waiting for you to experience them.
					</p>
					<p>
						Most important of all is the design overhaul, and you can customise
						the look and feel to your liking. Why not take a look? You can also
						set up your new profile while you are there.
					</p>
				</div>
			}
			title="Welcome to the new site"
		>
			<SetupActions />
		</StatusScreen>
	);
}
