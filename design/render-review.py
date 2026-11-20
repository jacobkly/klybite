"""Render the design brief and discovery plan into one HTML review page.

Throwaway helper for discovery, not production code. The markdown files stay
the source of truth. Re-run after editing either file:

    python design/render-review.py

Needs the `markdown` package (pip install markdown).
"""

import re
from datetime import date
from pathlib import Path

import markdown

HERE = Path(__file__).parent
SOURCES = [("brief", "Design brief", HERE / "design-brief.md"), ("plan", "Plan", HERE / "discovery-plan.md")]
OUT = HERE / "design-brief.html"


def render(path: Path) -> str:
    md = markdown.Markdown(extensions=["tables", "fenced_code", "toc", "sane_lists"])
    # Python-Markdown wants 4-space nested lists. The docs use 2.
    text = re.sub(r"^  (?=[-*] )", "    ", path.read_text(encoding="utf-8"), flags=re.M)
    return md.convert(text)


def main() -> None:
    tabs, panels = [], []
    for i, (key, label, path) in enumerate(SOURCES):
        selected = "true" if i == 0 else "false"
        tabs.append(f'<button role="tab" aria-selected="{selected}" data-tab="{key}">{label}</button>')
        hidden = "" if i == 0 else " hidden"
        panels.append(f'<article class="doc" id="panel-{key}" role="tabpanel" data-doc="{key}"{hidden}>{render(path)}</article>')
    html = (
        (HERE / "render-review.template.html")
        .read_text(encoding="utf-8")
        .replace("{{TABS}}", "\n".join(tabs))
        .replace("{{PANELS}}", "\n".join(panels))
        .replace("{{DATE}}", date.today().isoformat())
    )
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
