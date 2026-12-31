import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { SetupActions } from "@/components/core/setup-actions";
import { StatusScreen } from "@/components/core/status-screen";
import { SkulletShell } from "@/components/site/skullet-shell";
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
				// The form's skeleton needs the request's CSP nonce (#1424).
				<SkulletShell>
					<Suspense>
						<SetupProfile />
					</Suspense>
				</SkulletShell>
			}
			description={
				<p>
					Set up your profile right here. You can change it any time, and the
					look of the site too, in your settings.
				</p>
			}
			title="Welcome to Titan"
		>
			<SetupActions />
		</StatusScreen>
	);
}
