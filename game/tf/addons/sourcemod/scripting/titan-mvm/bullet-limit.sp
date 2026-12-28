// The bullet limit (titantf/titan#1453).
//
// With stacked "bullets per shot" a gun fires 5 to 20 times its bullets, several times a second. Every
// player's own game draws each of those bullets, so one gun can overload the games of everybody near it.
// Here a gun fires at most Bullets_Limit() times its normal bullets, and what is taken off goes into its
// damage: 20 times the bullets become 3 times the bullets with 6.67 times the damage each. Players and robots.
//
// It is done with two attributes on the player who holds the gun, which TF2 multiplies with the gun's own.
// The gun keeps its upgrades as bought, so the upgrade station, refunds and auto-upgrade see nothing new. TF2
// sends both to every player, whose game works out the number of bullets from them.
//
// Needs tf2attributes. Without it the limit is off, and an error line says so.
//
// Two plugins use this file: ma-weapon-bans on Machine Attacks maps and titan-mvm (titantf/titan,
// game/tf/addons/sourcemod/scripting/titan-mvm/bullet-limit.sp) on every other map of the MvM servers. Both
// copies are the same, tests/bullet-limit.sh checks it: change them together. Only one of the two may work at a
// time, or a gun would be limited twice: titan-mvm stops while ma-weapon-bans runs.
//
// The plugin that includes it has
//   float Bullets_Limit()  the most bullets per shot, as a multiple of the gun's own; 0.0 = no limit now
// and calls Bullets_Init, Bullets_ClientIn, Bullets_Forget and Bullets_End.
#if defined _ma_bullet_limit_included
 #endinput
#endif
#define _ma_bullet_limit_included

#if !defined _tf2attributes_included // titan's include has them too
native bool TF2Attrib_SetByDefIndex(int entity, int index, float value);
native Address TF2Attrib_GetByDefIndex(int entity, int index);
native bool TF2Attrib_RemoveByDefIndex(int entity, int index);
native bool TF2Attrib_ClearCache(int entity);
native float TF2Attrib_GetValue(Address attribute);

void Bullets_AskLoad()
{
	MarkNativeAsOptional("TF2Attrib_SetByDefIndex");
	MarkNativeAsOptional("TF2Attrib_GetByDefIndex");
	MarkNativeAsOptional("TF2Attrib_RemoveByDefIndex");
	MarkNativeAsOptional("TF2Attrib_ClearCache");
	MarkNativeAsOptional("TF2Attrib_GetValue");
}
#endif

#if !defined BULLETS_PRINT
	#define BULLETS_PRINT PrintToChat
	#define BULLETS_CHAT_TAG "\x07FF6B6B[Machine Attacks]\x01 "
#endif

#define BULLETS_EVERY 0.25 // seconds between two looks: an upgrade bought with the gun in hand

#define BULLETS_SLOTS 6 // weapon slots of a TF2 player

enum
{
	Bullets_Count,  // "bullets per shot bonus"
	Bullets_Damage, // "damage bonus HIDDEN"
	Bullets_Attributes
};
static const int s_BulletsIndex[Bullets_Attributes] = {45, 476};

static float g_fBulletsLimit; // Bullets_Limit() at the last look
static float g_fBulletsSet[MAXPLAYERS + 1][Bullets_Attributes];  // what is on the player from here, 0.0 = nothing
static float g_fBulletsBase[MAXPLAYERS + 1][Bullets_Attributes]; // what was there before (a robot's own)
static bool g_bBulletsTold[MAXPLAYERS + 1];
static int g_iBulletsSeen[MAXPLAYERS + 1]; // the weapon in hand at the last switch (reference), 0 = look again
static StringMap g_hBulletsLogged;

