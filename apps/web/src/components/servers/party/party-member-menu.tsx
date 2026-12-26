"use client";

import { CrownIcon, UserIcon, UserMinusIcon } from "lucide-react";
import type { ComponentProps, ReactElement } from "react";

import { ActionMenu } from "@/components/core/action-menu";

import { useHandOverLead, useRemoveMember } from "./use-party";

/**
 * What the leader can do with a member. Mounted open on the first press
 * (core/lazy-menu.tsx); a bottom sheet on phones.
 */
export default function PartyMemberMenu({
	name,
	steamId,
	trigger,
}: {
	name: string;
	steamId: string;
	trigger: ReactElement<ComponentProps<"button">>;
}) {
	const lead = useHandOverLead();
	const remove = useRemoveMember();
	const waits = lead.isPending || remove.isPending;
	return (
		<ActionMenu
			actions={[
				{
					href: `/u/${steamId}`,
					icon: <UserIcon />,
					id: "profile",
					label: "View profile",
				},
				{
					disabled: waits,
					icon: <CrownIcon />,
					id: "lead",
					label: "Make leader",
					onSelect: () => lead.mutate({ steamId }),
				},
				{
					destructive: true,
					disabled: waits,
					icon: <UserMinusIcon />,
					id: "remove",
					label: "Remove from party",
					onSelect: () => remove.mutate({ steamId }),
				},
			]}
			title={name}
			trigger={trigger}
		/>
	);
}
