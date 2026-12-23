"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2Icon } from "lucide-react";

import {
	useLinkAccount,
	useLinkErrorToast,
} from "@/components/core/link-account";
import { errorMessage } from "@/components/core/use-settings";
import { DiscordIcon } from "@/components/site/brand-icons";
import { api } from "@/lib/api-client";
import { EXTERNAL_LINKS } from "@/lib/legacy-redirects";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";

import { type PlusDiscord, plusDiscordLine } from "./plus-discord-line";

const KEY = ["commerce", "plus", "discord"] as const;

/**
 * The Titan+ Discord row (#964): sign in, link Discord, or the linked name and
 * whether the bot gave the Titan+ role. Read fresh on every visit (also after
 * Back/Forward), never assumed. `returnTo` is where linking comes back to,
 * also when it failed.
 */
export function PlusDiscordRow({
	className,
	returnTo,
	signedIn,
}: {
	className?: string;
	returnTo: string;
	signedIn: boolean;
}) {
	const queryClient = useQueryClient();
	const { data } = useQuery({
		enabled: signedIn,
		queryFn: () => api.get<PlusDiscord>("/api/commerce/plus/discord"),
		queryKey: KEY,
		refetchOnMount: "always",
	});
	const link = useLinkAccount("discord", returnTo);
	useLinkErrorToast();
	const check = useMutation({
		mutationFn: () => api.post("/api/commerce/plus/discord/check"),
		onError: (failure) => toast.error(errorMessage(failure)),
		onSuccess: async () => {
			toast.success("The bot checks your Discord roles in a minute or two.");
			await queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	const line = plusDiscordLine(signedIn, data ?? null);
	if (!line) {
		return null;
	}
	return (
		<div
			className={`flex flex-wrap items-center gap-3 rounded-lg bg-tint p-4 text-sm ${className ?? ""}`}
			data-testid="plus-discord"
		>
			<DiscordIcon className="size-5 shrink-0" />
			<div className="min-w-0 flex-1">
				{line.name ? <p className="font-medium">{line.name}</p> : null}
				<p
					className={
						line.done
							? "inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400"
							: "text-muted-foreground"
					}
				>
					{line.done ? <CheckCircle2Icon className="size-4" /> : null}
					{line.text}
				</p>
			</div>
			{line.actions.length > 0 ? (
				<div className="flex flex-wrap gap-2">
					{line.actions.includes("sign-in") ? (
						<Button
							nativeButton={false}
							render={<a href={steamSignInUrl(returnTo)} />}
							size="sm"
							variant="outline"
						>
							Sign in
						</Button>
					) : null}
					{line.actions.includes("link") ? (
						<Button
							disabled={link.isPending}
							onClick={() => link.mutate()}
							size="sm"
						>
							Link Discord
						</Button>
					) : null}
					{line.actions.includes("join") ? (
						<Button
							nativeButton={false}
							render={
								<a
									href={EXTERNAL_LINKS.discord}
									rel="noreferrer"
									target="_blank"
								/>
							}
							size="sm"
						>
							Join the server
						</Button>
					) : null}
					{line.actions.includes("check") ? (
						<Button
							disabled={check.isPending}
							onClick={() => check.mutate()}
							size="sm"
							variant="outline"
						>
							Check again
						</Button>
					) : null}
				</div>
			) : null}
		</div>
	);
}