/** Guns that fire bullets. Bullets per shot does nothing for the rest, so their damage must not change. */
static const char s_BulletsGuns[][] =
{
	"tf_weapon_scattergun", "tf_weapon_soda_popper", "tf_weapon_pep_brawler_blaster", "tf_weapon_handgun_scout",
	"tf_weapon_shotgun", "tf_weapon_sentry_revenge", "tf_weapon_minigun", "tf_weapon_pistol", "tf_weapon_smg",
	"tf_weapon_charged_smg", "tf_weapon_revolver", "tf_weapon_sniperrifle"
};

static bool Bullets_Ready()
{
	return GetFeatureStatus(FeatureType_Native, "TF2Attrib_SetByDefIndex") == FeatureStatus_Available
		&& GetFeatureStatus(FeatureType_Native, "TF2Attrib_ClearCache") == FeatureStatus_Available;
}

void Bullets_Init()
{
	g_hBulletsLogged = new StringMap();
	HookEvent("player_death", Event_BulletsDeath);
	CreateTimer(BULLETS_EVERY, Timer_Bullets, _, TIMER_REPEAT);
}

static void Bullets_ReadLimit()
{
	float limit = Bullets_Limit();
	if (limit == g_fBulletsLimit)
	{
		return;
	}
	g_fBulletsLimit = limit;
	if (limit <= 0.0)
	{
		LogMessage("bullet limit off here");
	}
	else if (Bullets_Ready())
	{
		LogMessage("bullet limit on: at most %.1fx bullets per shot, the rest becomes damage", limit);
	}
	else
	{
		LogError("bullet limit OFF: tf2attributes is not running");
	}
}

void Bullets_ClientIn(int client)
{
	Bullets_Forget(client);
	g_bBulletsTold[client] = false;
	SDKHook(client, SDKHook_WeaponSwitchPost, Client_BulletsSwitchPost);
}

void Bullets_Forget(int client)
{
	for (int which = 0; which < Bullets_Attributes; which++)
	{
		g_fBulletsSet[client][which] = 0.0;
	}
	g_iBulletsSeen[client] = 0;
}

void Bullets_End()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Bullets_Restore(client);
		}
	}
}

/**
 * TF2's bots switch to the weapon they already hold in every frame (titantf/titan#3970). Only another weapon in the
 * hands needs a look at once; what else can change, Timer_Bullets sees.
 */
public void Client_BulletsSwitchPost(int client, int weapon)
{
	int active = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	int seen = active > MaxClients ? EntIndexToEntRef(active) : 0;
	if (seen == 0 || seen != g_iBulletsSeen[client])
	{
		g_iBulletsSeen[client] = seen;
		Bullets_Check(client);
	}
}

public Action Timer_Bullets(Handle timer)
{
	Bullets_ReadLimit();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Bullets_Check(client);
		}
	}
	return Plugin_Continue;
}

/** A robot's next life starts from its own attributes. */
public void Event_BulletsDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client && IsClientInGame(client))
	{
		g_iBulletsSeen[client] = 0;
		Bullets_Restore(client);
	}
}

static float Bullets_Value(int entity, int index)
{
	Address attribute = TF2Attrib_GetByDefIndex(entity, index);
	return attribute == Address_Null ? 1.0 : TF2Attrib_GetValue(attribute);
}

static bool Bullets_Same(float a, float b)
{
	return FloatAbs(a - b) < 0.001;
}

/** The player's own value: what is there now, unless that came from here. */
static float Bullets_Base(int client, int which)
{
	float now = Bullets_Value(client, s_BulletsIndex[which]);
	float ours = g_fBulletsSet[client][which];
	return ours != 0.0 && Bullets_Same(now, ours) ? g_fBulletsBase[client][which] : now;
}

static bool Bullets_IsGun(const char[] classname)
{
	if (StrEqual(classname, "tf_weapon_shotgun_building_rescue")) // the Rescue Ranger fires a bolt
	{
		return false;
	}
	for (int i = 0; i < sizeof(s_BulletsGuns); i++)
	{
		if (StrContains(classname, s_BulletsGuns[i]) == 0)
		{
			return true;
		}
	}
	return false;
}

