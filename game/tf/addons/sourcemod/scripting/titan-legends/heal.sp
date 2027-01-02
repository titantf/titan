// titan-legends: heal lines (#1002). The poll's answer (`GET /legends`) has
// `heals`, a legend's recent heals (regen, a missed order, sabotage, the
// healer escort, a counterattack, the second wind), oldest first, each with
// an id and a ready-to-print `text`. Each new heal is printed once to every
// player's chat; the ids printed are kept in a small ring. Heals already in
// the first answer after the plugin loads are only marked, not printed.

/** Heal ids remembered so a line prints once (the API answers at most 20). */
#define LEGENDS_HEALS_SEEN 32

static char s_sHealSeen[LEGENDS_HEALS_SEEN][64];
static int s_iHealSeenNext;
static bool s_bHealPrimed;

static bool Heal_Seen(const char[] id)
{
	for (int i = 0; i < LEGENDS_HEALS_SEEN; i++)
	{
		if (StrEqual(s_sHealSeen[i], id))
		{
			return true;
		}
	}
	return false;
}

static void Heal_Remember(const char[] id)
{
	strcopy(s_sHealSeen[s_iHealSeenNext], sizeof(s_sHealSeen[]), id);
	s_iHealSeenNext = (s_iHealSeenNext + 1) % LEGENDS_HEALS_SEEN;
}

static void Heal_String(JSONObject row, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	if (row.HasKey(key) && !row.IsNull(key))
	{
		row.GetString(key, out, maxlen);
	}
}

/** Print the heals of a poll answer not printed yet. */
void Heal_Read(JSONObject root)
{
	if (!root.HasKey("heals") || root.IsNull("heals"))
	{
		s_bHealPrimed = true;
		return;
	}
	JSONArray list = view_as<JSONArray>(root.Get("heals"));
	if (list == null)
	{
		s_bHealPrimed = true;
		return;
	}
	char id[64], text[256];
	for (int i = 0; i < list.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(list.Get(i));
		if (row == null)
		{
			continue;
		}
		Heal_String(row, "id", id, sizeof(id));
		Heal_String(row, "text", text, sizeof(text));
		delete row;
		if (id[0] == '\0' || text[0] == '\0' || Heal_Seen(id))
		{
			continue;
		}
		Heal_Remember(id);
		if (s_bHealPrimed)
		{
			TitanAPI_SanitizeRemoteText(text, sizeof(text));
			PrintToChatAll(TITAN_PLAIN ... "%s", text);
		}
	}
	delete list;
	s_bHealPrimed = true;
}
