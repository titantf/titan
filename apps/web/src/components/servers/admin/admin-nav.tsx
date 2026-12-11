"use client";

import type { Role } from "@hype/auth/role-rank";
import { hasRole } from "@hype/auth/role-rank";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: { href: string; label: string; role: Role }[] = [
	{ href: "/admin/servers", label: "Registry", role: "admin" },
	{ href: "/admin/servers/game-api", label: "Game API", role: "admin" },
	{ href: "/admin/servers/rcon", label: "RCON", role: "admin" },
	{ href: "/admin/servers/news", label: "News", role: "mod" },
	{ href: "/admin/servers/maps", label: "Maps", role: "mod" },
	{ href: "/admin/servers/commands", label: "Commands", role: "root" },
	{ href: "/admin/servers/version", label: "Versioning", role: "root" },
	{ href: "/admin/servers/logs", label: "Logs", role: "mod" },
	{ href: "/admin/servers/config", label: "Config", role: "root" },
];

export function AdminServersNav({ role }: { role: string }) {
	const pathname = usePathname();
	return (
		<nav className="-mx-1 flex gap-1 overflow-x-auto border-b pb-2 text-sm">
			{LINKS.filter((l) => hasRole(role, l.role)).map((l) => (
				<Link
					className={cn(
						"text-muted-foreground hover:bg-muted hover:text-foreground rounded-md px-2.5 py-1 whitespace-nowrap",
						pathname === l.href && "bg-muted text-foreground font-medium"
					)}
					href={l.href as Route}
					key={l.href}
				>
					{l.label}
				</Link>
			))}
		</nav>
	);
}
