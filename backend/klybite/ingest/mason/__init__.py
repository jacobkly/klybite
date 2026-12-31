"""Mason County, WA: a public permit portal (Inspect2GO) with a search, the inspections of
each place, and a PDF report for each inspection. See SCHEMA.md."""

SOURCE_SLUG = "us-wa-mason-inspect2go"
BASE_URL = "https://mason.inspect2go33.com/Public"
CODE_SET = "us-wa-2024"
# The portal keeps three lists, each with its own numbering. The third one is temporary
# events, which we leave out.
ANNUAL, MOBILE = "1", "2"
