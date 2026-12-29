// titan-api: which events and counters an AFK player earns nothing from while
// the server plays for them (titantf/titan#1417). Pure like pure.sp: the
// caller hands over the SteamID64s being played for, so tests/test-titan-api.sp
// runs these functions as they are. Needs <sourcemod> and <ripext>.

/** The player's own events that pay out, so they are not sent while the server plays. */
static const char s_sEarnedTypes[][] = {
	"economy.loot", "dodgeball.kill", "dodgeball.speed", "challenges.quick.win", "casino.bounty.claim",
	"store.showdown.win"
};

/** Lists of players inside a server event: SteamID64s, or rows with a `steamId`. */
static const char s_sPlayerLists[][] = {
	"players", "hitters", "participants", "contributors", "winners", "cappers"
};

/**
 * Events that keep everybody, for who plays at the end is not who did the work (#4247). A wave
 * and a mission come with how long each player was AFK, and the server pays by that; the loot of a
 * legend goes by the damage of the players themselves (titan-legends counts none of the bot's), and
 * the money after a wave is what they picked up themselves (titan-mvm, #4723).
 */
static const char s_sKeepsPlayers[][] = {
	"mvm.wave", "mvm.wave.cash", "mvm.mission.complete", "legend.loot"
};

/** Server events that mean nothing once nobody is left in their list. */
static const char s_sNeedsPlayers[][] = {
	"mvm.challenge.complete", "seasonal.boss.defeated", "missions.complete", "minigames.target.win"
};

/** Does this event of one player pay something they had to play for? */
bool Autoplay_IsEarnedType(const char[] type)
{
	return Autoplay_InList(type, s_sEarnedTypes, sizeof(s_sEarnedTypes));
}

/**
 * Time on the server still counts; XP, stats and other progress do not. The
 * points of a Campaign Contract pass: titan-law already stops every law code
 * for these players but the New Year show, where being there is enough (#1684).
 * The XP of an MvM wave or mission passes too: titan-economy gives it only to who
 * was there for it, whoever holds the keys at the end (#4247).
 */
bool Autoplay_CounterCounts(const char[] key)
{
	return strncmp(key, "playtime:", 9) == 0 || strncmp(key, "challenge:", 10) == 0
		|| StrEqual(key, "xp:waveCompleted") || StrEqual(key, "xp:waveFinished") || StrEqual(key, "xp:missionCompleted");
}

/**
 * Takes the players in `playing` (SteamID64 keys) out of a server event.
 * Returns false when the event must not be sent at all.
 */
bool Autoplay_StripPayload(const char[] type, JSONObject payload, StringMap playing)
{
	if (Autoplay_InList(type, s_sKeepsPlayers, sizeof(s_sKeepsPlayers)))
	{
		return true;
	}
	char steamId[32];
	if (StrEqual(type, "minigames.target.win") && Autoplay_KeyPlays(payload, "killerSteamId", steamId, sizeof(steamId), playing))
	{
		return false;
	}
	if (StrEqual(type, "legend.killed") && Autoplay_KeyPlays(payload, "killer", steamId, sizeof(steamId), playing))
	{
		payload.SetNull("killer");
		Autoplay_RemoveKey(payload, "killerClass");
		Autoplay_RemoveKey(payload, "killerWeapon");
		Autoplay_RemoveKey(payload, "killerTeam");
	}
	for (int i = 0; i < sizeof(s_sPlayerLists); i++)
	{
		if (!payload.HasKey(s_sPlayerLists[i]) || payload.IsNull(s_sPlayerLists[i]))
		{
			continue;
		}
		// The handle shares the payload's own list, so removing here changes the event.
		JSONArray list = view_as<JSONArray>(payload.Get(s_sPlayerLists[i]));
		int removed = Autoplay_StripList(list, playing);
		int left = list.Length;
		delete list;
		if (removed > 0 && left == 0 && Autoplay_InList(type, s_sNeedsPlayers, sizeof(s_sNeedsPlayers)))
		{
			return false;
		}
	}
	return true;
}

static int Autoplay_StripList(JSONArray list, StringMap playing)
{
	int removed = 0;
	char steamId[32];
	for (int i = list.Length - 1; i >= 0; i--)
	{
		if (list.IsNull(i))
		{
			continue;
		}
		if (!list.GetString(i, steamId, sizeof(steamId)))
		{
			JSONObject row = view_as<JSONObject>(list.Get(i));
			bool known = row.GetString("steamId", steamId, sizeof(steamId));
			delete row;
			if (!known)
			{
				continue;
			}
		}
		if (playing.ContainsKey(steamId))
		{
			list.Remove(i);
			removed++;
		}
	}
	return removed;
}

static bool Autoplay_KeyPlays(JSONObject payload, const char[] key, char[] steamId, int maxlen, StringMap playing)
{
	return payload.HasKey(key) && !payload.IsNull(key) && payload.GetString(key, steamId, maxlen)
		&& playing.ContainsKey(steamId);
}

static void Autoplay_RemoveKey(JSONObject payload, const char[] key)
{
	if (payload.HasKey(key))
	{
		payload.Remove(key);
	}
}

static bool Autoplay_InList(const char[] value, const char[][] list, int count)
{
	for (int i = 0; i < count; i++)
	{
		if (StrEqual(value, list[i]))
		{
			return true;
		}
	}
	return false;
}
