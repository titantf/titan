// titan-server: the voice lines of the content lists (content.sp), precached when one first plays
// (titantf/titan#1579). The default list alone names 8,667 of them, most never played on a given map.
// Precached at map start they took that many places in the sound table. On busy maps new sounds stopped
// getting a place a few minutes in and stayed silent ("SV_StartSound: ... not precached (0)"), which
// fits a full table; the log line below tells whether it still fills up. A listed voice line
// now waits here and a sound hook precaches it just before the server plays it, so it takes a place only
// when it is heard. Lines that TF2 or a plugin precaches itself are not affected.
// One log line per map tells how full the tables are, VOICELINES_REPORT_DELAY after the start.

#define VOICELINES_REPORT_DELAY 180.0

static const char g_sVoiceLinesTables[][] = { "soundprecache", "modelprecache", "downloadables" };

StringMap g_hVoiceLines;        // listed voice lines not played yet on this map, in lower case
bool g_bVoiceLinesFull;         // the full sound table was logged on this map

void VoiceLines_Init()
{
	g_hVoiceLines = new StringMap();
	AddNormalSoundHook(Hook_VoiceLineNormal);
	AddAmbientSoundHook(Hook_VoiceLineAmbient);
}

/** Before content.sp reads the lists: the tables are new on every map. */
void VoiceLines_OnMapStart()
{
	g_hVoiceLines.Clear();
	g_bVoiceLinesFull = false;
	CreateTimer(VOICELINES_REPORT_DELAY, Timer_VoiceLinesReport, _, TIMER_FLAG_NO_MAPCHANGE);
}

/** Keeps a listed sound for when it plays; false when it is no voice line, so it is precached now. */
bool VoiceLines_Hold(const char[] sound)
{
	if (!Content_IsVoiceLine(sound))
	{
		return false;
	}
	char key[PLATFORM_MAX_PATH];
	strcopy(key, sizeof(key), sound);
	Titan_StringToLower(key);
	g_hVoiceLines.SetValue(key, true);
	return true;
}

/** Runs for every sound the server plays, so the cheap check comes first. */
static void VoiceLines_Play(const char[] sample)
{
	if (!Content_IsVoiceLine(sample))
	{
		return;
	}
	char key[PLATFORM_MAX_PATH];
	strcopy(key, sizeof(key), sample);
	Titan_StringToLower(key);
	if (!g_hVoiceLines.Remove(key))
	{
		return;
	}
	if (!PrecacheSound(sample, false) && !g_bVoiceLinesFull)
	{
		g_bVoiceLinesFull = true;
		LogError("Cannot precache %s: sounds first used from now on stay silent on this map", sample);
	}
}

public Action Hook_VoiceLineNormal(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH],
	int &entity, int &channel, float &volume, int &level, int &pitch, int &flags,
	char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	VoiceLines_Play(sample);
	return Plugin_Continue;
}

public Action Hook_VoiceLineAmbient(char sample[PLATFORM_MAX_PATH], int &entity, float &volume, int &level,
	int &pitch, float pos[3], int &flags, float &delay)
{
	VoiceLines_Play(sample);
	return Plugin_Continue;
}

public Action Timer_VoiceLinesReport(Handle timer)
{
	char text[192];
	int len = 0;
	for (int i = 0; i < sizeof(g_sVoiceLinesTables); i++)
	{
		int table = FindStringTable(g_sVoiceLinesTables[i]);
		if (table != INVALID_STRING_TABLE)
		{
			len += FormatEx(text[len], sizeof(text) - len, "%s %d of %d, ", g_sVoiceLinesTables[i],
				GetStringTableNumStrings(table), GetStringTableMaxStrings(table));
		}
	}
	LogMessage("content: %s%d listed voice lines not played yet", text, g_hVoiceLines.Size);
	return Plugin_Stop;
}
