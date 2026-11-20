"""King County, WA: Food Establishment Inspection Data (r878-4sxa). See SCHEMA.md."""

DOMAIN = "data.kingcounty.gov"
DATASET_ID = "r878-4sxa"
SOURCE_SLUG = "us-wa-king-socrata-r878"

# fieldName -> dataTypeName from columns.json, in dataset order.
# Any change here needs SCHEMA.md and the fixtures updated too.
EXPECTED_COLUMNS: dict[str, str] = {
    "name": "text",
    "program_identifier": "text",
    "inspection_date": "calendar_date",
    "classification": "text",
    "address": "text",
    "city": "text",
    "zip_code": "text",
    "inspection_type": "text",
    "inspection_score": "number",
    "inspection_result": "text",
    "inspection_closed_business": "text",
    "seating_range": "text",
    "risk_category": "text",
    "violation_type": "text",
    "violation_description": "text",
    "violation_points": "number",
    "grade": "text",
    "parcel_number": "text",
    "business_id": "text",
    "inspection_serial_num": "text",
}

# Every value seen on Nov 19, 2026. A value outside these is a quality warning,
# not a crash: the normalizer maps unknowns to 'other' or 'unknown'.
INSPECTION_TYPES = {
    "Routine Inspection/Field Review": "routine",
    "Return Inspection": "follow_up",
    "Educational Inspection": "consultation",
    "Consultation/Education - Field": "consultation",  # legacy dataset only
}
RISK_LEVELS = {"3": "high", "2": "medium", "1": "low"}
VIOLATION_TYPES = {"RED": "critical", "BLUE": "non_critical"}
INSPECTION_RESULTS = {"Satisfactory", "Unsatisfactory", "Complete"}
# Results that only show up in the legacy dataset (2006 to 2020).
LEGACY_INSPECTION_RESULTS = {
    "In Compliance", "Not In Compliance", "Incomplete", "Not Accessible", "Not Applicable",
    "Baseline Data", "Not Ready For Inspection", "Not Confirmed", "Confirmed",
    "No Longer At Location", "Out of Business", "Needs Assessment", "Not Permitted",
    "Increased Knowledge",
}  # fmt: skip
GRADES = {"Excellent", "Good", "Okay", "Needs To Improve", "Not Rated", "Rating Not Available"}
