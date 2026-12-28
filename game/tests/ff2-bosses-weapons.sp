// Part of ff2-bosses-test.sp (titantf/titan#3707): the weapons of a boss, and Epic Scout's second body.
//
// With a normal weapon in hand he is hidden and wears his body as a tf_wearable, with his shield in hand he shows his own
// model. FF2 leaves the wearable on him at each turn; titan-ff2-abilities takes it off (titantf/titan#4298).

#define SHIELD_BOSS "Epic Scout"
#define SHIELD_BODY "models/freak_fortress_2/epic/scout.mdl"
#define SHIELD_OTHER "models/weapons/c_models/c_bat.mdl"
#define SHIELD_TURNS 6      // the shield, the bat, the shield...
#define SHIELD_HOLD 0.5
#define SHIELD_WAIT 4.0

native void TF2Util_EquipPlayerWearable(int client, int wearable);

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
