// titan-server: stops hits that cause each other without end, and logs what they were (titantf/titan#2837).
//
// On 26 Dec 2026 an MvM server crashed in a wave with its stack full, inside a plugin's hook for damage. Something dealt
// damage from inside damage, again and again; the dump does not say what. Here each hit on a player or robot is counted
// while it runs. A hit that is more than HITLOOP_LIMIT deep is blocked, with the rest of its chain, so the server stays
// up, and the log gets the last steps: who hit whom, with what. No names: slots only.
//
// The log of 27 Dec showed one source: a player and a robot, both with the Reflect power-up, sent one
// hit back and forth. TF2 marks such a hit (TF_CUSTOM_RUNE_REFLECT), so one that starts inside another one is blocked at
// once: a hit goes back once.

/** Seconds between two reports. A loop that starts again each frame is still stopped each time. */
#define HITLOOP_LOG_SECONDS 60.0
/** The last steps in the log: enough to see a loop of two or three hits repeat. */
#define HITLOOP_STEPS 6
/** Seconds between two log lines about reflected hits: with two such players it happens at every shot. */
#define HITLOOP_REFLECT_SECONDS 3600.0

int g_iHitVictim[HITLOOP_LIMIT + 1];
int g_iHitAttacker[HITLOOP_LIMIT + 1];
int g_iHitInflictor[HITLOOP_LIMIT + 1];
int g_iHitWeapon[HITLOOP_LIMIT + 1];
int g_iHitType[HITLOOP_LIMIT + 1];
int g_iHitCustom[HITLOOP_LIMIT + 1];
float g_flHitDamage[HITLOOP_LIMIT + 1];
float g_flHitLoopLogged = -HITLOOP_LOG_SECONDS;   // GetEngineTime()
int g_iHitLoops;                                  // stopped since the last report
float g_flReflectLogged = -HITLOOP_REFLECT_SECONDS;
int g_iReflects;                                  // stopped since the last line about them

void HitLoop_Init()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			HitLoop_OnClientPutInServer(client);
		}
	}
	LogMessage("Hit loops: hits more than %d deep inside each other are stopped and logged, a reflected hit is not reflected again", HITLOOP_LIMIT);
}

void HitLoop_OnClientPutInServer(int client)
{
	// Hooked twice, a hit would count twice.
	SDKUnhook(client, SDKHook_OnTakeDamage, HitLoop_OnTakeDamage);
	SDKUnhook(client, SDKHook_OnTakeDamagePost, HitLoop_OnTakeDamagePost);
	SDKHook(client, SDKHook_OnTakeDamage, HitLoop_OnTakeDamage);
	SDKHook(client, SDKHook_OnTakeDamagePost, HitLoop_OnTakeDamagePost);
}

void HitLoop_OnGameFrame()
{
	HitLoop_Reset();
}

public Action HitLoop_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon,
	float damageForce[3], float damagePosition[3], int damagecustom)
{
	HitLoopStep step = HitLoop_Enter(damagecustom == TF_CUSTOM_RUNE_REFLECT);
	if (step == HitLoop_Block)
	{
		return Plugin_Handled;
	}
	if (step == HitLoop_Reflected)
	{
		HitLoop_LogReflect();
		return Plugin_Handled;
	}
	int at = g_iHitDepth - 1;
	g_iHitVictim[at] = victim;
	g_iHitAttacker[at] = attacker;
	g_iHitInflictor[at] = inflictor;
	g_iHitWeapon[at] = weapon;
	g_iHitType[at] = damagetype;
	g_iHitCustom[at] = damagecustom;
	g_flHitDamage[at] = damage;
	if (step == HitLoop_Fine)
	{
		return Plugin_Continue;
	}
	HitLoop_Log(at);
	return Plugin_Handled;
}

public void HitLoop_OnTakeDamagePost(int victim, int attacker, int inflictor, float damage, int damagetype, int weapon,
	const float damageForce[3], const float damagePosition[3], int damagecustom)
{
	HitLoop_Leave();
}

static void HitLoop_LogReflect()
{
	g_iReflects++;
	float now = GetEngineTime();
	if (now - g_flReflectLogged < HITLOOP_REFLECT_SECONDS)
	{
		return;
	}
	g_flReflectLogged = now;
	LogMessage("Reflected hit stopped: it was about to be reflected again (%d since the last line, at most one line an hour)", g_iReflects);
	g_iReflects = 0;
}

static void HitLoop_Log(int last)
{
	g_iHitLoops++;
	float now = GetEngineTime();
	if (now - g_flHitLoopLogged < HITLOOP_LOG_SECONDS)
	{
		return;
	}
	g_flHitLoopLogged = now;
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogMessage("Hit loop stopped on %s: hits %d deep inside each other (%d stopped since the last report), the first and the last %d:",
		map, last + 1, g_iHitLoops, HITLOOP_STEPS);
	g_iHitLoops = 0;
	HitLoop_LogStep(0);
	for (int at = last - HITLOOP_STEPS + 1; at <= last; at++)
	{
		HitLoop_LogStep(at);
	}
}

static void HitLoop_LogStep(int at)
{
	char victim[64], attacker[64], inflictor[64], weapon[64];
	HitLoop_Describe(g_iHitVictim[at], victim, sizeof(victim));
	HitLoop_Describe(g_iHitAttacker[at], attacker, sizeof(attacker));
	HitLoop_Describe(g_iHitInflictor[at], inflictor, sizeof(inflictor));
	HitLoop_Describe(g_iHitWeapon[at], weapon, sizeof(weapon));
	LogMessage("Hit loop step %d: %s hits %s, inflictor %s, weapon %s, damage %.1f, type 0x%x, custom %d",
		at + 1, attacker, victim, inflictor, weapon, g_flHitDamage[at], g_iHitType[at], g_iHitCustom[at]);
}

/** "bot 12 class 7", "tf_weapon_rocketlauncher item 228": enough to find the source, no names. */
static void HitLoop_Describe(int entity, char[] text, int size)
{
	if (entity > 0 && entity <= MaxClients)
	{
		if (IsClientInGame(entity))
		{
			FormatEx(text, size, "%s %d class %d", IsFakeClient(entity) ? "bot" : "player", entity, view_as<int>(TF2_GetPlayerClass(entity)));
		}
		else
		{
			FormatEx(text, size, "slot %d", entity);
		}
		return;
	}
	if (entity == -1 || !IsValidEntity(entity))
	{
		strcopy(text, size, "none");
		return;
	}
	GetEntityClassname(entity, text, size);
	if (HasEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"))
	{
		Format(text, size, "%s item %d", text, GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"));
	}
}
