// Mongoose types via @hype/db (the server package does not depend on mongoose directly).
import type { mongoose } from "@hype/db";

export type ClientSession = mongoose.ClientSession;
export type ObjectId = mongoose.Types.ObjectId;
export type FacetStage = mongoose.PipelineStage.FacetPipelineStage;
export type PipelineStage = mongoose.PipelineStage;
