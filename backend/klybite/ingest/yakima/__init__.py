"""Yakima County, WA: a public Power BI report with one table of inspections. See SCHEMA.md."""

from pathlib import Path

SOURCE_SLUG = "us-wa-yakima-powerbi"
API_URL = "https://wabi-us-gov-virginia-api.analysis.usgovcloudapi.net/public/reports"
# Part of the public link on the county's page, not a secret
REPORT_KEY = "397f14e9-1849-4744-ab7a-efe6b88aad50"
CODE_SET = "us-wa-2024"
MATCHES = Path(__file__).with_name("matches.toml")
