// titan-cosmetics: weapons that are worn, under a statue skin (titantf/titan#1549,
// skin_weapons.sp): boots, shields, the Razorback and backpacks. They get the
// skin's tint, and on a golden player a gold copy (skin_paint.sp), one entity each.

/** Most weapons a player wears at once: a Demoman's boots and shield. */
#define SKIN_WORN_MAX 2

/** What is worn in a weapon's place, and what hangs on a weapon (a Botkiller's head, festive lights). */
static const char s_sWorn[][] = { "tf_wearable", "tf_wearable_vm", "tf_wearable_demoshield", "tf_wearable_razorback" };
#define SKIN_WORN_SHIELDS 2 // from here on every one is a weapon

/** Everything the player wears in a weapon's place, or that hangs on a weapon, in this colour. */
void SkinWorn_Color(int client, int r, int g, int b)
{
	for (int i = 0; i < sizeof(s_sWorn); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, s_sWorn[i])) != -1)
		{
			if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && !SkinCopy_Owns(client, entity)
				&& (SkinWorn_IsWeapon(entity, i)
					|| GetEntPropEnt(entity, Prop_Send, "m_hWeaponAssociatedWith") != -1))
			{
				SetEntityRenderMode(entity, RENDER_NORMAL);
				SetEntityRenderColor(entity, r, g, b, 255);
			}
		}
	}
}

/** `entity` of class s_sWorn[kind] is a weapon that is worn. */
static bool SkinWorn_IsWeapon(int entity, int kind)
{
	return kind >= SKIN_WORN_SHIELDS || SkinCovers_IsWeapon(GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"));
}

/** Boots, shields and backpacks in gold. One the game hides (a broken Razorback) has its copy hidden too. */
void SkinWorn_Cover(int client)
{
	int worn = 0;
	for (int i = 0; i < sizeof(s_sWorn) && worn < SKIN_WORN_MAX; i++)
	{
		int entity = -1;
		while (worn < SKIN_WORN_MAX && (entity = FindEntityByClassname(entity, s_sWorn[i])) != -1)
		{
			if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") != client || SkinCopy_Owns(client, entity) || !SkinWorn_IsWeapon(entity, i)
				|| GetEntProp(entity, Prop_Send, "m_bDisguiseWearable") != 0)
			{
				continue;
			}
			worn++;
			bool hidden = (GetEntProp(entity, Prop_Send, "m_fEffects") & SKIN_EF_NODRAW) != 0;
			int copy = SkinCopy_Of(client, entity);
			if (copy != -1)
			{
				SkinCopy_Show(copy, !hidden);
				continue;
			}
			int own = GetEntProp(entity, Prop_Send, "m_nModelIndexOverrides", _, 0);
			int model = own != 0 ? own : GetEntProp(entity, Prop_Send, "m_nModelIndex");
			if (model <= 0)
			{
				// Loaded on demand (the Gunboats): no index another item can use, but the entity knows the file.
				char path[PLATFORM_MAX_PATH];
				GetEntPropString(entity, Prop_Data, "m_ModelName", path, sizeof(path));
				model = path[0] != '\0' ? PrecacheModel(path) : 0;
			}
			if (!hidden && model > 0)
			{
				SkinCopy_Make(client, entity, model, STATUE_GOLD, SKIN_WEAPON_ENDS, SkinPaint_On() ? SKIN_COPY_OVER | SKIN_COPY_PAINT : SKIN_COPY_OVER);
			}
		}
	}
}
