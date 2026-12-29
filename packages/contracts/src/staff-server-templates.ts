/**
 * Staff console: server templates (`/api/servers/admin/templates*`,
 * titantf/titan#690).
 *
 * A template is a map pool, plugins (files on or off), settings and game modes.
 * Staff pick which template each server loads; a server is on
 * one template at most. An edit reaches every server of the template at its
 * next map change, and the server says in its plugin report which template
 * and revision it applied.
 *
 * Response types plus the rules both sides must agree on. No zod here: the web
 * editor imports this file.
 */
import {
	type ConfigPlugin,
	type ConfigSetting,
	configProblem,
} from "./staff-server-configs";
import type { StaffServerPlace } from "./staff-server-place";

export const TEMPLATE_NAME_MAX = 60;
export const TEMPLATE_DESCRIPTION_MAX = 300;
/** Game modes of one template. */
export const TEMPLATE_PACKS_MAX = 100;
/** Saved versions kept per template, the newest ones. */
export const TEMPLATE_VERSIONS_KEPT = 50;

/** What staff edit and a version keeps. */
export interface TemplateContent {
	description: string;
	name: string;
	/** Game mode ids (`ServerConfig` of kind `pack`). */
	packIds: string[];
	/** Files below `plugins/` without `.smx`, on or off on every server. */
	plugins: ConfigPlugin[];
	/** Null: the servers keep their own rotation. */
	poolId: string | null;
	settings: ConfigSetting[];
}

/** One row of GET /templates. */
export interface ServerTemplateSummary {
	description: string;
	id: string;
	name: string;
	packIds: string[];
	pluginCount: number;
	poolId: string | null;
	/** Goes up by one with every save. */
	revision: number;
	serverIds: string[];
	settingCount: number;
	/**
	 * Players may pick this template for a server they sponsor. Not part of a
	 * version: going back to an older one never changes it.
	 */
	sponsorPick: boolean;
	updatedAt: string | null;
}

export interface ServerTemplate extends ServerTemplateSummary {
	plugins: ConfigPlugin[];
	settings: ConfigSetting[];
}

/** A server of the registry, with its template and what it last reported. */
export interface TemplateServer extends StaffServerPlace {
	enabled: boolean;
	id: string;
	/** When the server last sent its plugin report; null: never. */
	reportedAt: string | null;
	/** The template the server applied at its last map start (null: none). */
	reportedTemplateId: string | null;
	reportedTemplateRevision: number | null;
	/** The template staff gave the server; null: none. */
	templateId: string | null;
}

/** A game mode a template can use. */
export interface TemplatePack {
	id: string;
	matches: string[];
	name: string;
}

export interface TemplatePool {
	id: string;
	name: string;
}

export interface ServerTemplateList {
	/** Templates A to Z. */
	items: ServerTemplateSummary[];
	packs: TemplatePack[];
	pools: TemplatePool[];
	servers: TemplateServer[];
}

/** One saved version, newest first. */
export interface ServerTemplateVersion {
	change: string;
	createdAt: string | null;
	revision: number;
}

export interface ServerTemplateVersionList {
	items: ServerTemplateVersion[];
}

/**
 * What the sponsor of a server sees of a template they may pick
 * (`GET /api/servers/sponsor/templates`): never its plugins or settings.
 */
export interface SponsorTemplate {
	description: string;
	id: string;
	/** Name of the map pool; null: the server keeps its own rotation. */
	mapPool: string | null;
	name: string;
}

export interface SponsorTemplateList {
	/** The templates staff marked for sponsors, A to Z. */
	items: SponsorTemplate[];
}

/** `PUT /api/servers/sponsor/servers/:id/template`. */
export interface SponsorTemplatePicked {
	serverId: string;
	templateId: string;
}

/** How a server stands with its template. */
export type TemplateServerState = "none" | "pending" | "running";

/**
 * `running`: the server's last report names this template and revision;
 * `pending`: it gets them at its next map change; `none`: no report yet.
 */
export function templateServerState(
	server: Pick<
		TemplateServer,
		"reportedAt" | "reportedTemplateId" | "reportedTemplateRevision"
	>,
	template: { id: string; revision: number }
): TemplateServerState {
	if (!server.reportedAt) {
		return "none";
	}
	return server.reportedTemplateId === template.id &&
		server.reportedTemplateRevision === template.revision
		? "running"
		: "pending";
}

/** The words the lists show for `templateServerState`. */
export function templateServerText(
	state: TemplateServerState,
	revision: number
): string {
	if (state === "none") {
		return "No report yet";
	}
	return state === "running"
		? `Running version ${revision}`
		: `Version ${revision} at next map change`;
}

/** Why a template cannot be saved, in words for staff; null when it can. */
export function templateProblem(content: TemplateContent): string | null {
	const name = content.name.trim();
	if (!name) {
		return "A template needs a name";
	}
	if (name.length > TEMPLATE_NAME_MAX) {
		return `A name has at most ${TEMPLATE_NAME_MAX} characters`;
	}
	if (content.description.length > TEMPLATE_DESCRIPTION_MAX) {
		return `A description has at most ${TEMPLATE_DESCRIPTION_MAX} characters`;
	}
	if (content.packIds.length > TEMPLATE_PACKS_MAX) {
		return `A template uses ${TEMPLATE_PACKS_MAX} game modes at most`;
	}
	if (new Set(content.packIds).size !== content.packIds.length) {
		return "A game mode is in the template twice";
	}
	return configProblem(
		{
			maps: [],
			matches: [],
			plugins: content.plugins,
			settings: content.settings,
		},
		"all"
	);
}
