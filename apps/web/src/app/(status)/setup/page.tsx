import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { SetupActions } from "@/components/core/setup-actions";
import { StatusScreen } from "@/components/core/status-screen";
import { getMe } from "@/lib/session";
import { SetupProfile } from "./setup-profile";

export const metadata: Metadata = { title: "Setup" };

export default async function SetupPage() {
	const me = await getMe();
	if (!me) {
		redirect("/login?callbackURL=/setup");
	}
	return (
		<StatusScreen
			content={
				<Suspense>
					<SetupProfile />
				</Suspense>
			}
			description={
				<div className="space-y-3">
					<p>
						We have completely redesigned the website from the ground up, with
						new and awesome features waiting for you to experience them.
					</p>
					<p>
						Set up your new profile right here. You can change it any time, and
						the look of the site too, in your settings.
					</p>
				</div>
			}
			title="Welcome to the new site"
		>
			<SetupActions />
		</StatusScreen>
	);
}
