// titan-cheats: personal effects. Each one changes only what the user's own
// character looks or sounds like (no damage, speed, health, hitbox or
// visibility change). Double XP has no effect here: the server doubles the XP
// and titan-economy shows it (#264); this plugin lists it in `!cheats` and
// says when it has worn off.
// - Helium / Baritone: the user's voice lines at pitch 150 / 70 (finishes
//   legacy titan/misc/pitch.sp, a normal-sound hook; range 24 to 256 there);
// - Midas Touch: players the user kills leave a golden statue ragdoll (the
//   ragdoll part of legacy titan/misc/gold.sp; the living are not touched);
// - Pyroland: Pyrovision ("vision opt in flags", legacy titan/misc/pyrovision.sp);
//   at the end the user's own `pyroVision` setting is applied again;
// - Disco: the user's body colour cycles through the rainbow (alpha 255), not
//   while a Spy is disguised (#6499); at the end the saved
//   `cosmetics.bodyColor` is applied again.

#define CHEAT_PITCH_HELIUM 150
#define CHEAT_PITCH_BARITONE 70

/** Pitch for the user's voice lines (SNDPITCH_NORMAL when no pitch code runs). */
int g_iPitch[MAXPLAYERS + 1] = { SNDPITCH_NORMAL, ... };
bool g_bPyroApplied[MAXPLAYERS + 1];
bool g_bDiscoApplied[MAXPLAYERS + 1];
int g_iDiscoStep[MAXPLAYERS + 1];

void Personal_Init()
{
	AddNormalSoundHook(Hook_CheatPitch);
	HookEvent("player_death", Event_CheatDeath);
}

void Personal_ResetClient(int client)
{
	g_iPitch[client] = SNDPITCH_NORMAL;
	g_bPyroApplied[client] = false;
	g_bDiscoApplied[client] = false;
	g_iDiscoStep[client] = 0;
}

/** Cache the pitch: with Helium and Baritone both on, the one that ends last wins. */
static void Personal_RefreshPitch(int client)
{
	int helium = g_iPersonalUntil[client][Cheat_Helium];
	int baritone = g_iPersonalUntil[client][Cheat_Baritone];
	if (helium == 0 && baritone == 0)
	{
		g_iPitch[client] = SNDPITCH_NORMAL;
	}
	else
	{
		g_iPitch[client] = helium >= baritone ? CHEAT_PITCH_HELIUM : CHEAT_PITCH_BARITONE;
	}
}

/** Switch the effect of a personal code on (or apply it again after a spawn). */
void Personal_Apply(int client, int cheat)
{
	switch (cheat)
	{
		case Cheat_Helium, Cheat_Baritone:
		{
			Personal_RefreshPitch(client);
		}
		case Cheat_Pyroland:
		{
			if (g_bAttrib && IsPlayerAlive(client))
			{
				TF2Attrib_SetByName(client, "vision opt in flags", 1.0);
				g_bPyroApplied[client] = true;
			}
		}
		case Cheat_Disco:
		{
			g_bDiscoApplied[client] = true;
		}
	}
	// Midas Touch needs nothing up front: Event_CheatDeath reads the end time.
	// Double XP needs nothing at all: the server doubles the XP.
}

/** Switch the effect of a personal code off and give back what the user had. */
void Personal_Remove(int client, int cheat)
{
	switch (cheat)
	{
		case Cheat_Helium, Cheat_Baritone:
		{
			Personal_RefreshPitch(client);
		}
		case Cheat_Pyroland:
		{
			// dead: the flag stays set and Personal_OnSpawn gives the setting back
			if (g_bPyroApplied[client] && g_bAttrib && IsPlayerAlive(client))
			{
				int own = 0;
				if (g_bApi)
				{
					TitanAPI_GetSetting(client, "pyroVision", own);
				}
				TF2Attrib_SetByName(client, "vision opt in flags", own != 0 ? 1.0 : 0.0);
				g_bPyroApplied[client] = false;
			}
		}
		case Cheat_Disco:
		{
			g_bDiscoApplied[client] = false;
			if (IsPlayerAlive(client))
			{
				Personal_RestoreBodyColor(client);
			}
		}
	}
}

/** A colour on the disguise would tell the enemies who the Spy is. */
static bool Personal_IsDisguised(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Disguised) || TF2_IsPlayerInCondition(client, TFCond_Disguising);
}

