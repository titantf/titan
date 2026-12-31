// Chat replacements (titantf/titan#177): the words staff swap in chat.
// `chat_messages` keeps what the player typed; every place that shows a line
// to others passes it through `replacedRows` first (the website, Discord, the
// chat of the other game servers). A server's own chat is swapped by its
// plugin with the same rules (services/game/players-chat/replace-section.ts).
import { createHash } from "node:crypto";
import {
	CHAT_REPLACE_LIMITS,
	type ChatReplaceChange,
	type ChatReplaceInput,
	type ChatReplaceMatcher,
	type ChatReplaceRule,
	replaceChat,
} from "@hype/contracts/chat-replace";
import { ChatReplaceRuleModel, type mongoose, UserModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { conflict, HttpError, notFound } from "../../lib/errors";
import { logStaffAction, type StaffActor } from "../admin/logs";
import type { StoredMention } from "./mentions";

type ObjectId = mongoose.Types.ObjectId;

/** A change counts at once on this API instance and this soon on the others. */
const RULES_MS = 10_000;

interface RuleDoc extends ChatReplaceInput {
	_id: ObjectId;
	changedById?: ObjectId | null;
	updatedAt: Date;
}

export interface ActiveChatReplaceRules {
	/** Changes with the rules. */
	rev: string;
	rules: ChatReplaceMatcher[];
}

export const CHAT_REPLACE_CHANGED = {
	code: "CHAT_REPLACE_CHANGED",
	description: "Somebody else changed the rule since it was opened",
	status: 409,
} as const;

/** The order rules run in. */
const OLDEST_FIRST = { createdAt: 1, _id: 1 } as const;

/* --------------------------------- reading -------------------------------- */

let cache: { at: number; value: Promise<ActiveChatReplaceRules> } | null = null;

/** Read the rules again at the next line (after a change, and in tests). */
export function clearChatReplaceCache(): void {
	cache = null;
}

async function readRules(): Promise<ActiveChatReplaceRules> {
	const docs = await ChatReplaceRuleModel.find(
		{ enabled: true },
		{ mode: 1, pattern: 1, replacement: 1 }
	)
		.sort(OLDEST_FIRST)
		.limit(CHAT_REPLACE_LIMITS.rules)
		.lean<RuleDoc[]>();
	const rules = docs.map(({ mode, pattern, replacement }) => ({
		mode,
		pattern,
		replacement,
	}));
	const rev = createHash("sha256")
		.update(JSON.stringify(rules))
		.digest("hex")
		.slice(0, 12);
	return { rev, rules };
}

/** The rules that are on, in the order they run. */
export function activeChatReplaceRules(): Promise<ActiveChatReplaceRules> {
	const now = Date.now();
	if (!cache || now - cache.at > RULES_MS) {
		const value = readRules();
		cache = { at: now, value };
		// A failed read is not kept: the next line tries again.
		value.catch(() => {
			if (cache?.value === value) {
				cache = null;
			}
		});
	}
	return cache.value;
}

/** A text without mentions as others read it. */
export async function replacedText(text: string): Promise<string> {
	const { rules } = await activeChatReplaceRules();
	return replaceChat(text, rules).message;
}

interface Line {
	mentions?: StoredMention[] | null;
	message?: string;
}

/**
 * The lines as others read them. A mentioned player's name is never swapped,
 * and each mention moves along with its place in the text.
 */
export async function replacedRows<Row extends Line>(
	rows: readonly Row[]
): Promise<Row[]> {
	const { rules } = await activeChatReplaceRules();
	if (rules.length === 0) {
		return [...rows];
	}
	return rows.map((row) => {
		const typed = row.message ?? "";
		const { message, spans } = replaceChat(typed, rules, row.mentions ?? []);
		if (message === typed) {
			return row;
		}
		return { ...row, message, ...(row.mentions ? { mentions: spans } : {}) };
	});
}

/* ---------------------------------- staff --------------------------------- */

const said = ({ mode, pattern, replacement }: ChatReplaceMatcher) =>
	`"${pattern}" to "${replacement}" (${mode})`;

const toRule = (
	id: string,
	{ enabled, mode, pattern, replacement }: ChatReplaceInput,
	changedBy: ChatReplaceRule["changedBy"],
	updatedAt: Date
): ChatReplaceRule => ({
	changedBy,
	enabled,
	id,
	mode,
	pattern,
	replacement,
	updatedAt: updatedAt.toISOString(),
});

const nameOf = (actor: StaffActor) => ({
	id: String(actor.id),
	name: actor.name,
});

/** Every rule, in the order they run. */
export async function listChatReplaceRules(): Promise<ChatReplaceRule[]> {
	const docs = await ChatReplaceRuleModel.find({})
		.sort(OLDEST_FIRST)
		.limit(CHAT_REPLACE_LIMITS.rules)
		.lean<RuleDoc[]>();
	const users = await UserModel.find(
		{ _id: { $in: docs.flatMap((doc) => doc.changedById ?? []) } },
		{ name: 1 }
	).lean<{ _id: ObjectId; name?: string | null }[]>();
	const names = new Map(users.map((user) => [String(user._id), user.name]));
	return docs.map((doc) => {
		const by = String(doc.changedById ?? "");
		const changedBy = names.has(by)
			? { id: by, name: names.get(by) || "Staff" }
			: null;
		return toRule(String(doc._id), doc, changedBy, doc.updatedAt);
	});
}

/** The same text is in the list once per way of matching. */
function refuseDuplicate(error: unknown): never {
	if (isDuplicateKeyError(error)) {
		throw conflict("There is already a rule for this text.");
	}
	throw error;
}

export async function createChatReplaceRule(
	actor: StaffActor,
	input: ChatReplaceInput
): Promise<ChatReplaceRule> {
	const count = await ChatReplaceRuleModel.countDocuments({});
	if (count >= CHAT_REPLACE_LIMITS.rules) {
		throw conflict(
			`The list holds at most ${CHAT_REPLACE_LIMITS.rules} rules. Remove one first.`
		);
	}
	const doc = await ChatReplaceRuleModel.create({
		...input,
		changedById: actor.id,
	}).catch(refuseDuplicate);
	clearChatReplaceCache();
	const id = String(doc._id);
	await logStaffAction(
		actor,
		`added the chat replacement ${said(input)}, switched ${input.enabled ? "on" : "off"} (${id})`
	);
	// The stored time: the next edit sends it back as its `version`.
	const { updatedAt } = doc.toObject() as unknown as RuleDoc;
	return toRule(id, input, nameOf(actor), updatedAt);
}

/** Why a change wrote nothing: the rule changed in between, or it is gone. */
async function notChanged(id: string, version?: string): Promise<HttpError> {
	return version && (await ChatReplaceRuleModel.exists({ _id: id }))
		? new HttpError(
				CHAT_REPLACE_CHANGED.status,
				CHAT_REPLACE_CHANGED.code,
				"Somebody changed this rule while you had it open. Your text was not saved. Copy it, then open the rule again."
			)
		: notFound("Rule not found");
}

/**
 * Change what is sent and leave the rest. With a `version` it saves only when
 * nobody changed the rule since; else 409 CHAT_REPLACE_CHANGED.
 */
export async function updateChatReplaceRule(
	actor: StaffActor,
	id: string,
	{ version, ...change }: ChatReplaceChange
): Promise<ChatReplaceRule> {
	const seen = version ? new Date(version) : null;
	// Always later than the one it replaces, also within one millisecond.
	const updatedAt = new Date(Math.max(Date.now(), (seen?.getTime() ?? 0) + 1));
	const old = await ChatReplaceRuleModel.findOneAndUpdate(
		{ _id: id, ...(seen ? { updatedAt: seen } : {}) },
		{ $set: { ...change, changedById: actor.id, updatedAt } },
		// The time is set here, so the answer has the one that is stored.
		{ returnDocument: "before", timestamps: false }
	)
		.lean<RuleDoc>()
		.catch(refuseDuplicate);
	if (!old) {
		throw await notChanged(id, version);
	}
	clearChatReplaceCache();
	const next = { ...old, ...change };
	const switched = next.enabled ? "on" : "off";
	await logStaffAction(
		actor,
		said(old) === said(next)
			? `switched ${switched} the chat replacement ${said(next)} (${id})`
			: `changed the chat replacement ${said(old)} into ${said(next)}, switched ${switched} (${id})`
	);
	return toRule(id, next, nameOf(actor), updatedAt);
}

export async function removeChatReplaceRule(
	actor: StaffActor,
	id: string
): Promise<void> {
	const doc = await ChatReplaceRuleModel.findOneAndDelete({
		_id: id,
	}).lean<RuleDoc>();
	if (!doc) {
		throw notFound("Rule not found");
	}
	clearChatReplaceCache();
	await logStaffAction(
		actor,
		`removed the chat replacement ${said(doc)} (${id})`
	);
}
