// What weapons do in a fight against a Freak Fortress boss, as the players asked for it (titantf/titan#6298):
//
// - a hit with a sniper rifle shows the boss's outline to everybody for two seconds, up to eight with the charge of the
//   shot. The Machina, the Shooting Star, the Sydney Sleeper and the Hitman's Heatmaker have their own values in the
//   weapon list and give none.
// - the Disciplinary Action gives crits while it is in the hand and 0.4 seconds longer.
// - a backstab with the Conniver's Kunai gives 200 health, up to 500 over the Spy's own, and that goes down 99% slower.
// - a crit with the Market Gardener in the air shows a short text to the two players, with the sound of a double donk.
// - a backstab with any knife shows a short text to the two players (titantf/titan#7000).
// - an airblast gives the boss 12% rage, with every flamethrower.
//
// tf2x10.sp includes this file and calls Boss_MapStart, Boss_Reset, Boss_OnHurt (event player_hurt), Boss_OnBlast (event
// object_deflected) and Boss_Run.

#define OUTLINE_TIME 2.0
#define OUTLINE_MORE 6.0   // on top, with a full charge
#define FULL_CHARGE  150.0 // what a rifle's charge goes up to
#define BLAST_RAGE   12.0
#define FULL_RAGE    100.0
#define WHIP         447 // Disciplinary Action
#define WHIP_CRITS   0.4
#define WHIP_AGAIN   0.25 // the crits are renewed this often
#define GARDENER     416 // Market Gardener
#define GARDEN_SOUND "TFPlayer.DoubleDonk"
#define TEXT_Y       0.3 // of the screen, under the boss's health
#define KUNAI        356 // Conniver's Kunai
#define KUNAI_HEAL   200
#define KUNAI_MOST   500 // over the Spy's own health
#define KUNAI_DECAY  0.01 // how much of the game's own loss stays
#define KUNAI_LOSS   5 // the game never takes more than this in one step; another plugin or a respawn does

static float g_fWhip[MAXPLAYERS + 1]; // when the crits are renewed
static bool g_bWhip[MAXPLAYERS + 1]; // it was in the hand in the last step
static float g_fKunai[MAXPLAYERS + 1]; // the health a backstab gave, with its fraction; 0: none to keep
static bool g_bSeen[6]; // the log has its line of this map: outline, crits, health, garden, airblast, backstab
static Handle g_hText; // the place of the text

void Boss_MapStart()
{
	g_bSeen[0] = g_bSeen[1] = g_bSeen[2] = g_bSeen[3] = g_bSeen[4] = g_bSeen[5] = false;
	if (g_hText == null)
	{
		g_hText = CreateHudSynchronizer();
	}
	PrecacheScriptSound(GARDEN_SOUND);
}

void Boss_Reset(int client)
{
	g_fWhip[client] = 0.0;
	g_bWhip[client] = false;
	g_fKunai[client] = 0.0;
}

/** Somebody lost health: the event comes after the damage is done. */
public void Boss_OnHurt(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!cvarEnabled.BoolValue || client == 0)
	{
		return;
	}
	float left = float(event.GetInt("health"));
	if (g_fKunai[client] > left)
	{
		g_fKunai[client] = left; // damage is no decay
	}

	#if defined _FF2_included
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (attacker == 0 || attacker == client || !IsPlayerAlive(attacker) || event.GetInt("damageamount") < 1 ||
		!IsFF2Running() || FF2_GetBossIndex(client) == -1 || ShouldDisableWeapons(attacker))
	{
		return;
	}
	int weapon = GetEntPropEnt(attacker, Prop_Send, "m_hActiveWeapon");
	if (!IsValidEntity(weapon))
	{
		return;
	}
	int index = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	int custom = event.GetInt("custom");
	if (custom == TF_CUSTOM_BACKSTAB)
	{
		Boss_Tell(attacker, "You BACKSTABBED the Boss!", client, "You have been BACKSTABBED!");
		Boss_Log(5, "a backstab tells both players");
		if (index == KUNAI)
		{
			Boss_Heal(attacker);
		}
	}
	else if (index == GARDENER)
	{
		if (custom == 0 && event.GetBool("crit") && TF2_IsPlayerInCondition(attacker, TFCond_BlastJumping))
		{
			Boss_Garden(attacker, client);
		}
	}
	else if ((custom == 0 || custom == TF_CUSTOM_HEADSHOT) && Boss_Outlines(weapon, index))
	{
		// The rifle loses its charge only after the hit. Never shorter than the outline that the boss has already.
		float time = OUTLINE_TIME + OUTLINE_MORE * GetEntPropFloat(weapon, Prop_Send, "m_flChargedDamage") / FULL_CHARGE;
		if (FF2_GetClientGlow(client) < time)
		{
			FF2_SetClientGlow(client, 0.0, time);
		}
		Boss_Log(0, "a sniper rifle's hit outlines the boss");
	}
	#endif
}