static void Bullets_Check(int client)
{
	if (!Bullets_Ready() || !IsPlayerAlive(client))
	{
		return;
	}
	float limit = g_fBulletsLimit;
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	char classname[64];
	if (limit <= 0.0 || weapon <= MaxClients || !IsValidEntity(weapon) || !GetEntityClassname(weapon, classname, sizeof(classname))
		|| !Bullets_IsGun(classname))
	{
		Bullets_Restore(client);
		return;
	}
	float total = Bullets_Value(weapon, s_BulletsIndex[Bullets_Count]) * Bullets_Base(client, Bullets_Count);
	if (total <= limit + 0.01)
	{
		Bullets_Restore(client);
		return;
	}
	bool changed = Bullets_Put(client, Bullets_Count, limit / total);
	changed = Bullets_Put(client, Bullets_Damage, total / limit) || changed;
	if (changed)
	{
		Bullets_ClearCache(client);
		Bullets_Tell(client, classname, total, limit);
	}
}

static bool Bullets_Put(int client, int which, float factor)
{
	float base = Bullets_Base(client, which);
	float value = base * factor;
	if (g_fBulletsSet[client][which] != 0.0 && Bullets_Same(Bullets_Value(client, s_BulletsIndex[which]), value))
	{
		return false;
	}
	TF2Attrib_SetByDefIndex(client, s_BulletsIndex[which], value);
	g_fBulletsBase[client][which] = base;
	g_fBulletsSet[client][which] = value;
	return true;
}

static void Bullets_Restore(int client)
{
	bool changed = false;
	for (int which = 0; which < Bullets_Attributes; which++)
	{
		float ours = g_fBulletsSet[client][which];
		if (ours == 0.0)
		{
			continue;
		}
		g_fBulletsSet[client][which] = 0.0;
		if (!Bullets_Ready() || !Bullets_Same(Bullets_Value(client, s_BulletsIndex[which]), ours))
		{
			continue; // somebody else changed it since
		}
		if (Bullets_Same(g_fBulletsBase[client][which], 1.0))
		{
			TF2Attrib_RemoveByDefIndex(client, s_BulletsIndex[which]);
		}
		else
		{
			TF2Attrib_SetByDefIndex(client, s_BulletsIndex[which], g_fBulletsBase[client][which]);
		}
		changed = true;
	}
	if (changed)
	{
		Bullets_ClearCache(client);
	}
}

/** TF2 also remembers in each gun what the gun and its owner make together, so every gun has to work it out again. */
static void Bullets_ClearCache(int client)
{
	TF2Attrib_ClearCache(client);
	for (int slot = 0; slot < BULLETS_SLOTS; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (weapon > MaxClients && IsValidEntity(weapon))
		{
			TF2Attrib_ClearCache(weapon);
		}
	}
}

/** One log line for each robot or player class with a gun and its number of bullets, one chat line for each player. */
static void Bullets_Tell(int client, const char[] classname, float total, float limit)
{
	char who[64], key[160];
	if (IsFakeClient(client))
	{
		GetClientName(client, who, sizeof(who));
	}
	else
	{
		FormatEx(who, sizeof(who), "a player (class %d)", view_as<int>(TF2_GetPlayerClass(client)));
	}
	FormatEx(key, sizeof(key), "%s|%s|%.1f", who, classname, total);
	if (g_hBulletsLogged.SetValue(key, 1, false))
	{
		LogMessage("bullet limit: %s, %s: %.2fx bullets to %.2fx, damage x%.2f", who, classname, total, limit, total / limit);
	}
	if (!g_bBulletsTold[client] && !IsFakeClient(client))
	{
		g_bBulletsTold[client] = true;
		BULLETS_PRINT(client, "%sYour gun fires %.1fx bullets instead of %.1fx here, and each one hits x%.1f harder: same damage, and other players' games keep up.",
			BULLETS_CHAT_TAG, limit, total, total / limit);
	}
}
