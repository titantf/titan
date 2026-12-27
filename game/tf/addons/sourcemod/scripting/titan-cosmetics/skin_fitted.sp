// titan-cosmetics: the fitted skins, Civilian and Yeti (Titan+) (#1591). Their
// own models have no animations and bodies unlike any merc's, so they T-posed
// (#834). scripts/game/fitted_models.py makes one model per class from them:
// the class's own bones, animations, hitboxes and ragdoll with the character's
// mesh fitted to it. game/server/setup-golden.sh puts them on the server.
//
// The menu and the saved choice keep one value for every class, the
// character's own model path; SkinFitted_Resolve turns it into the class's
// model when the skin goes on. A class whose files are not on the server is
// not offered the skin.

#define SKIN_FITTED_CIVILIAN 0

static const char s_sSkin[][] = { "models/player/civilian/civilian.mdl", "models/player/items/taunts/yeti/yeti.mdl" };
static const char s_sName[][] = { "Civilian", "Yeti" };
/** <base><class file>.mdl */
static const char s_sBase[][] = { "models/player/civilian/civilian_", "models/titan/yeti/yeti_" };
static const char s_sCivilianMaterials[] = "materials/models/player/civilian_vip";
/** The class's model is on this server and precached (this map). In the downloads table when it was worn lately: skin_offered.sp. */
static bool s_bReady[sizeof(s_sSkin)][10];

void SkinFitted_OnMapStart()
{
	char model[PLATFORM_MAX_PATH];
	for (int kind = 0; kind < sizeof(s_sSkin); kind++)
	{
		int ready = 0;
		bool offered = false;
		bool materials = kind != SKIN_FITTED_CIVILIAN || DirExists(s_sCivilianMaterials, true);
		for (int cls = 1; cls < sizeof(s_bReady[]); cls++)
		{
			SkinFitted_Model(kind, cls, model, sizeof(model));
			s_bReady[kind][cls] = materials && FileExists(model, true) && PrecacheModel(model, true) > 0;
			if (s_bReady[kind][cls])
			{
				offered = SkinOffered_Model(model, s_sSkin[kind], cls) || offered;
				ready++;
			}
		}
		if ((offered || ready < 9) && kind == SKIN_FITTED_CIVILIAN)
		{
			Titan_AddFolderDownloads(s_sCivilianMaterials);
		}
		if (ready < 9 && kind == SKIN_FITTED_CIVILIAN)
		{
			// Shown only on a class without its own model (SkinFitted_Resolve).
			Titan_AddModelDownloads(s_sSkin[kind]);
		}
		LogMessage("%s skin: %d of 9 class models ready.", s_sName[kind], ready);
	}
}

static void SkinFitted_Model(int kind, int cls, char[] model, int size)
{
	FormatEx(model, size, "%s%s.mdl", s_sBase[kind], g_sClassFile[cls]);
}

/** Which fitted skin a menu value is, -1 for any other skin. */
int SkinFitted_Kind(const char[] skin)
{
	for (int kind = 0; kind < sizeof(s_sSkin); kind++)
	{
		if (StrEqual(skin, s_sSkin[kind], false))
		{
			return kind;
		}
	}
	return -1;
}

bool SkinFitted_Ready(int kind, int cls)
{
	return cls >= 1 && cls <= 9 && s_bReady[kind][cls];
}

/** A fitted skin's menu value in `model` becomes the class's model; any other value stays. */
void SkinFitted_Resolve(char[] model, int size, int cls)
{
	int kind = SkinFitted_Kind(model);
	if (kind != -1 && SkinFitted_Ready(kind, cls))
	{
		SkinFitted_Model(kind, cls, model, size);
	}
}

/** `model` is this class's own fitted model, so it merges onto the class's bones. */
bool SkinFitted_IsModelOf(const char[] model, int cls)
{
	char fitted[PLATFORM_MAX_PATH];
	for (int kind = 0; kind < sizeof(s_sSkin); kind++)
	{
		if (!SkinFitted_Ready(kind, cls))
		{
			continue;
		}
		SkinFitted_Model(kind, cls, fitted, sizeof(fitted));
		if (StrEqual(model, fitted, false))
		{
			return true;
		}
	}
	return false;
}
