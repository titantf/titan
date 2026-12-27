// TF2's own revive heal: CTFReviveMarker::AddMarkerHealth through
// gamedata/titan.revivemarker.txt, so a revive at a marker is Valve's (screen
// fade, sound, teleport, revive_player_complete), the same as a Medic's in MvM.
// Never an error: without it revives use the plugin's heal (tick.sp).

#define REVIVE_GAMEDATA "titan.revivemarker"
#define REVIVE_ADD_HEALTH "CTFReviveMarker::AddMarkerHealth"
/**
 * Native heal ticks in a row that left the marker health as it was. That many
 * means AddMarkerHealth ignores us (a TF2 update), so revives switch to the
 * plugin heal instead of never finishing.
 */
#define REVIVE_NATIVE_STALL_TICKS 8

Handle g_hAddMarkerHealth = null;
bool g_bNativeTried;
int g_iReviverOffset = -1;
int g_iNativeStalls;

void Native_Ensure()
{
	if (g_bNativeTried)
	{
		return;
	}
	g_bNativeTried = true;
	char reason[192];
	if (Native_Setup(reason, sizeof(reason)))
	{
		LogMessage("Revives use TF2's marker heal (gamedata/%s.txt, reviver handle at %d)", REVIVE_GAMEDATA, g_iReviverOffset);
	}
	else
	{
		Native_Disable(reason);
	}
}

static bool Native_Setup(char[] reason, int maxlen)
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "gamedata/%s.txt", REVIVE_GAMEDATA);
	if (!FileExists(path))
	{
		// Checked first so SourceMod does not log its own parse error too.
		FormatEx(reason, maxlen, "gamedata/%s.txt is missing", REVIVE_GAMEDATA);
		return false;
	}
	GameData conf = new GameData(REVIVE_GAMEDATA);
	if (conf == null)
	{
		FormatEx(reason, maxlen, "gamedata/%s.txt could not be read", REVIVE_GAMEDATA);
		return false;
	}
	StartPrepSDKCall(SDKCall_Entity);
	bool found = PrepSDKCall_SetFromConf(conf, SDKConf_Signature, REVIVE_ADD_HEALTH);
	delete conf;
	if (!found)
	{
		FormatEx(reason, maxlen, "%s does not match this TF2 build", REVIVE_ADD_HEALTH);
		return false;
	}
	PrepSDKCall_AddParameter(SDKType_Float, SDKPass_Plain);
	g_hAddMarkerHealth = EndPrepSDKCall();
	if (g_hAddMarkerHealth == null)
	{
		FormatEx(reason, maxlen, "the %s SDKCall could not be set up", REVIVE_ADD_HEALTH);
		return false;
	}
	// The live TF2 build keeps the reviver as an entity handle between the
	// networked m_hOwner and m_nRevives (32-bit 1220/1224/1228, 64-bit
	// 1560/1564/1568), not the CTFPlayer* of the 2013 source. A TF2 update that
	// moves them fails this check instead of a bad write.
	int owner = FindSendPropInfo("CTFReviveMarker", "m_hOwner");
	int revives = FindSendPropInfo("CTFReviveMarker", "m_nRevives");
	if (owner <= 0 || revives != owner + 8)
	{
		FormatEx(reason, maxlen, "CTFReviveMarker layout changed (m_hOwner %d + 8 != m_nRevives %d)", owner, revives);
		return false;
	}
	g_iReviverOffset = owner + 4;
	g_iNativeStalls = 0;
	return true;
}

void Native_Disable(const char[] reason)
{
	delete g_hAddMarkerHealth;
	g_iReviverOffset = -1;
	LogMessage("Revives use the plugin's own heal, not TF2's marker heal: %s", reason);
}

bool Native_Available()
{
	return g_hAddMarkerHealth != null && g_iReviverOffset > 0;
}

/**
 * One native heal of `amount` marker health, credited to `helper`. False when
 * the reviver handle could not be written (AddMarkerHealth then does nothing).
 */
bool Native_AddHealth(int marker, int helper, float amount)
{
	if (!Native_SetReviver(marker, helper))
	{
		return false;
	}
	SDKCall(g_hAddMarkerHealth, marker, amount);
	return true;
}

/** Writes the marker's reviver handle (the player AddMarkerHealth credits); -1 clears it. */
bool Native_SetReviver(int marker, int helper)
{
	if (g_iReviverOffset <= 0 || !IsValidEntity(marker))
	{
		return false;
	}
	SetEntDataEnt2(marker, g_iReviverOffset, helper, false);
	return GetEntDataEnt2(marker, g_iReviverOffset) == helper;
}

/** Who TF2 credits with the heal of the marker: a Medic's beam or Native_AddHealth. -1 for nobody. */
int Native_Reviver(int marker)
{
	return g_iReviverOffset > 0 ? GetEntDataEnt2(marker, g_iReviverOffset) : -1;
}

/** TF2 keeps CTFPlayer::m_hReviveMarker four bytes after m_nForcedSkin. */
bool Native_BindOwner(int owner, int marker)
{
	int forcedSkin = FindSendPropInfo("CTFPlayer", "m_nForcedSkin");
	if (forcedSkin <= 0)
	{
		return false;
	}
	SetEntDataEnt2(owner, forcedSkin + 4, marker, true);
	return GetEntDataEnt2(owner, forcedSkin + 4) == marker;
}
