"""Response shapes. These drive the OpenAPI docs, so field docs here are user facing.

See docs/frontend-data-contract.md for the reasoning behind each shape.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

Tier = Literal["A", "B", "C", "D", "NEW", "UNRATED"]


class Meta(BaseModel):
    generated_at: datetime
    method_version: str
    attribution: str = Field(description="Show this wherever the data is shown.")


class Address(BaseModel):
    line1: str | None
    city: str | None
    zip: str | None


class Location(BaseModel):
    lat: float
    lng: float
    source: str | None = Field(
        None,
        description="Where the coordinates came from: kc_address_point, kc_parcel, census, "
        "source (the health department) or manual.",
    )


class KlybiteBrief(BaseModel):
    tier: Tier | None
    percentile: int | None = Field(
        description="Did as well as or better than this share of rated places in the "
        "same jurisdiction. Null when the tier is NEW or UNRATED."
    )


class NativeBrief(BaseModel):
    label: str | None = Field(description="The official rating, exactly as published.")
    rank: int | None = Field(description="1 is best. Null when the label isn't ranked.")


class JurisdictionRef(BaseModel):
    slug: str = Field(examples=["us-wa-king"])
    name: str = Field(examples=["King County, Washington"])
    short_name: str = Field(examples=["King County"])


class PlaceSummary(BaseModel):
    id: str
    name: str = Field(description="As published by the source. Often ALL CAPS.")
    display_name: str | None = Field(description="Friendlier casing. Best effort.")
    address: Address
    location: Location | None
    jurisdiction: JurisdictionRef = Field(description="Whose inspections these are.")
    type: str | None
    klybite: KlybiteBrief
    native: NativeBrief
    permits: int = Field(
        description="How many permits this place's store has: same name, same address. Health "
        "departments often give each counter in a store its own. 1 for most places."
    )
    counter: str | None = Field(
        description="Which counter of the store this permit is for, like Deli. The store's own "
        "name is left out. Null when the store has one permit or the counter has no name.",
        examples=["Deli"],
    )
    first_inspection_date: date | None = Field(
        description="On record since. The earliest inspection Klybite has, which can be "
        "later than the day the place opened."
    )
    last_inspection_date: date | None
    distance_m: int | None = None


class Counter(BaseModel):
    id: str = Field(description="The counter's own place ID. It has its own page.")
    name: str | None = Field(description="Like Deli. Null when none was published.")
    official_name: str | None = Field(description="The counter's name exactly as published.")
    type: str | None
    seating: str | None
    klybite: KlybiteBrief
    native: NativeBrief
    last_inspection_date: date | None


class StoreSummary(PlaceSummary):
    """A place in a list that shows each store once."""

    counters: list[Counter] = Field(
        description="Every permit of the store, this one too, each with its own letter. Empty "
        "when there's only one. A store has no letter of its own, because nobody inspected it "
        "as a whole."
    )


class NativeRating(BaseModel):
    system: str
    value: str
    label: str
    rank: int | None
    origin: Literal["published"]
    as_of: date
    reproduced: str | None = Field(
        None,
        description="What Klybite gets when it applies the official formula to the "
        "inspections. A data check only. The published value always wins.",
    )


class KlybiteRating(BaseModel):
    tier: Tier
    metric: float | None
    metric_label: str
    inspections_used: int
    confidence: Literal["high", "medium", "low"]
    override_reason: (
        Literal["recent_closure", "repeat_followups", "missing_points", "unclear_points"] | None
    ) = Field(
        description="Why the tier isn't just the average. `missing_points` means the place "
        "failed a recent inspection and we don't have its points, so the tier is UNRATED. "
        "`unclear_points` means the county publishes no points, and the ones we work out from "
        "the state form could give two different letters, so the tier is UNRATED too."
    )
    percentile: int | None
    percentile_scope: str
    method_version: str
    as_of: date


class TrendPoint(BaseModel):
    as_of: date
    tier: Tier
    metric: float | None


class Trend(BaseModel):
    direction: Literal["improving", "steady", "declining", "not_enough_data"]
    compared_to: date
    history: list[TrendPoint]


class Counts(BaseModel):
    inspections: int
    routine: int
    closures: int | None = Field(
        description="Null when the health department doesn't publish closures."
    )


class SourceInfo(BaseModel):
    slug: str
    attribution_text: str
    url: str | None
    last_success_at: datetime | None
    last_source_data_at: datetime | None
    short_history: bool = Field(
        description="True when the health department only posts its latest inspections. Places "
        "have fewer inspections than they've had, and ones not inspected lately are missing."
    )
    stale: bool
    stale_reason: str | None = None


class Links(BaseModel):
    share: str
    google_maps: str | None
    apple_maps: str | None
    official: str | None


class Area(BaseModel):
    zip: str | None
    city: str | None


class LocalContext(BaseModel):
    radius_m: int = Field(description="How far around the place we looked, in meters.")
    places: int = Field(description="Open places in that circle, not counting this one.")
    rated: int = Field(description="How many of them have an A to D tier.")
    avg_metric: float | None = Field(
        description="Their average red points. Null when fewer than 5 are rated."
    )
    tier_counts: TierCounts
    enough_data: bool = Field(
        description="True when at least 5 nearby places are rated. Below that, a "
        "comparison with the neighbors says very little."
    )


class Place(StoreSummary):
    risk_level: Literal["high", "medium", "low", "unknown"]
    seating: str | None
    status: Literal["open", "closed", "unknown"] = Field(
        description="`unknown` means the health department no longer lists this place, and "
        "doesn't say if it closed or moved. It's left out of every list, map and count."
    )
    phone: str | None
    native_rating: NativeRating | None
    klybite_rating: KlybiteRating | None
    trend: Trend | None
    counts: Counts
    chain: ChainBrief | None = Field(
        None, description="The chain this place is part of in its jurisdiction, if any."
    )
    area: Area
    local_context: LocalContext | None = Field(
        description="The tier mix of the places around this one. Null without a map location."
    )
    source: SourceInfo
    links: Links


class PlainText(BaseModel):
    title: str | None
    explanation: str | None


class Violation(BaseModel):
    code: str | None
    code_set: str | None = Field(description="Which official code list the code is from.")
    category: str | None = Field(
        description="Klybite's group for the code, a key from /v1/violation-codes."
    )
    severity: Literal["critical", "minor", "unknown"]
    points: float | None
    original_text: str = Field(description="Official text, with the leading code removed.")
    plain: PlainText | None = Field(description="Null until a maintainer approves it.")


class Inspection(BaseModel):
    id: str
    date: date
    type: Literal["routine", "follow_up", "complaint", "pre_opening", "educational", "other"]
    native_type: str | None
    score: float | None = Field(description="As the health department published it.")
    score_direction: Literal["lower_better", "higher_better"] | None = Field(
        description="Which way is good. `lower_better` counts violation points up from 0, and "
        "`higher_better` counts down from 100."
    )
    red_points: float | None
    blue_points: float | None
    result: Literal["pass", "conditional", "fail", "closed", "not_applicable", "unknown"] | None
    native_result: str | None
    closed_business: bool | None = Field(
        description="Null when the health department doesn't publish closures."
    )
    violations: list[Violation]


class RatingLabel(BaseModel):
    value: str
    label: str
    rank: int | None
    description: str | None = None


class RatingSystem(BaseModel):
    code: str
    kind: str
    labels: list[RatingLabel]
    source_url: str | None


class Strictness(BaseModel):
    window: str
    routine_inspections: int
    avg_violations: float | None
    avg_critical_violations: float | None
    avg_red_points: float | None
    share_zero_red: float | None


class Jurisdiction(JurisdictionRef):
    country_code: str
    timezone: str
    rating_system: RatingSystem | None
    places: int
    rated_places: int
    strictness: Strictness
    publishes_closures: bool = Field(
        description="False when the health department doesn't say which places it closed. "
        "Every count of closures here is null then."
    )
    sources: list[SourceInfo]


class PlaceEnvelope(BaseModel):
    data: Place
    meta: Meta


class SummaryEnvelope(BaseModel):
    data: StoreSummary
    meta: Meta


class SummaryListEnvelope(BaseModel):
    data: list[StoreSummary]
    meta: Meta


class SearchEnvelope(SummaryListEnvelope):
    query: str


class InspectionPage(BaseModel):
    data: list[Inspection]
    next_cursor: str | None
    meta: Meta


class JurisdictionList(BaseModel):
    data: list[Jurisdiction]
    meta: Meta


class Pins(BaseModel):
    fields: list[str]
    rows: list[list] = Field(
        description="[id, lat, lng, tier, native_rank, flags, type, jurisdiction, native_label]"
    )
    count: int
    generated_at: datetime
    method_version: str
    attribution: str


class Similar(BaseModel):
    same_type_nearby: list[StoreSummary] = Field(
        description="Same type of place within 1.5 km, closest first."
    )
    better_nearby: list[PlaceSummary] = Field(
        description="Same type within 1.5 km with a better Klybite tier, best first. For an "
        "A place, A places with fewer red points. For a place that isn't rated yet, A places."
    )


class SimilarEnvelope(BaseModel):
    data: Similar
    meta: Meta


class AreaViolation(BaseModel):
    code: str | None
    category: str | None = Field(description="A key from /v1/violation-codes.")
    severity: Literal["critical", "minor", "unknown"]
    text: str = Field(description="Official text, with the leading code removed.")
    share_of_inspections: float = Field(
        description="Share of routine inspections in the last 24 months that found it."
    )


class AreaStats(BaseModel):
    kind: Literal["city", "zip", "neighborhood", "cdp", "county"]
    key: str
    name: str
    basis: Literal["boundary", "address"] = Field(
        description="boundary: places whose pin is inside the area's outline. address: "
        "places whose address has this city or ZIP code."
    )
    has_boundary: bool = Field(description="An outline is at /v1/areas/{kind}/{key}/boundary.")
    places: int = Field(description="Places not permanently closed.")
    rated: int
    tier_counts: dict[str, int]
    avg_metric: float | None = Field(
        description="Average red points of rated places. Null under 3 rated places."
    )
    jurisdiction_avg_metric: float | None = Field(
        description="The same average across the whole of the first of `jurisdictions`."
    )
    jurisdictions: list[JurisdictionRef] = Field(
        description="Whose inspections these are, most places first. A city on a county line "
        "has more than one."
    )
    routine_inspections_24m: int
    closures_12m: int | None = Field(
        description="Null when a health department here doesn't publish closures."
    )
    top_rated: list[PlaceSummary]
    common_violations: list[AreaViolation]


class AreaEnvelope(BaseModel):
    data: AreaStats
    meta: Meta


class Was(BaseModel):
    tier: Tier
    as_of: date


class ClosureSummary(PlaceSummary):
    closed_on: date


class ImprovedSummary(PlaceSummary):
    was: Was


class FeedCounts(BaseModel):
    closures_30d: int | None = Field(
        description="Null when none of the health departments asked for publishes closures."
    )
    closures_in: list[JurisdictionRef] = Field(
        description="The counties `closures_30d` covers. Not every one publishes closures."
    )
    improved_to_a_or_b_12m: int


class Feeds(BaseModel):
    recently_inspected: list[StoreSummary]
    recent_closures: list[ClosureSummary]
    biggest_improvements: list[ImprovedSummary]
    counts: FeedCounts


class FeedsEnvelope(BaseModel):
    data: Feeds
    meta: Meta


class Facets(BaseModel):
    tier: dict[str, int]
    native: dict[str, int]
    type: dict[str, int]
    inspected_within: dict[str, int]
    recent_closure: int | None = Field(
        description="Null when the health department doesn't publish closures."
    )
    city_top: dict[str, int]


class FacetsEnvelope(BaseModel):
    data: Facets
    meta: Meta


class LastRun(BaseModel):
    status: Literal["running", "success", "partial", "failed"]
    started_at: datetime
    finished_at: datetime | None
    error: str | None


class SourceStatus(SourceInfo):
    jurisdiction: str
    last_run: LastRun | None


class Status(BaseModel):
    ok: bool = Field(description="False when any source is stale or its last run failed.")
    checked_at: datetime
    sources: list[SourceStatus]


ChainMatch = Literal["curated", "name"]
_MATCH = (
    "How locations were grouped. curated: a hand-made list of brand names. name: places "
    "that share a name at three or more addresses."
)
_LOCATIONS = (
    "Open locations in this jurisdiction. Counters of one store, each with its own permit, "
    "are one location."
)
_STANDS = (
    "A location with several permits stands where its lowest letter puts it, then by average "
    "red points."
)


class ChainBrief(BaseModel):
    id: str
    name: str
    locations: int = Field(description=_LOCATIONS)
    rated_locations: int = Field(description="Locations with at least one rated permit.")
    rank: int | None = Field(
        description="Where this location stands among the chain's rated locations. 1 is "
        "best. Null when it isn't rated. " + _STANDS
    )
    avg_metric: float | None = Field(
        description="Average red points of rated permits. Null under 3 rated locations."
    )


class ChainSummary(BaseModel):
    id: str = Field(description="Slug. Unique within a jurisdiction.")
    name: str
    match: ChainMatch = Field(description=_MATCH)
    jurisdiction: JurisdictionRef
    locations: int = Field(description=_LOCATIONS)
    rated_locations: int = Field(description="Locations with at least one rated permit.")
    permits: int = Field(description="Permits at those locations. Each has its own letter.")
    tier_counts: dict[str, int] = Field(description="Permits by letter. Adds up to `permits`.")
    avg_metric: float | None = Field(
        description="Average red points of rated permits. Null under 3 rated locations."
    )


class Chain(ChainSummary):
    chain_percentile: int | None = Field(
        description="Did as well as or better than this share of chains in the same "
        "jurisdiction, by average red points. Null under 3 rated locations."
    )
    other_jurisdictions: list[JurisdictionRef] = Field(
        description="Other jurisdictions with a chain of the same id."
    )
    best: list[StoreSummary] = Field(description=_STANDS)
    worst: list[StoreSummary]


class ChainPlace(StoreSummary):
    metric: float | None = Field(description="Average red points of its rated permits.")
    rank: int | None = Field(description="1 is the chain's best rated location.")


class ChainListEnvelope(BaseModel):
    data: list[ChainSummary]
    meta: Meta


class ChainEnvelope(BaseModel):
    data: Chain
    meta: Meta


class ChainPlacesEnvelope(BaseModel):
    data: list[ChainPlace]
    total: int
    meta: Meta


class Problem(BaseModel):
    type: str = "about:blank"
    title: str
    status: int
    detail: str | None = None


# --- areas and map layers --------------------------------------------------------------

AreaKind = Literal["city", "neighborhood", "cdp", "zip", "county"]
_KIND = (
    "city: an incorporated city. cdp: a census designated place, a named unincorporated "
    "community like White Center. zip: a ZIP code (Census ZCTA outline). neighborhood: "
    "a city's own neighborhood map. county: the whole jurisdiction."
)


class LatLng(BaseModel):
    lat: float
    lng: float


class AreaRef(BaseModel):
    kind: AreaKind = Field(description=_KIND)
    key: str = Field(description="Use with /v1/areas/{kind}/{key}.", examples=["federal-way"])
    name: str
    district: str | None = Field(description="A neighborhood's larger district, if any.")
    jurisdiction: str
    bbox: list[float] = Field(description="[west, south, east, north] to zoom to.")
    center: LatLng = Field(description="A point inside the area, for a label.")


class AreaRefListEnvelope(BaseModel):
    data: list[AreaRef]
    meta: Meta


class TierCounts(BaseModel):
    A: int
    B: int
    C: int
    D: int
    NEW: int
    UNRATED: int


class BoundaryProperties(BaseModel):
    kind: AreaKind
    key: str
    name: str
    district: str | None
    jurisdiction: str
    source: str = Field(description="census-tiger or a city GIS office, like seattle-gis.")
    source_url: str
    source_id: str = Field(description="Census GEOID, or the source's own name.")
    vintage: str
    places: int
    rated: int
    avg_metric: float | None = Field(description="Null with fewer than three rated places.")
    tier_counts: TierCounts


class Geometry(BaseModel):
    type: Literal["Polygon", "MultiPolygon"]
    coordinates: list


class BoundaryFeature(BaseModel):
    type: Literal["Feature"]
    id: str = Field(examples=["city:federal-way"])
    bbox: list[float]
    geometry: Geometry
    properties: BoundaryProperties
    meta: Meta | None = None


class BoundaryCollection(BaseModel):
    type: Literal["FeatureCollection"]
    features: list[BoundaryFeature]
    meta: Meta


class InProgressProperties(BaseModel):
    kind: Literal["county"]
    key: str
    name: str
    jurisdiction: str
    source: str
    source_url: str
    source_id: str
    vintage: str


class InProgressFeature(BaseModel):
    type: Literal["Feature"]
    id: str = Field(examples=["county:pierce"])
    geometry: Geometry
    properties: InProgressProperties


class InProgressCollection(BaseModel):
    type: Literal["FeatureCollection"]
    features: list[InProgressFeature]
    meta: Meta


class GridProperties(BaseModel):
    places: int
    rated: int
    avg_metric: float | None = Field(description="Null with fewer than three rated places.")
    tier_counts: TierCounts


class GridFeature(BaseModel):
    type: Literal["Feature"]
    geometry: Geometry
    properties: GridProperties


class GridMeta(Meta):
    cell_m: int


class GridCollection(BaseModel):
    type: Literal["FeatureCollection"]
    features: list[GridFeature]
    meta: GridMeta


class ViolationCategory(BaseModel):
    key: str
    label: str | None = Field(description="Null until approved, unless drafts were asked for.")
    blurb: str | None
    status: Literal["approved", "draft"]


class CodeText(BaseModel):
    title: str | None
    explanation: str | None
    status: Literal["approved", "draft"] = Field(
        description="Drafts are written with a model and not yet reviewed. Don't show them "
        "as final."
    )


class ViolationCode(BaseModel):
    code_set: str
    code: str
    severity: Literal["critical", "minor", "unknown"]
    default_points: float | None
    category: str | None
    official_text: str | None = Field(description="Exactly as the health department wrote it.")
    plain: CodeText | None = Field(description="Klybite's plain-language version.")


class ViolationCatalog(BaseModel):
    categories: list[ViolationCategory]
    codes: list[ViolationCode]


class ViolationCatalogEnvelope(BaseModel):
    data: ViolationCatalog
    meta: Meta
