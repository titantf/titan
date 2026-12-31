// The reads of the pets and of breeding that load in game (./reads.ts).
export const PETS_READS: readonly string[] = [
	"GET /api/pets",
	"GET /api/pets/:id",
	"GET /api/pets/:id/partners",
	"GET /api/pets/book/:user",
	"GET /api/pets/breeding",
	"GET /api/pets/breeding/odds",
	"GET /api/pets/dex/:slug/mine",
	"GET /api/pets/expeditions",
	"GET /api/pets/family/:serial",
	"GET /api/pets/look",
	"GET /api/pets/mine/away",
	"GET /api/pets/odds",
	"GET /api/pets/stadiums",
	"GET /api/pets/stadiums/:map",
];