/** Somebody was airblasted, or something they shot was. Freak Fortress itself gives no rage for it. */
public void Boss_OnBlast(Event event, const char[] name, bool dontBroadcast)
{
	#if defined _FF2_included
	if (!cvarEnabled.BoolValue || event.GetInt("weaponid") != 0 || !IsFF2Running()) // 0: a player
	{
		return;
	}
	// ownerid is the player who was airblasted, userid the Pyro who did it (titantf/titan#6409).
	int client = GetClientOfUserId(event.GetInt("ownerid"));
	int pyro = GetClientOfUserId(event.GetInt("userid"));
	if (client == 0 || pyro == 0 || !IsPlayerAlive(client) || ShouldDisableWeapons(pyro))
	{
		return;
	}
	int boss = FF2_GetBossIndex(client);
	float rage = boss == -1 ? FULL_RAGE : FF2_GetBossCharge(boss, 0);
	if (rage < FULL_RAGE)
	{
		FF2_SetBossCharge(boss, 0, rage + BLAST_RAGE < FULL_RAGE ? rage + BLAST_RAGE : FULL_RAGE);
		Boss_Log(4, "an airblast gives the boss rage");
	}
	#endif
}

/** Every step of a living player or robot. */
void Boss_Run(int client)
{
	if (!cvarEnabled.BoolValue || !IsPlayerAlive(client))
	{
		g_fKunai[client] = 0.0;
		return;
	}
	if (g_fKunai[client] > 0.0)
	{
		Boss_Keep(client);
	}

	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	bool whip = IsValidEntity(weapon) && GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") == WHIP;
	bool away = g_bWhip[client] && !whip; // the whole time starts at the switch
	float now = GetGameTime();
	g_bWhip[client] = whip;
	if ((!away && (!whip || now < g_fWhip[client])) || !IsFF2Running() || ShouldDisableWeapons(client))
	{
		return;
	}
	g_fWhip[client] = away ? 0.0 : now + WHIP_AGAIN;
	TF2_AddCondition(client, TFCond_CritOnDamage, WHIP_CRITS);
	Boss_Log(1, "the Disciplinary Action gives crits");
}

/** The stock rifle, its copies and the AWPer Hand: all rifles without values of their own that work another way. */
static bool Boss_Outlines(int weapon, int index)
{
	char classname[32];
	return GetEntityClassname(weapon, classname, sizeof(classname)) && StrEqual(classname, "tf_weapon_sniperrifle") &&
		index != 230 && index != 526 && index != 752 && index != 30665;
}

/** A text of one second for the player who hit the boss, and one for the boss. */
static void Boss_Tell(int client, const char[] text, int boss, const char[] bossText)
{
	SetHudTextParams(-1.0, TEXT_Y, 0.8, 255, 210, 80, 255, 0, 0.0, 0.0, 0.2);
	ShowSyncHudText(client, g_hText, text);
	ShowSyncHudText(boss, g_hText, bossText);
}

static void Boss_Garden(int client, int boss)
{
	Boss_Tell(client, "You MARKET GARDENED the Boss!", boss, "You have been MARKET GARDENED!");
	EmitGameSoundToClient(client, GARDEN_SOUND);
	EmitGameSoundToClient(boss, GARDEN_SOUND);
	Boss_Log(3, "a Market Gardener crit in the air tells both players");
}

static void Boss_Heal(int client)
{
	int health = GetClientHealth(client);
	int most = Boss_MaxHealth(client) + KUNAI_MOST;
	if (health < most)
	{
		health = health + KUNAI_HEAL < most ? health + KUNAI_HEAL : most;
		SetEntityHealth(client, health);
	}
	g_fKunai[client] = float(health);
	Boss_Log(2, "a backstab with the Kunai gives health");
}

/** The game has taken some of the health over the Spy's own: gives back 99% of it. */
static void Boss_Keep(int client)
{
	int health = GetClientHealth(client);
	if (health <= Boss_MaxHealth(client))
	{
		g_fKunai[client] = 0.0;
		return;
	}
	int lost = RoundToCeil(g_fKunai[client]) - health;
	if (lost > KUNAI_LOSS)
	{
		g_fKunai[client] = float(health);
	}
	else if (lost > 0)
	{
		g_fKunai[client] -= lost * KUNAI_DECAY;
		SetEntityHealth(client, RoundToCeil(g_fKunai[client]));
	}
}

/** With everything that the player's weapons add or take. */
static int Boss_MaxHealth(int client)
{
	return GetEntProp(GetPlayerResourceEntity(), Prop_Send, "m_iMaxHealth", _, client);
}

static void Boss_Log(int line, const char[] text)
{
	if (!g_bSeen[line])
	{
		g_bSeen[line] = true;
		LogMessage("Boss: %s (titantf/titan#6298)", text);
	}
}
