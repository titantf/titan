"use client";

import { Button } from "@hype/ui/components/button";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { PlugIcon } from "lucide-react";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { announceJoin } from "@/components/servers/announce-join";
import { toast } from "@/lib/toast";

/** steam://connect + "Joining.." toast (legacy swal). */
export function ConnectButton({
	href,
	label,
	size = "icon-xs",
	text = "Connect",
}: {
	href: string;
	label: string;
	size?: "icon-xs" | "sm";
	/** The word on the button when `size` is "sm". */
	text?: string;
}) {
	// With a word on the button the name starts with that word (WCAG 2.5.3
	// label in name): "Join, titan.tf HK | x1000".
	const name = size === "sm" ? `${text}, ${label}` : `Connect to ${label}`;
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						aria-label={name}
						nativeButton={false}
						onClick={announceJoin}
						render={<a href={href} />}
						size={size}
					/>
				}
			>
				<PlugIcon />
				{size === "sm" ? text : null}
			</TooltipTrigger>
			<TooltipContent>Connect to {label}</TooltipContent>
		</Tooltip>
	);
}

export function CopyAddressButton({ address }: { address: string }) {
	const { copied, copy } = useCopied();
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						aria-label={copied ? "Copied" : "Copy IP address"}
						onClick={async () => {
							if (await copy(address)) {
								toast.success("Copied", { description: address });
							} else {
								toast.error("Could not copy to the clipboard");
							}
						}}
						size="icon-xs"
						variant="outline"
					/>
				}
			>
				<CopyCheckIcon copied={copied} />
			</TooltipTrigger>
			<TooltipContent>
				{copied ? "Copied" : "Copy IP address to clipboard"}
			</TooltipContent>
		</Tooltip>
	);
}
