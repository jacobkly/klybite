"""Kitsap County, WA: a public map layer that lists the open places, and a web page with
the inspections of each one. See SCHEMA.md."""

SOURCE_SLUG = "us-wa-kitsap-foodscores"
LISTING_URL = (
    "https://services3.arcgis.com/rM2bN63KIgsKua6J/arcgis/rest/services/"
    "Emoji_Food_Map_(Public_Map)/FeatureServer/0/query"
)
HISTORY_URL = "https://secure.kitsappublichealth.org/FoodProgram/FoodScoreRecords.aspx?EstID="
CODE_SET = "us-wa-2024"
