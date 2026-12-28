// titan-consumables: which server types are a boss mode without a plugin (#3806).
// No game natives here: tests/test-titan-consumables-modes.sp tests it.

/**
 * Is this Valve's own VS Saxton Hale? The scripts of its maps run the mode, so no plugin can be asked.
 *
 * @param type   `sm_servertype`, set by the map's config (map-cfg/vsh/officialvsh.cfg on the hub).
 */
bool BossMode_IsOfficialVSH(const char[] type)
{
	return StrContains(type, "Official VS Saxton Hale") != -1;
}
