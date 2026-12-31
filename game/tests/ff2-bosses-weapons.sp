// Part of ff2-bosses-test.sp (titantf/titan#3707): the weapons of a boss, Epic Scout's second body, and
// the Blitzkrieg's damage and rockets.
//
// With a normal weapon in hand he is hidden and wears his body as a tf_wearable, with his shield in hand he shows his own
// model. FF2 leaves the wearable on him at each turn; titan-ff2-abilities takes it off (titantf/titan#4298).

#include <tf2attributes>

#define SHIELD_BOSS "Epic Scout"
#define SHIELD_BODY "models/freak_fortress_2/epic/scout.mdl"
#define SHIELD_OTHER "models/weapons/c_models/c_bat.mdl"
#define SHIELD_TURNS 6      // the shield, the bat, the shield...
#define SHIELD_HOLD 0.5
#define SHIELD_WAIT 4.0

native void TF2Util_EquipPlayerWearable(int client, int wearable);

ConVar g_cvX10Bots;
int g_iTurn;
float g_flNotHeld; // when the weapon of this turn was last not in his hand
bool g_bBodies;
char g_sBodies[160];
int g_iOther;      // a wearable that must stay

int Weapons(int client)
{
	int count = 0;
	for (int slot = 0; slot < 6; slot++)
	{
		count += GetPlayerWeaponSlot(client, slot) != -1 ? 1 : 0;
	}
	return count;
}

int Held(int client)
{
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	return weapon == -1 ? -1 : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
}

/** The lines for x10 in vsh_.cfg. */
void X10_Config()
{
	ServerCommand("tf2x10_enabled 1");
	ServerCommand("tf2x10_healthcap 2100");
	ServerCommand("tf2x10_includebots %d", g_cvX10Bots.IntValue);
	ServerCommand("sm_tf2x10_setmod vshff2");
}

/** Whether one of the weapons got this value from the x10 list, which writes it on the weapon itself. */
bool X10_Has(int client, char[] name)
{
	for (int slot = 0; slot < 6; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (weapon != -1 && TF2Attrib_GetByName(weapon, name) != Address_Null)
		{
			return true;
		}
	}
	return false;
}

/** The x10 list has the first value for the melee weapon of every class, the second one for rocket and grenade launchers. */
void X10_Check(int boss, int player)
{
	Check(X10_Has(player, "weapon_allow_inspect"), "%s: the robot on the players' team has x10 weapons", g_sName);
	Check(!X10_Has(boss, "minicrits become crits") && !X10_Has(boss, "weapon_allow_inspect"), "%s: the boss has no x10 weapons", g_sName);
}

/** Whether this boss has the shield. Puts one more wearable on him, made as FF2 makes the body but with another model. */
bool Shield_Start(int boss)
{
	if (!StrEqual(g_sName, SHIELD_BOSS))
	{
		return false;
	}
	g_iTurn = 0;
	g_flNotHeld = GetGameTime();
	g_bBodies = true;
	g_sBodies[0] = '\0';
	g_iOther = INVALID_ENT_REFERENCE;
	int other = CreateEntityByName("tf_wearable");
	if (other != -1)
	{
		SetEntProp(other, Prop_Send, "m_nModelIndex", PrecacheModel(SHIELD_OTHER));
		DispatchSpawn(other);
		SetEntProp(other, Prop_Send, "m_bValidatedAttachedEntity", true);
		TF2Util_EquipPlayerWearable(boss, other);
		g_iOther = EntIndexToEntRef(other);
	}
	return true;
}

int Shield_Weapon(int boss)
{
	return GetPlayerWeaponSlot(boss, g_iTurn % 2 == 0 ? TFWeaponSlot_Primary : TFWeaponSlot_Melee);
}

/** For OnPlayerRunCmd: the weapon to take in the hand, 0 for none. */
int Shield_Switch(int boss)
{
	int weapon = Shield_Weapon(boss);
	return weapon > 0 && weapon != GetEntPropEnt(boss, Prop_Send, "m_hActiveWeapon") ? weapon : 0;
}

