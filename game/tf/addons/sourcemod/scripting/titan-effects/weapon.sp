// titan-effects: weapon items (legacy titan/item/type/weapon.sp). The item
// function is "<TFClassType>:<weapon>"; the weapon is given by the server's
// `sm_gi` command (give-item plugin). The function comes from the catalogue,
// so it is validated before it reaches ServerCommand (ARCHITECTURE.md §9.6).

/** "<1-9>:<weapon>" with weapon in [A-Za-z0-9_]. */
static bool Weapon_Parse(const char[] itemFunction, TFClassType &class, char[] weapon, int maxlen)
{
	char parts[2][64];
	if (ExplodeString(itemFunction, ":", parts, sizeof(parts), sizeof(parts[])) != 2)
	{
		return false;
	}
	int classId = StringToInt(parts[0]);
	if (strlen(parts[0]) != 1 || classId < 1 || classId > 9)
	{
		return false;
	}
	int len = strlen(parts[1]);
	if (len == 0)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = parts[1][i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_'))
		{
			return false;
		}
	}
	class = view_as<TFClassType>(classId);
	strcopy(weapon, maxlen, parts[1]);
	return true;
}

/** Legacy Weapon_Draw. */
bool Weapon_Draw(int client, const char[] itemFunction)
{
	TFClassType class;
	char weapon[64];
	if (!Weapon_Parse(itemFunction, class, weapon, sizeof(weapon)))
	{
		PrintToChat(client, "%s This weapon item is invalid.", CHAT_TAG);
		return false;
	}
	if (TF2_GetPlayerClass(client) != class)
	{
		PrintToChat(client, "%s This weapon cannot be held by this class.", CHAT_TAG);
		return false;
	}
	ServerCommand("sm_gi #%d %s", GetClientUserId(client), weapon);
	PrintToChat(client, "%s Weapon drawn.", CHAT_TAG);
	return true;
}
