// pets_tf2: "mini" (acts.sp), a small copy of its owner: class, cosmetics, melee weapon and taunts.

/** Mini-Me: the owner's melee weapon and cosmetics on its bones, again when they change. */
void Mini_Dress(int client, int pet, int type)
{
	char models[ACT_TOY][PLATFORM_MAX_PATH], class[32];
	int count = 0, outfit = 0, who = Copy_Who(client);
	if (who == 0)
		return;
	int weapon = GetPlayerWeaponSlot(who, 2);
	if (weapon > MaxClients)
	{
		int table = FindStringTable("modelprecache"), index = GetEntProp(weapon, Prop_Send, "m_iWorldModelIndex");
		if (index > 0 && table != INVALID_STRING_TABLE && index < GetStringTableNumStrings(table))
		{
			ReadStringTable(table, index, models[0], sizeof models[]);
			if (IsModelName(models[0]))
				count = 1;
		}
	}
	int next = GetEntPropEnt(who, Prop_Data, "m_hMoveChild");
	while (next > MaxClients && count < ACT_TOY)
	{
		int child = next;
		next = GetEntPropEnt(child, Prop_Data, "m_hMovePeer");
		GetEntityClassname(child, class, sizeof class);
		if (!StrEqual(class, "tf_wearable") || (GetEntProp(child, Prop_Send, "m_fEffects") & PET_EF_NODRAW))
			continue;
		if (HasEntProp(child, Prop_Send, "m_bDisguiseWearable") && GetEntProp(child, Prop_Send, "m_bDisguiseWearable") != 0)
			continue;
		GetEntPropString(child, Prop_Data, "m_ModelName", models[count], sizeof models[]);
		if (IsModelName(models[count]))
			count++;
	}
	for (int n = 0; n < count; n++)
	{
		for (int i = 0; models[n][i] != '\0'; i++)
			outfit = outfit * 31 + models[n][i];
	}
	if (outfit == g_Act[client].outfit)
		return;
	if (count > 0 && !Parts_Room(count)) // all of it or nothing, and tried again at the next look
		return;
	g_Act[client].outfit = outfit;
	Acts_Remove(client);
	SetEntProp(pet, Prop_Send, "m_nBody", GetEntProp(who, Prop_Send, "m_nBody")); // a hat takes the class's own hat off
	for (int n = 0; n < count; n++)
	{
		if (!IsModelPrecached(models[n]) && ++g_MiniModels > ACT_MINI_MODELS)
			continue;
		if (Parts_New(client, pet, type, models[n], "", n, true) == -1)
			return;
	}
	if (count > 0)
		Acts_Done(type);
}

static bool IsModelName(const char[] model)
{
	int length = strlen(model);
	return length > 4 && StrEqual(model[length - 4], ".mdl", false) && FileExists(model, true);
}

/** The scene of a taunt starts: brings its name and player to the Mini-Me pet of that player. */
public void OnEntityCreated(int entity, const char[] classname)
{
	if (classname[0] == 'i' && entity > MaxClients && StrEqual(classname, "instanced_scripted_scene"))
		RequestFrame(Frame_Scene, EntIndexToEntRef(entity));
}

public void Frame_Scene(int ref)
{
	int scene = EntRefToEntIndex(ref);
	if (scene <= MaxClients)
		return;
	int client = GetEntPropEnt(scene, Prop_Data, "m_hOwner");
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || !TF2_IsPlayerInCondition(client, TFCond_Taunting))
		return;
	int type = PetType(client), pet = PetEntity(client);
	if (type == 0 || pet == -1 || !(g_Pet[type].acts & ACT_MINI) || Titan_IsHidden(client))
		return;
	char file[PLATFORM_MAX_PATH];
	GetEntPropString(scene, Prop_Data, "m_iszSceneFile", file, sizeof file);
	int from = FindCharInString(file, '/', true);
	int slash = FindCharInString(file, '\\', true);
	from = (slash > from ? slash : from) + 1;
	int dot = FindCharInString(file, '.', true);
	if (dot > from)
		file[dot] = '\0';

	// Most taunts have the same name as their animation; else the one for the weapon in the player's hands.
	char name[NAME_LEN];
	strcopy(name, sizeof name, file[from]);
	if (!Anim_Has(pet, name))
	{
		if (g_Act[client].taunt[0] != '\0') // only a voice line in the taunt
			return;
		int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon"), slot = 0;
		for (int i = 0; i < 3; i++)
		{
			if (weapon > MaxClients && GetPlayerWeaponSlot(client, i) == weapon)
				slot = i;
		}
		FormatEx(name, sizeof name, "taunt0%d", slot + 1);
		if (!Anim_Has(pet, name))
			strcopy(name, sizeof name, "taunt01");
	}
	strcopy(g_Act[client].taunt, NAME_LEN, name);
	Anim_Once(client, pet, name);
	g_Act[client].looped = g_Anim[client].loops;
}

/** Mini-Me stops when its owner does, and goes round while a taunt that loops goes on. */
void Mini_Taunt(int client, int pet)
{
	if (g_Act[client].taunt[0] == '\0')
		return;
	bool plays = g_Anim[client].kind == ANIM_ONCE && StrEqual(g_Anim[client].name, g_Act[client].taunt);
	if (!TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		if (plays)
			Anim_Again(client);
		g_Act[client].taunt[0] = '\0';
	}
	else if (!plays && g_Act[client].looped)
		Anim_Once(client, pet, g_Act[client].taunt);
}
