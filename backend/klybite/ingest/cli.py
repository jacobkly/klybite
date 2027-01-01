"""Command line entry point.

klybite-ingest run us-wa-king-socrata-r878 [another-source ...] [--force]
klybite-ingest run us-wa-snohomish-envision
klybite-ingest run us-wa-thurston-lookup
klybite-ingest run us-wa-kitsap-foodscores
klybite-ingest run us-wa-pierce-accela
klybite-ingest run us-id-southeastern-paragon us-id-eastern-paragon us-id-central-accela
klybite-ingest run --all
klybite-ingest pause us-wa-snohomish-envision "the county asked us to stop"
klybite-ingest resume us-wa-snohomish-envision
klybite-ingest geocode
klybite-ingest export [us-wa-king]
klybite-ingest boundaries us-wa-king
klybite-ingest violation-codes
klybite-ingest samples [--out DIR]
klybite-ingest openapi [--out FILE]
klybite-ingest logins

`run` also loads the border of any county that has none, geocodes new or changed
addresses, then rebuilds the bulk exports. It skips a source that's paused or that another
run is pulling.
`--all` leaves out the sources in `run.BY_NAME_ONLY`.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys
from pathlib import Path

import asyncpg

from klybite import export, logins, samples
from klybite.ingest import boundaries, violation_codes
from klybite.ingest.geocode import geocode
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, only_run, paused, set_pause


async def _main(args: argparse.Namespace) -> int:
    if args.cmd == "openapi":
        print(samples.write_openapi(*([args.out] if args.out else [])))
        return 0
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    if args.cmd == "logins":
        try:
            await logins.set_passwords(conn, logins.from_env(os.environ))
            await logins.close_spare_databases(conn)
            print(json.dumps({"logins": sorted(logins.ENV)}))
        finally:
            await conn.close()
        return 0
    if args.cmd == "geocode":
        try:
            print(json.dumps({"geocode": await geocode(conn)}, indent=2))
        finally:
            await conn.close()
        return 0
    if args.cmd == "boundaries":
        try:
            print(
                json.dumps({"boundaries": await boundaries.load(conn, args.jurisdiction)}, indent=2)
            )
        finally:
            await conn.close()
        return 0
    if args.cmd == "samples":
        try:
            done = await samples.capture(conn, *([args.out] if args.out else []))
            print(json.dumps({"samples": done}, indent=2))
        finally:
            await conn.close()
        return 0
    if args.cmd == "violation-codes":
        try:
            print(json.dumps({"violation_codes": await violation_codes.load(conn)}, indent=2))
        finally:
            await conn.close()
        return 0
    if args.cmd == "export":
        try:
            if args.jurisdiction:
                done = [await export.build(conn, args.jurisdiction)]
            else:
                done = await export.build_all(conn)
            print(json.dumps({"export": done}, indent=2))
        finally:
            await conn.close()
        return 0
    if args.cmd in ("pause", "resume"):
        try:
            await set_pause(conn, args.source, args.reason if args.cmd == "pause" else None)
            print(json.dumps({"paused": await paused(conn)}, indent=2))
        finally:
            await conn.close()
        return 0
    failed = 0
    try:
        slugs = [s for s in ADAPTERS if s not in BY_NAME_ONLY] if args.all else args.sources
        if unknown := [s for s in slugs if s not in ADAPTERS]:
            print(f"no adapter for {', '.join(unknown)}. Known: {', '.join(sorted(ADAPTERS))}")
            return 2
        waiting = await paused(conn)
        for slug in slugs:
            if slug in waiting:
                print(json.dumps({"source": slug, "status": "paused", "reason": waiting[slug]}))
                continue
            try:
                async with only_run(conn, slug) as ours:
                    if not ours:
                        print(json.dumps({"source": slug, "status": "already running"}))
                        continue
                    result = await ADAPTERS[slug](conn, force=args.force)
            except Exception as e:  # logged in source_run already
                print(json.dumps({"source": slug, "status": "failed", "error": str(e)}))
                failed += 1
                continue
            print(json.dumps({"source": slug, **result}, indent=2, default=str))
        borders = await boundaries.load_missing(conn)  # before geocoding, which checks them
        if borders:
            print(json.dumps({"boundaries": borders}, indent=2))
        failed += sum(isinstance(b, str) for b in borders.values())
        try:
            print(json.dumps({"geocode": await geocode(conn)}, indent=2))
        except Exception as e:  # coordinates can wait for the next run
            print(json.dumps({"geocode": "failed", "error": str(e)}))
            failed += 1
        try:
            print(json.dumps({"export": await export.build_all(conn)}, indent=2))
        except Exception as e:  # the old export stays in place
            print(json.dumps({"export": "failed", "error": str(e)}))
            failed += 1
    finally:
        await conn.close()
    return 1 if failed else 0


def main() -> None:
    p = argparse.ArgumentParser(prog="klybite-ingest")
    sub = p.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="pull sources and rebuild their ratings")
    run.add_argument("sources", nargs="*", metavar="source", help="one or more source slugs")
    run.add_argument("--all", action="store_true", help="every source we show")
    run.add_argument("--force", action="store_true", help="pull even if the source is unchanged")
    pse = sub.add_parser("pause", help="stop pulling a source, and keep showing what we have")
    pse.add_argument("source")
    pse.add_argument("reason")
    sub.add_parser("resume", help="pull a paused source again").add_argument("source")
    sub.add_parser("geocode", help="fill in missing coordinates")
    bnd = sub.add_parser("boundaries", help="load county, city, ZIP and neighborhood outlines")
    bnd.add_argument("jurisdiction", choices=sorted(boundaries.JURISDICTIONS))
    sub.add_parser("violation-codes", help="load the violation code catalog and link codes")
    exp = sub.add_parser("export", help="rebuild the bulk export zips")
    exp.add_argument("jurisdiction", nargs="?", help="jurisdiction slug, default all")
    smp = sub.add_parser("samples", help="save real API responses for frontend work")
    smp.add_argument("--out", type=Path, help="default documentation/api/samples")
    oas = sub.add_parser("openapi", help="save the OpenAPI description")
    oas.add_argument("--out", type=Path, help="default documentation/api/openapi.json")
    sub.add_parser("logins", help="set the server's database passwords from the environment")
    args = p.parse_args()
    if args.cmd == "run" and not args.all and not args.sources:
        p.error("give a source slug or --all")
    # Progress goes to stderr, results to stdout.
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # it logs every request
    sys.exit(asyncio.run(_main(args)))


if __name__ == "__main__":
    main()
