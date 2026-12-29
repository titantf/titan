/**
 * As whom somebody opens a page that belongs to one person (titantf/titan#5077):
 * as its owner, or as root, who opens every such page. The rule is
 * `ownerOrRoot` of the API server; the page shows root a "Root access" bar.
 */
export type OwnerAccess = "owner" | "root";
