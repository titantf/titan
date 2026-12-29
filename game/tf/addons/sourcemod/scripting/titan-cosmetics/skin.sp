// titan-cosmetics: the skin changer menu (legacy titan/misc/skin.sp, §16 rows
// 3–12). One model per class; free skins for everyone, Titan+ skins and
// "Random" for Titan+. The choice is saved with `cosmetics.set {kind:"skin",
// class, value}` (the server rejects unknown classes instead of writing the
// scout column). The menu lists only the skins that fit the current class
// (Skin_Fits, skin_data.sp): a skin built on another class's skeleton moved
// wrongly on it (#716). A pick or a clear shows at once, on the current class,
// without a respawn (skin_apply.sp). "Golden" (#1346) and "Ice" (#1487), Titan+
// and every class, are no menu model paths: the class's own statue models, with
// hats and weapons to match (skin_statue.sp). "Silver" (#1677) is the third one.
// "Fox Tail" (#368), Titan+ and every class, is no body at all: a tail on the
// player's own (skin_tail.sp). The menu: skin_menu.sp.

#define SKIN_GOLDEN "Golden"
#define SKIN_ICE "Ice"
#define SKIN_SILVER "Silver"
#define SKIN_FOX_TAIL "Fox Tail"
/** The statue skins: indexes of the g_*Statue* tables. */
#define STATUE_GOLD 0
#define STATUE_ICE 1
#define STATUE_SILVER 2

char g_sStatueSkin[][] = { SKIN_GOLDEN, SKIN_ICE, SKIN_SILVER };
/** What hats and weapons are tinted (skin_copy.sp). Gold: the shade of TF2's Australium, as the body (titan/gold-body, #1659). */
int g_iStatueTint[][] = { { 190, 146, 38 }, { 120, 190, 255 }, { 225, 232, 245 } };

/** Readies the models of the skins that are no menu model paths, and their downloads. */
void Skin_OnMapStart()
{
	SkinStatue_OnMapStart();
	SkinCast_OnMapStart();
	SkinFitted_OnMapStart();
	SkinTail_OnMapStart();
}

void Skin_Init()
{
	static const char aliases[][] = { "sm_mm", "sm_model", "sm_models", "sm_skin", "sm_skins", "sm_char", "sm_character", "sm_characters" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_Skins, "Open the skin changer, or pick a skin: sm_skin [name]");
	}
	SkinMenu_Init();
}

void Skin_Reset(int client)
{
	SkinMenu_Reset(client);
	SkinApply_Reset(client);
}

/**
 * The saved skin of the current class when the menu still offers it on that
 * class, else "" (default). A skin that is not on the menu or does not fit the
 * class (#716) is not applied to players who had saved it.
 */
void Skin_Current(int client, char[] model, int size)
{
	int cls = Skin_ClassIndex(client);
	strcopy(model, size, g_sSkins[client][cls]);
	if (model[0] == '\0' || Skin_IsSpecial(model))
	{
		return;
	}
	if (!Skin_Fits(model, cls))
	{
		model[0] = '\0';
	}
}

/** "Random", a statue skin or the Fox Tail: a menu value that is not a model path. */
bool Skin_IsSpecial(const char[] model)
{
	return StrEqual(model, "Random") || Skin_Statue(model) != -1 || SkinTail_Is(model);
}

/** STATUE_GOLD, STATUE_ICE, STATUE_SILVER, or -1 for any other skin. */
int Skin_Statue(const char[] model)
{
	for (int i = 0; i < sizeof(g_sStatueSkin); i++)
	{
		if (StrEqual(model, g_sStatueSkin[i]))
		{
			return i;
		}
	}
	return -1;
}

/** The skeleton class of a listed skin, 0 for its own, -1 when it is not listed. */
int Skin_NativeClass(const char[] model, bool &plus)
{
	for (int i = 0; i < sizeof(g_sSkinFree); i++)
	{
		if (StrEqual(model, g_sSkinFree[i], false))
		{
			plus = false;
			return g_iSkinFreeClass[i];
		}
	}
	for (int i = 0; i < sizeof(g_sSkinPlus); i++)
	{
		if (StrEqual(model, g_sSkinPlus[i], false))
		{
			plus = true;
			return g_iSkinPlusClass[i];
		}
	}
	return -1;
}

/** The menu offers this skin on this class: a free skin on its own class, a Titan+ skin on any, a fitted one where it has its model. */
bool Skin_Fits(const char[] model, int cls)
{
	int fitted = SkinFitted_Kind(model);
	if (fitted != -1)
	{
		return SkinFitted_Ready(fitted, cls);
	}
	bool plus = false;
	int skeleton = Skin_NativeClass(model, plus);
	return skeleton != -1 && (plus || skeleton == cls);
}

/** The skin is built on this class's skeleton, so it can be merged onto the class model's bones. */
bool Skin_BonesMatch(const char[] model, int cls)
{
	bool plus = false;
	return Skin_NativeClass(model, plus) == cls || SkinFitted_IsModelOf(model, cls);
}

/** The player's class, 1 (Scout) when it has none yet: a player still connecting has no entity to read. */
int Skin_ClassIndex(int client)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return 1;
	}
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	return (cls >= 1 && cls <= 9) ? cls : 1;
}

