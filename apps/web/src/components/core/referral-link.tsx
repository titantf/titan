"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Share2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";

import { CopyButton } from "./copy-button";

/**
 * The player's invite link (app/(site)/join/[code]) with copy, and the device's share sheet where
 * the browser has one (phones); elsewhere "Share" copies the link.
 */
export function ReferralLink({ code }: { code: string }) {
	const [origin, setOrigin] = useState("");
	useEffect(() => setOrigin(window.location.origin), []);
	const url = `${origin}/join/${code}`;
	const share = async () => {
		if (typeof navigator.share === "function") {
			try {
				await navigator.share({
					text: "Play Team Fortress 2 with me on Titan",
					title: "titan.tf",
					url,
				});
			} catch {
				// The player closed the share sheet: nothing to report.
			}
			return;
		}
		try {
			await navigator.clipboard.writeText(url);
			toast.success("Link copied. Paste it wherever you want to share it.");
		} catch {
			toast.error("Could not copy the link. Select it and copy it by hand.");
		}
	};
	return (
		<div className="flex flex-wrap items-center gap-2">
			<Input
				aria-label="Your invite link"
				className="min-w-0 flex-1 basis-56"
				onFocus={(e) => e.target.select()}
				readOnly
				value={url}
			/>
			<CopyButton
				label="Copy invite link"
				size="icon"
				value={url}
				variant="outline"
			/>
			<Button onClick={share} type="button">
				<Share2Icon />
				Share
			</Button>
		</div>
	);
}
