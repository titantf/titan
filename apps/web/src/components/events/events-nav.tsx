"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Button } from "@hype/ui/components/button";
import { PlusIcon } from "lucide-react";
import Link from "next/link";

import { SubNav } from "@/components/site/sub-nav";
import { useMe } from "@/hooks/use-me";
import { roleOf } from "@/lib/staff-role";

import { EVENTS_NAV } from "./events-nav-items";

/** Sub-navigation shared by the events pages (legacy Townhall header menu). */
export function EventsNav() {
	const { data: me } = useMe();
	const staff = hasRole(roleOf(me), "mod");
	return (
		<SubNav
			items={EVENTS_NAV.filter(
				(l) => (!l.auth || me) && (!l.staff || staff)
			).map((l) => ({ exact: true, href: l.href, title: l.label }))}
			label="Events"
		/>
	);
}

/** The events pages' main action, in their PageHeader; signed in only. */
export function NewEventButton() {
	const { data: me } = useMe();
	return me ? (
		<Button nativeButton={false} render={<Link href="/events/new" />} size="sm">
			<PlusIcon /> New event
		</Button>
	) : null;
}
