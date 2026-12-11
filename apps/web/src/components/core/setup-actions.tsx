"use client";

import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api-client";

/** Marks onboarding as seen (legacy setup.php `returning = 1`) then navigates. */
export function SetupActions() {
	const router = useRouter();
	const [pending, setPending] = useState(false);
	const go = async (href: Route) => {
		setPending(true);
		try {
			await api.post("/api/core/setup/complete");
		} finally {
			router.push(href);
		}
	};
	return (
		<>
			<Button
				disabled={pending}
				onClick={() => go("/")}
				size="sm"
				variant="ghost"
			>
				Skip
			</Button>
			<Button
				disabled={pending}
				onClick={() => go("/settings/general")}
				size="sm"
			>
				Go to Settings
			</Button>
		</>
	);
}
