/**
 * The ban screen (#835): in place of the whole launcher while the titan.tf
 * account is banned. It can only be appealed (on titan.tf) or signed out of;
 * lib/ban-watch.ts takes the screen away once the ban is lifted.
 */
import { Button } from "@hype/ui/components/button";
import { ExternalLinkIcon, GavelIcon, LogOutIcon } from "lucide-react";

import { type AccountBan, banExpiry } from "../lib/ban";
import { keys, useCommand } from "../lib/queries";
import { formatDateTime, useTimeZone } from "../lib/time";

export function BanScreen({ ban }: { ban: AccountBan }) {
	const zone = useTimeZone();
	const openSite = useCommand("open_site");
	const signOut = useCommand("sign_out", [keys.account]);

	return (
		<div className="flex min-h-0 flex-1 overflow-y-auto p-6 pt-12">
			<section
				aria-labelledby="ban-title"
				className="m-auto w-full max-w-[440px] space-y-5 rounded-3xl bg-card p-7"
			>
				<span
					aria-hidden="true"
					className="grid size-12 place-items-center rounded-2xl bg-destructive/10 text-destructive [&_svg]:size-6"
				>
					<GavelIcon />
				</span>
				<div className="space-y-2">
					<h1
						className="font-display font-extrabold text-2xl uppercase leading-tight tracking-tight"
						id="ban-title"
					>
						You are banned from Titan
					</h1>
					<p className="selectable break-words text-[15px] leading-snug">
						{ban.reason}
					</p>
				</div>
				<dl className="space-y-1 text-sm">
					<div className="flex gap-2">
						<dt className="text-muted-foreground">Length</dt>
						<dd className="font-medium text-destructive">
							{banExpiry(ban, (iso) => formatDateTime(iso, zone))}
						</dd>
					</div>
					<div className="flex gap-2">
						<dt className="text-muted-foreground">Ban ID</dt>
						<dd className="selectable break-all font-mono">{ban.id}</dd>
					</div>
				</dl>
				<p className="text-muted-foreground text-sm leading-snug">
					While the ban lasts, your account can't use titan.tf or the launcher.
					Only false bans can be appealed. Staff answer your appeal on titan.tf,
					and you can reply to them there.
				</p>
				<div className="flex flex-wrap gap-2">
					<Button
						className="h-11 flex-1 rounded-full"
						disabled={openSite.isPending}
						onClick={() => openSite.mutate({ path: "/banned#appeal" })}
					>
						<ExternalLinkIcon data-icon="inline-start" />
						Appeal on titan.tf
					</Button>
					<Button
						className="h-11 rounded-full px-5"
						disabled={signOut.isPending}
						onClick={() => signOut.mutate(undefined)}
						variant="secondary"
					>
						<LogOutIcon data-icon="inline-start" />
						Sign out
					</Button>
				</div>
			</section>
		</div>
	);
}
