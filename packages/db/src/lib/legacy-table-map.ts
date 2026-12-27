/**
 * One legacy MySQL table in a `<pkg>LegacyTableMap` export. @hype/migrate
 * discovers every such export of `@hype/db` at runtime and reads these entries
 * (see packages/migrate/src/mappings).
 */
export interface LegacyTableEntry {
	/** Target Mongo collection. */
	collection: string;
	/** Child table embedded into the parent document (a tag row → the parent's tags). */
	embedIn?: { model: string; parentKey: string; path: string };
	/** legacy column → new field path (dot notation), null when dropped or derived. */
	fields: Record<string, string | null>;
	/** Mongoose model name. */
	model: string;
	/** Notes for the importer (value transforms). */
	notes?: string;
	/** legacy column → model it references (Steam3 steamid columns → "User"). */
	refs: Record<string, string>;
}