/** "Random": one of the skins that fit the class, free or Titan+. False when none fits. */
bool Skin_PickRandom(int cls, char[] model, int size)
{
	int fits[sizeof(g_sSkinFree) + sizeof(g_sSkinPlus)];
	int count = 0;
	for (int i = 0; i < sizeof(g_sSkinFree); i++)
	{
		if (Skin_Fits(g_sSkinFree[i], cls))
		{
			fits[count++] = i;
		}
	}
	for (int i = 0; i < sizeof(g_sSkinPlus); i++)
	{
		if (Skin_Fits(g_sSkinPlus[i], cls))
		{
			fits[count++] = sizeof(g_sSkinFree) + i;
		}
	}
	if (count == 0)
	{
		return false;
	}
	int pick = fits[GetRandomInt(0, count - 1)];
	if (pick < sizeof(g_sSkinFree))
	{
		strcopy(model, size, g_sSkinFree[pick]);
	}
	else
	{
		strcopy(model, size, g_sSkinPlus[pick - sizeof(g_sSkinFree)]);
	}
	return true;
}

void Skin_Set(int client, const char[] model, const char[] name)
{
	int cls = Skin_ClassIndex(client);
	if (model[0] != '\0' && !Skin_IsSpecial(model) && !Skin_Fits(model, cls))
	{
		Cosmetics_Reply(client, "That skin does not fit %s.", g_sClassNames[cls]);
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "skin");
	payload.SetString("class", g_sClassKeys[cls]);
	payload.SetString("value", model);
	JSONObject patch = new JSONObject();
	patch.SetString(g_sClassKeys[cls], model);
	bool ok = Cosmetics_Emit(client, payload, "cosmetics.skins", patch);
	delete payload;
	delete patch;
	if (!ok)
	{
		Cosmetics_Reply(client, "Your skin could not be saved right now.");
		return;
	}
	strcopy(g_sSkins[client][cls], SKIN_VALUE_MAX, model);
	SkinOffered_Note(model, cls);
	if (model[0] == '\0')
	{
		Cosmetics_Reply(client, "Removed skin for %s.", g_sClassNames[cls]);
	}
	else
	{
		Cosmetics_Reply(client, "Changed skin to \"%s\" for %s.", name, g_sClassNames[cls]);
		SkinOffered_Tell(client, model, cls);
	}
	// On (or off) now, on the current class; a dead, disguised or cloaked player gets it once that ends.
	SkinApply_Refresh(client, true);
	if (model[0] == '\0' || SkinApply_Showing(client))
	{
		return;
	}
	if (!IsPlayerAlive(client))
	{
		Cosmetics_Reply(client, "It shows on %s when you spawn.", g_sClassNames[cls]);
	}
	else if (SkinApply_SpyHides(client))
	{
		Cosmetics_Reply(client, "It shows when your disguise or cloak ends.");
	}
	else if (SkinApply_Allowed(client) && SkinApply_ForeignModel(client))
	{
		Cosmetics_Reply(client, "It shows on your next spawn: another model is on you right now.");
	}
}

/**
 * Reads the player's cosmetics again. A pick saved on the website, or an answer that came after the spawn, shows at once
 * when it changed the skin of the current class.
 */
void Skin_Reload(int client)
{
	char before[SKIN_VALUE_MAX], after[SKIN_VALUE_MAX];
	Skin_Current(client, before, sizeof(before));
	bool first = !g_Cos[client].loaded;
	Cosmetics_Load(client);
	if (first)
	{
		// The spawn had no colour yet (#4741). Before the skin, as at a spawn; a colour of another plugin stays.
		Skin_OnDisguise(client, false);
	}
	Skin_Current(client, after, sizeof(after));
	if (!StrEqual(before, after))
	{
		SkinApply_Refresh(client, true);
	}
}

/** Legacy Skin_PIA + Client_ApplySkin: body colour and the skin of the current class on every spawn and resupply. */
void Skin_OnInventory(int client)
{
	SkinCopy_RemoveFor(client, SKIN_END_LOADOUT);
	if (SkinApply_Allowed(client) && GetEntProp(client, Prop_Send, "m_bInUpgradeZone") == 0)
	{
		Skin_PaintBody(client);
	}
	SkinApply_Refresh(client, true);
	SkinSlender_OnInventory(client);
}

/** The body colour the player chose (white when none). Plain on a disguise: the enemies would see a coloured teammate (#3996). */
void Skin_PaintBody(int client)
{
	if (SkinApply_Disguised(client))
	{
		Titan_UncolorBody(client);
		return;
	}
	Titan_ColorBody(client, g_Cos[client].bodyR, g_Cos[client].bodyG, g_Cos[client].bodyB, 255);
}

/** A disguise starts or ends: the body colour goes or comes back. A colour that another plugin or a statue skin put on stays. */
void Skin_OnDisguise(int client, bool on)
{
	int own[3], now[4];
	own[0] = g_Cos[client].bodyR;
	own[1] = g_Cos[client].bodyG;
	own[2] = g_Cos[client].bodyB;
	if (!SkinApply_Allowed(client) || (own[0] == 255 && own[1] == 255 && own[2] == 255))
	{
		return;
	}
	GetEntityRenderColor(client, now[0], now[1], now[2], now[3]);
	for (int i = 0; i < sizeof(own); i++)
	{
		if (now[i] != (on ? own[i] : 255))
		{
			return;
		}
	}
	if (now[3] == 255)
	{
		Skin_PaintBody(client);
	}
}
