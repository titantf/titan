// titan-cosmetics: a smooth gold for the weapons that have no Australium look
// (titantf/titan#1659).
//
// They had the Golden Wrench's metal: that wrench's texture on a model it was not
// made for, with hard, dark reflections, so it looked jagged. One of TF2's own war
// paints (number 211) is one plain light colour. In the skin's gold tint it is a
// smooth gold. No download: every player has the paint.
//
// The player's game takes the paint from the item of the copy (skin_copy.sp), and
// only an item the paint was made for has it. So the copy is made as such an item
// and shows the weapon's model:
//  - A model with this paint of its own: made as that very weapon, drawn in full.
//  - Any other model: made as the Knife, whose paint lies on it best of all. It was
//    not made for the model, so it has a few dark spots. Drawn see-through over the
//    weapon in its gold tint, it hides the weapon's own colours and the spots both.
//
// The game does not tint the first person view, and without the tint no paint of TF2
// is gold. There the copy keeps the wrench's metal (SkinWeapons_Look).
//
// Off with `titan_gold_stock 0` and without tf2attributes (HK Idle): the metal then.

/** The war paint, its two attributes, and the wear without a scratch ("Factory New"). */
#define SKIN_PAINT_KIT 211
#define SKIN_ATTRIB_PAINT 834 // whole number
#define SKIN_ATTRIB_WEAR 725
#define SKIN_PAINT_WEAR 0.2
/** The Knife, for a model without a paint of its own, and how much of the weapon it hides (of 255). */
#define SKIN_PAINT_KNIFE 194
#define SKIN_PAINT_THIN 153

/** Every weapon model that has the paint and no Australium look, and the item that brings it. */
static const char s_sPaintModel[][] = {
	"c_amputator", "c_atom_launcher", "c_back_scratcher", "c_battleaxe", "c_bazaar_sniper", "c_claidheamohmor",
	"c_crusaders_crossbow", "c_degreaser", "c_demo_cannon", "c_demo_sultan_sword", "c_detonator", "c_gatling_gun",
	"c_holymackerel", "c_jag", "c_lochnload", "c_pistol", "c_powerjack", "c_quadball",
	"c_reserve_shooter", "c_revolver", "c_riding_crop", "c_russian_riot", "c_scimitar", "c_scorch_shot",
	"c_shortstop", "c_shotgun", "c_soda_popper", "c_tele_shotgun", "c_trenchgun", "c_ubersaw", "c_winger_pistol",
};
static const int s_iPaintItem[sizeof(s_sPaintModel)] = {
	304, 1104, 326, 172, 402, 327,
	305, 215, 996, 404, 351, 312,
	221, 329, 308, 209, 214, 1151,
	415, 210, 447, 425, 401, 740,
	220, 199, 448, 997, 1153, 37, 449,
};

/** Weapons without TF2's own gold are painted; else they get the wrench's metal. */
bool SkinPaint_On()
{
	return g_bAttrib && SkinStock_On();
}

/** The item a copy of `entity`, which shows the model of index `model`, is made as, and how solid it is drawn (of 255). */
int SkinPaint_Item(int entity, int model, int &alpha)
{
	char path[PLATFORM_MAX_PATH];
	alpha = 255;
	if (SkinCast_Path(entity, model, path, sizeof(path)))
	{
		int name = FindCharInString(path, '/', true) + 1;
		int dot = FindCharInString(path, '.', true);
		if (dot > name)
		{
			path[dot] = '\0';
		}
		for (int i = 0; i < sizeof(s_sPaintModel); i++)
		{
			if (StrEqual(path[name], s_sPaintModel[i]))
			{
				return s_iPaintItem[i];
			}
		}
	}
	alpha = SKIN_PAINT_THIN;
	return SKIN_PAINT_KNIFE;
}

/** The paint on a new copy that was made as the item of SkinPaint_Item, before any client has seen it. */
void SkinPaint_Put(int copy)
{
	TF2Attrib_SetByDefIndex(copy, SKIN_ATTRIB_PAINT, view_as<float>(SKIN_PAINT_KIT));
	TF2Attrib_SetByDefIndex(copy, SKIN_ATTRIB_WEAR, SKIN_PAINT_WEAR);
}

/** `copy` can show `source` with the model of index `model`: it is the right item, as solid as it should be. An item on the player can not change. */
bool SkinPaint_Fits(int copy, int source, int model)
{
	int alpha, color[4];
	int item = SkinPaint_Item(source, model, alpha);
	GetEntityRenderColor(copy, color[0], color[1], color[2], color[3]);
	return GetEntProp(copy, Prop_Send, "m_iItemDefinitionIndex") == item && color[3] == alpha;
}

/** `copy` shows the model of index `model` of `source` in the paint: read back from the copy. */
bool SkinPaint_Draws(int copy, int source, int model)
{
	int shown = GetEntProp(copy, Prop_Send, "m_nModelIndexOverrides", _, 0);
	if (shown == 0)
	{
		shown = GetEntProp(copy, Prop_Send, "m_nModelIndex");
	}
	if (shown != model || !SkinPaint_Fits(copy, source, model))
	{
		return false;
	}
	Address paint = TF2Attrib_GetByDefIndex(copy, SKIN_ATTRIB_PAINT);
	return paint != Address_Null && view_as<int>(TF2Attrib_GetValue(paint)) == SKIN_PAINT_KIT;
}
