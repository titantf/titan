// titan-cheats: the cheat code table (same keys as the contract's
// CHEAT_CODES), per-player and server state and small helpers.

#define TITAN_CHEATS_LIBRARY "titan-cheats"
#define CHEAT_COUNT 9
#define CHEAT_NONE -1
/** Tick of the expiry and Disco timer (seconds). */
#define CHEAT_TICK 0.2
/** Contract CHEAT_SHARED_COOLDOWN_SECONDS: pause after a shared code ends. */
#define CHEAT_SHARED_COOLDOWN 600

enum
{
	Cheat_Helium = 0,
	Cheat_Baritone,
	Cheat_Midas,
	Cheat_Pyroland,
	Cheat_Disco,
	Cheat_Moonwalk,
	Cheat_BigHeads,
	Cheat_TinyTown,
	Cheat_Party
}

/** Contract CHEAT_CODES keys, names and kinds, in the order of the enum above. */
char g_sCheatKeys[CHEAT_COUNT][] = { "helium", "baritone", "midas", "pyroland", "disco", "moonwalk", "bigheads", "tinytown", "party" };
char g_sCheatNames[CHEAT_COUNT][] = { "Helium", "Baritone", "Midas Touch", "Pyroland", "Disco", "Moonwalk", "Big Heads", "Tiny Town", "Party Mode" };
bool g_bCheatShared[CHEAT_COUNT] = { false, false, false, false, false, true, true, true, true };

bool g_bApi;
bool g_bAttrib;

/** End of each personal code per player (unix seconds, 0 = off). Shared slots stay 0. */
int g_iPersonalUntil[MAXPLAYERS + 1][CHEAT_COUNT];

/** Running shared code (CHEAT_NONE when none), its end and who used it. */
int g_iShared = CHEAT_NONE;
int g_iSharedUntil;
char g_sSharedBy[MAX_NAME_LENGTH];
/** End of the 600 s pause after the last shared code (unix seconds, 0 = none). */
int g_iCooldownUntil;

Handle g_hTick;

void Globals_Init()
{
	// read by titan-store (FindConVar) when it reports `sharedCheats` with an item use
	CreateConVar("titan_cheats_shared", "1", "Allow shared cheat codes (Moonwalk, Big Heads, Tiny Town, Party Mode) on this server. Reported with every item use; the server refuses shared codes when 0.", _, true, 0.0, true, 1.0);
	AutoExecConfig(true, "titan-cheats");
	LoadTranslations("common.phrases");
}

void Cheats_ResetClient(int client)
{
	for (int i = 0; i < CHEAT_COUNT; i++)
	{
		g_iPersonalUntil[client][i] = 0;
	}
}

bool Cheats_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** Server-synced unix seconds (titan-api), the local clock without it. */
int Cheats_Now()
{
	return g_bApi ? TitanAPI_Now() : GetTime();
}

/** Index of a catalogue key (case-insensitive), CHEAT_NONE when unknown. */
int Cheats_IndexOf(const char[] key)
{
	for (int i = 0; i < CHEAT_COUNT; i++)
	{
		if (StrEqual(key, g_sCheatKeys[i], false))
		{
			return i;
		}
	}
	return CHEAT_NONE;
}

bool Cheats_PersonalActive(int client, int cheat)
{
	return g_iPersonalUntil[client][cheat] > 0;
}

/** "4m 10s" left until `until`. */
void Cheats_FormatLeft(int until, char[] out, int maxlen)
{
	int left = until - Cheats_Now();
	Titan_DurationToString(left > 0 ? left : 0, out, maxlen);
}