/** The body colour titan-cosmetics applies on resupply (`cosmetics.bodyColor`, white when unset). */
static void Personal_RestoreBodyColor(int client)
{
	if (Personal_IsDisguised(client))
	{
		Titan_UncolorBody(client); // titan-cosmetics gives their own colour back when the disguise goes
		return;
	}
	int r = 255, g = 255, b = 255;
	if (g_bApi)
	{
		TitanAPI_GetInt(client, "cosmetics.bodyColor.r", r);
		TitanAPI_GetInt(client, "cosmetics.bodyColor.g", g);
		TitanAPI_GetInt(client, "cosmetics.bodyColor.b", b);
	}
	Titan_ColorBody(client, r, g, b, 255);
}

/** After a spawn: Pyrovision and the pitch again (titan-cosmetics has applied the setting first). */
void Personal_OnSpawn(int client)
{
	for (int i = 0; i < CHEAT_COUNT; i++)
	{
		if (!g_bCheatShared[i] && Cheats_PersonalActive(client, i))
		{
			Personal_Apply(client, i);
		}
	}
	// Pyroland ended while the user was dead
	if (g_bPyroApplied[client] && !Cheats_PersonalActive(client, Cheat_Pyroland))
	{
		Personal_Remove(client, Cheat_Pyroland);
	}
}

/** Disco: one rainbow step per tick (cached values only). */
void Personal_Tick()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bDiscoApplied[client] || !IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		g_iDiscoStep[client] = (g_iDiscoStep[client] + 1) % 30;
		int r = 255, g = 255, b = 255;
		if (!Personal_IsDisguised(client))
		{
			Personal_Rainbow(g_iDiscoStep[client], r, g, b);
		}
		SetEntityRenderMode(client, RENDER_NORMAL);
		SetEntityRenderColor(client, r, g, b, 255);
	}
}

/** Step 0..29 of a full hue circle as an RGB colour (full saturation and brightness). */
static void Personal_Rainbow(int step, int &r, int &g, int &b)
{
	int sector = step / 5;
	int rise = (step % 5) * 51;
	int fall = 255 - rise;
	switch (sector)
	{
		case 0:
		{
			r = 255; g = rise; b = 0;
		}
		case 1:
		{
			r = fall; g = 255; b = 0;
		}
		case 2:
		{
			r = 0; g = 255; b = rise;
		}
		case 3:
		{
			r = 0; g = fall; b = 255;
		}
		case 4:
		{
			r = rise; g = 0; b = 255;
		}
		default:
		{
			r = 255; g = 0; b = fall;
		}
	}
}

/** Helium / Baritone: the user's voice lines at the cached pitch. Runs for every sound: cached ints first. */
public Action Hook_CheatPitch(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH],
	int &entity, int &channel, float &volume, int &level, int &pitch, int &flags,
	char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	if (entity < 1 || entity > MaxClients || g_iPitch[entity] == SNDPITCH_NORMAL)
	{
		return Plugin_Continue;
	}
	if (StrContains(sample, "vo/", false) == -1)
	{
		return Plugin_Continue;
	}
	pitch = g_iPitch[entity];
	flags |= SND_CHANGEPITCH;
	return Plugin_Changed;
}

/** Midas Touch: the victim's ragdoll turns gold once the engine has made it (next frame). */
public void Event_CheatDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (victim < 1 || attacker < 1 || victim == attacker || !Cheats_IsHuman(attacker))
	{
		return;
	}
	if (!Cheats_PersonalActive(attacker, Cheat_Midas) || !IsClientInGame(victim))
	{
		return;
	}
	// The dead player's own Death Ragdoll goes before anything of the killer (#1485).
	char own[32];
	if (g_bApi && Cheats_IsHuman(victim) && TitanAPI_GetString(victim, "loadout.slots.ragdoll.function", own, sizeof(own)) && own[0] != '\0')
	{
		return;
	}
	// A Dead Ringer death is turned gold too, so the code never tells a fake death from a real one.
	RequestFrame(Frame_CheatGoldRagdoll, GetClientUserId(victim));
}

public void Frame_CheatGoldRagdoll(int userid)
{
	int victim = GetClientOfUserId(userid);
	if (victim != 0 && IsClientInGame(victim))
	{
		Titan_GoldRagdoll(victim);
	}
}
