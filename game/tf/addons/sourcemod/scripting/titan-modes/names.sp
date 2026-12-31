// The names contracts, challenges and quests see of the running mode. Pure:
// tested by tests/test-titan-law-gamemode.sp.

/** A mode's id (freakfortress.ini) and the maps where its rounds are VS Saxton Hale. */
#define HALE_MODE "freakfortress"
#define HALE_MAPS "vsh_"
#define HALE_NAME "VS Saxton Hale"

/**
 * "servertype|mode name", one name when they are the same or one is missing.
 *
 * Only Valve's six maps run the official VS Saxton Hale. Freak Fortress plays
 * the boss on every other vsh_ map, so a task for VS Saxton Hale never counted
 * there (titantf/titan#5180): on those maps that name comes first, and the
 * mode's own name stays last (the help panel shows the last one).
 *
 * @param type  `sm_servertype`.
 * @param id    File name of the mode without .ini, "" without a mode.
 * @param mode  The mode's name.
 * @param map   Name of the map.
 */
void Names_Gamemode(const char[] type, const char[] id, const char[] mode, const char[] map, char[] out, int maxlen)
{
	strcopy(out, maxlen, type);
	if (id[0] == '\0')
	{
		return;
	}
	if (type[0] == '\0')
	{
		strcopy(out, maxlen, mode);
	}
	else if (!StrEqual(type, mode, false))
	{
		Format(out, maxlen, "%s|%s", type, mode);
	}
	if (StrEqual(id, HALE_MODE) && Titan_MapNameStarts(map, HALE_MAPS))
	{
		Format(out, maxlen, "%s|%s", HALE_NAME, out);
	}
}