/** Counts the bodies at each turn. True after the last one. */
bool Shield_Step(int boss)
{
	int weapon = Shield_Weapon(boss);
	bool held = weapon > 0 && weapon == GetEntPropEnt(boss, Prop_Send, "m_hActiveWeapon");
	if (!held)
	{
		g_flNotHeld = GetGameTime();
	}
	if (Waited() < SHIELD_WAIT && GetGameTime() - g_flNotHeld < SHIELD_HOLD)
	{
		return false;
	}
	bool shield = g_iTurn % 2 == 0;
	int bodies = Bodies(boss);
	g_bBodies = g_bBodies && held && bodies == (shield ? 0 : 1);
	Format(g_sBodies, sizeof(g_sBodies), "%s%s%s%s %d", g_sBodies, g_iTurn == 0 ? "" : ", ", shield ? "shield" : "bat",
		held ? "" : " not in hand", bodies);
	g_iTurn++;
	if (g_iTurn < SHIELD_TURNS)
	{
		g_flNotHeld = GetGameTime();
		Go(Phase_Shield);
		return false;
	}
	Check(g_bBodies, "%s: wears one body with the bat in hand and none with the shield (%s)", g_sName, g_sBodies);
	int other = EntRefToEntIndex(g_iOther);
	bool stays = other != -1 && GetEntPropEnt(other, Prop_Send, "m_hOwnerEntity") == boss;
	Check(stays, "%s: keeps a wearable that is not his body", g_sName);
	if (stays)
	{
		TF2_RemoveWearable(boss, other);
	}
	return true;
}

int Bodies(int boss)
{
	int model = PrecacheModel(SHIELD_BODY);
	int count = 0;
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == boss && GetEntProp(entity, Prop_Send, "m_nModelIndex") == model)
		{
			count++;
		}
	}
	return count;
}

// The Blitzkrieg's config: "critmulti" "0.5", "damage" "1.4" when he loses a life, and a pattern for each launcher but one.
#define BLITZ_BOSS "The Blitzkrieg"
#define BLITZ_CRIT 0.5
#define BLITZ_LIFE 1.4

native void FF2R_DoBossSlot(int boss, int low, int high = -2147483647);
native float TF2CustAttr_GetFloat(int entity, const char[] name, float normal = 0.0);

enum struct Pattern
{
	int index;
	char name[32];
	float value;
}

float g_flHit; // the last damage to the lone player

float Blitz_Hit(int boss, int player, int damagetype)
{
	g_flHit = 0.0;
	SDKHooks_TakeDamage(player, boss, boss, 100.0, damagetype, -1, _, _, false);
	SetEntityHealth(player, HEALTH);
	return g_flHit;
}

void Blitz_Check(int boss, int player)
{
	Blitz_Pattern(boss);
	float normal = Blitz_Hit(boss, player, DMG_BULLET);
	float crit = Blitz_Hit(boss, player, DMG_BULLET | DMG_CRIT);
	FF2R_DoBossSlot(boss, -1); // what he does when he loses a life
	float life = Blitz_Hit(boss, player, DMG_BULLET);
	float ratio = normal > 0.0 ? crit / normal : 0.0;
	// TF2 makes a crit three times as strong, after or before this is measured.
	Check(FloatAbs(ratio - BLITZ_CRIT) < 0.05 || FloatAbs(ratio - 3.0 * BLITZ_CRIT) < 0.05,
		"%s: his crits do %.1f times the usual damage (%.0f, crit %.0f)", g_sName, BLITZ_CRIT, normal, crit);
	Check(normal > 0.0 && FloatAbs(life / normal - BLITZ_LIFE) < 0.05, "%s: does %.1f times the damage after he loses a life (%.0f, then %.0f)",
		g_sName, BLITZ_LIFE, normal, life);
}

void Blitz_Pattern(int boss)
{
	static const Pattern patterns[] = {
		{ 127, "danmaku speedup", 1.5 }, { 237, "danmaku gravity", 1000.0 }, { 414, "danmaku clock", 360.0 },
		{ 513, "danmaku ring", 360.0 }, { 730, "danmaku drunk", 10.0 }, { 1085, "danmaku split", 30.0 },
		{ 1104, "danmaku deviation", 15.0 }
	};
	int weapon = GetPlayerWeaponSlot(boss, TFWeaponSlot_Primary);
	int index = weapon == -1 ? -1 : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	bool there = GetFeatureStatus(FeatureType_Native, "TF2CustAttr_GetFloat") == FeatureStatus_Available;
	Check(there, "%s: FF2 has a place for his rocket patterns", g_sName);
	for (int i = 0; i < sizeof(patterns); i++)
	{
		if (patterns[i].index == index)
		{
			float value = there ? TF2CustAttr_GetFloat(weapon, patterns[i].name, 0.0) : 0.0;
			Check(value == patterns[i].value, "%s: launcher %d has \"%s\" %.1f (%.1f)", g_sName, index, patterns[i].name, patterns[i].value, value);
			return;
		}
	}
	LogMessage("BO look: %s: launcher %d has no pattern of its own", g_sName, index);
}
