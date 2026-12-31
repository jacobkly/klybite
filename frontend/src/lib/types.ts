// Friendly names for the generated API types. Regenerate api-types.ts with `npm run types`.
import type { components } from "./api-types";

type Schemas = components["schemas"];

export type Meta = Schemas["Meta"];
export type Problem = Schemas["Problem"];

export type Place = Schemas["Place"];
export type PlaceSummary = Schemas["PlaceSummary"];
export type StoreSummary = Schemas["StoreSummary"];
export type Counter = Schemas["Counter"];
export type Inspection = Schemas["Inspection"];
export type Violation = Schemas["Violation"];
export type KlybiteRating = Schemas["KlybiteRating"];
export type NativeRating = Schemas["NativeRating"];
export type Trend = Schemas["Trend"];
export type LocalContext = Schemas["LocalContext"];
export type ChainBrief = Schemas["ChainBrief"];
export type Links = Schemas["Links"];

export type Pins = Schemas["Pins"];
export type Feeds = Schemas["Feeds"];
export type Facets = Schemas["Facets"];
export type AreaStats = Schemas["AreaStats"];
export type AreaRef = Schemas["AreaRef"];
export type Chain = Schemas["Chain"];
export type ChainSummary = Schemas["ChainSummary"];
export type ChainPlace = Schemas["ChainPlace"];
export type Jurisdiction = Schemas["Jurisdiction"];
export type Status = Schemas["Status"];
export type ViolationCatalog = Schemas["ViolationCatalog"];
export type BoundaryFeature = Schemas["BoundaryFeature"];
export type BoundaryCollection = Schemas["BoundaryCollection"];
/** A county we're working on. Only its outline, since its places aren't checked yet. */
export type InProgressFeature = Schemas["InProgressFeature"];
export type InProgressCollection = Schemas["InProgressCollection"];
export type GridCollection = Schemas["GridCollection"];

export type PlaceEnvelope = Schemas["PlaceEnvelope"];
export type SummaryEnvelope = Schemas["SummaryEnvelope"];
export type SummaryListEnvelope = Schemas["SummaryListEnvelope"];
export type SearchEnvelope = Schemas["SearchEnvelope"];
export type InspectionPage = Schemas["InspectionPage"];
export type AreaEnvelope = Schemas["AreaEnvelope"];
export type AreaRefListEnvelope = Schemas["AreaRefListEnvelope"];
export type FeedsEnvelope = Schemas["FeedsEnvelope"];
export type FacetsEnvelope = Schemas["FacetsEnvelope"];
export type ChainEnvelope = Schemas["ChainEnvelope"];
export type ChainListEnvelope = Schemas["ChainListEnvelope"];
export type ChainPlacesEnvelope = Schemas["ChainPlacesEnvelope"];
export type JurisdictionList = Schemas["JurisdictionList"];
export type ViolationCatalogEnvelope = Schemas["ViolationCatalogEnvelope"];

/** Klybite's own tiers, plus the two states that aren't a grade. */
export type Tier = "A" | "B" | "C" | "D" | "NEW" | "UNRATED";
export type AreaKind = "city" | "zip" | "neighborhood" | "cdp" | "county";
