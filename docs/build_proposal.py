"""Build the competition proposal as Word (.docx) and HTML (for PDF printing).

Usage:
    python docs/build_proposal.py
Then convert the HTML to PDF with headless Chrome:
    chrome --headless --print-to-pdf=... docs/proposal-ai-innovation-challenge-2027.html
"""

import html as html_lib
import re
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

BASE = Path(__file__).resolve().parent
PROPOSAL_STEMS = (
    "proposal-ai-innovation-challenge-2027",
    "proposal-ai-innovation-challenge-2027-en",
)

BODY_FONT = "Pyidaungsu"
MONO_FONT = "Consolas"
INLINE_RE = re.compile(r"(\*\*.+?\*\*|`[^`]+`)")


def parse_inline(text):
    """Split a line into (text, kind) chunks, kind in plain/bold/code."""
    chunks = []
    for piece in INLINE_RE.split(text):
        if not piece:
            continue
        if piece.startswith("**") and piece.endswith("**") and len(piece) > 4:
            chunks.append((piece[2:-2], "bold"))
        elif piece.startswith("`") and piece.endswith("`") and len(piece) > 2:
            chunks.append((piece[1:-1], "code"))
        else:
            chunks.append((piece, "plain"))
    return chunks


def iter_blocks(markdown_text):
    lines = markdown_text.splitlines()
    i = 0
    in_code = False
    code = []
    table = []
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()

        if stripped.startswith("```"):
            if in_code:
                yield ("code", code)
                code = []
                in_code = False
            else:
                in_code = True
            i += 1
            continue
        if in_code:
            code.append(line)
            i += 1
            continue
        if stripped.startswith("|"):
            table.append(stripped)
            nxt = lines[i + 1].strip() if i + 1 < len(lines) else ""
            if not nxt.startswith("|"):
                yield ("table", table)
                table = []
            i += 1
            continue
        if stripped == "---" or stripped == "":
            i += 1
            continue
        if stripped.startswith("### "):
            yield ("h3", stripped[4:])
        elif stripped.startswith("## "):
            yield ("h2", stripped[3:])
        elif stripped.startswith("# "):
            yield ("h1", stripped[2:])
        elif stripped.startswith("> "):
            yield ("quote", stripped[2:])
        elif stripped.startswith("- "):
            yield ("bullet", stripped[2:])
        elif re.match(r"^\d+\.\s", stripped):
            yield ("numbered", stripped)
        else:
            yield ("para", stripped)
        i += 1
    if in_code and code:
        yield ("code", code)


def parse_table(rows):
    parsed = []
    for row in rows:
        cols = [cell.strip() for cell in row.strip().strip("|").split("|")]
        if all(re.fullmatch(r":?-{2,}:?", col) for col in cols if col):
            continue
        parsed.append(cols)
    return parsed


# ---------------------------------------------------------------- DOCX output


def style_font(run, name=BODY_FONT, size=None, bold=False, italic=False, color=None):
    run.font.name = name
    if size is not None:
        run.font.size = Pt(size)
    if bold:
        run.bold = True
    if italic:
        run.italic = True
    if color is not None:
        run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.get_or_add_rFonts()
    for attr in ("w:ascii", "w:hAnsi", "w:cs"):
        rfonts.set(qn(attr), name)


def shade(paragraph, fill):
    ppr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    ppr.append(shd)


def add_inline(paragraph, text, size=10.5, base_bold=False):
    for chunk, kind in parse_inline(text):
        run = paragraph.add_run(chunk)
        if kind == "bold":
            style_font(run, size=size, bold=True)
        elif kind == "code":
            style_font(run, name=MONO_FONT, size=size - 1)
        else:
            style_font(run, size=size, bold=base_bold)


def build_docx(markdown_text, docx_path):
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.2)
    section.bottom_margin = Cm(2.2)
    section.left_margin = Cm(2.0)
    section.right_margin = Cm(2.0)

    normal = doc.styles["Normal"]
    normal.font.name = BODY_FONT
    normal.font.size = Pt(10.5)
    rpr = normal.element.get_or_add_rPr()
    rfonts = rpr.get_or_add_rFonts()
    for attr in ("w:ascii", "w:hAnsi", "w:cs"):
        rfonts.set(qn(attr), BODY_FONT)
    normal.paragraph_format.space_after = Pt(4)
    normal.paragraph_format.line_spacing = 1.15

    for kind, payload in iter_blocks(markdown_text):
        if kind == "h1":
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            style_font(p.add_run(payload), size=18, bold=True, color=RGBColor(0x1F, 0x4E, 0x28))
        elif kind == "h2":
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(12)
            p.paragraph_format.space_after = Pt(4)
            style_font(p.add_run(payload), size=13, bold=True, color=RGBColor(0x1F, 0x4E, 0x28))
        elif kind == "h3":
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(8)
            style_font(p.add_run(payload), size=11.5, bold=True)
        elif kind == "para":
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
            add_inline(p, payload)
        elif kind == "bullet":
            p = doc.add_paragraph(style="List Bullet")
            add_inline(p, payload)
        elif kind == "numbered":
            p = doc.add_paragraph()
            add_inline(p, payload)
        elif kind == "quote":
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Cm(0.6)
            add_inline(p, payload, size=9.5)
            for run in p.runs:
                run.italic = True
                run.font.color.rgb = RGBColor(0x55, 0x55, 0x55)
        elif kind == "code":
            p = doc.add_paragraph()
            p.paragraph_format.space_after = Pt(6)
            p.paragraph_format.line_spacing = 1.0
            shade(p, "F3F3F3")
            style_font(p.add_run("\n".join(payload)), name=MONO_FONT, size=8.5)
        elif kind == "table":
            rows = parse_table(payload)
            if not rows:
                continue
            cols = max(len(row) for row in rows)
            table = doc.add_table(rows=len(rows), cols=cols)
            table.style = "Table Grid"
            for r, row in enumerate(rows):
                for c in range(cols):
                    cell = table.cell(r, c)
                    cell.text = ""
                    paragraph = cell.paragraphs[0]
                    text = row[c] if c < len(row) else ""
                    if r == 0:
                        add_inline(paragraph, text, size=9.5, base_bold=True)
                    else:
                        add_inline(paragraph, text, size=9.0)

    doc.save(docx_path)
    return docx_path


# ---------------------------------------------------------------- HTML output


def inline_html(text):
    escaped = html_lib.escape(text)
    escaped = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", escaped)
    escaped = re.sub(r"`([^`]+)`", r"<code>\1</code>", escaped)
    return escaped


HTML_CSS = """
@page { size: A4; margin: 18mm 15mm; }
* { box-sizing: border-box; }
body { font-family: 'Pyidaungsu','Myanmar Text','Noto Sans Myanmar',sans-serif;
       font-size: 10.5pt; line-height: 1.55; color: #111; margin: 0; }
h1 { text-align: center; font-size: 18pt; color: #1f4e28; margin: 0 0 10pt; }
h2 { font-size: 13pt; color: #1f4e28; border-bottom: 1px solid #d8e0d6;
     padding-bottom: 2pt; margin: 14pt 0 6pt; }
h3 { font-size: 11.5pt; margin: 10pt 0 4pt; }
p { margin: 4pt 0; text-align: justify; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9.5pt; }
th, td { border: 1px solid #999; padding: 3pt 5pt; vertical-align: top; text-align: left; }
th { background: #eef3ec; }
pre { background: #f5f5f5; border: 1px solid #e5e5e5; padding: 6pt 8pt;
      font-family: Consolas, monospace; font-size: 8.5pt; white-space: pre-wrap;
      line-height: 1.35; }
blockquote { border-left: 3px solid #9aa89a; margin: 6pt 0; padding: 2pt 10pt;
             color: #444; font-style: italic; }
ul { margin: 4pt 0 6pt 18pt; padding: 0; }
li { margin: 2pt 0; }
code { font-family: Consolas, monospace; font-size: 9pt; background: #f2f2f2;
       padding: 0 2pt; border-radius: 2pt; }
"""


def build_html(markdown_text, html_path):
    parts = [
        '<!doctype html><html lang="my"><head><meta charset="utf-8">',
        "<title>Project Proposal - AI Innovation Challenge 2027</title>",
        f"<style>{HTML_CSS}</style></head><body>",
    ]
    in_list = False
    for kind, payload in iter_blocks(markdown_text):
        if kind != "bullet" and in_list:
            parts.append("</ul>")
            in_list = False
        if kind == "h1":
            parts.append(f"<h1>{inline_html(payload)}</h1>")
        elif kind == "h2":
            parts.append(f"<h2>{inline_html(payload)}</h2>")
        elif kind == "h3":
            parts.append(f"<h3>{inline_html(payload)}</h3>")
        elif kind == "para":
            parts.append(f"<p>{inline_html(payload)}</p>")
        elif kind == "numbered":
            parts.append(f"<p>{inline_html(payload)}</p>")
        elif kind == "bullet":
            if not in_list:
                parts.append("<ul>")
                in_list = True
            parts.append(f"<li>{inline_html(payload)}</li>")
        elif kind == "quote":
            parts.append(f"<blockquote>{inline_html(payload)}</blockquote>")
        elif kind == "code":
            parts.append(f"<pre>{html_lib.escape(chr(10).join(payload))}</pre>")
        elif kind == "table":
            rows = parse_table(payload)
            if not rows:
                continue
            parts.append("<table>")
            for r, row in enumerate(rows):
                tag = "th" if r == 0 else "td"
                cells = "".join(f"<{tag}>{inline_html(cell)}</{tag}>" for cell in row)
                parts.append(f"<tr>{cells}</tr>")
            parts.append("</table>")
    if in_list:
        parts.append("</ul>")
    parts.append("</body></html>")
    html_path.write_text("\n".join(parts), encoding="utf-8")
    return html_path


if __name__ == "__main__":
    for stem in PROPOSAL_STEMS:
        md_path = BASE / f"{stem}.md"
        if not md_path.exists():
            continue
        markdown = md_path.read_text(encoding="utf-8")
        try:
            print("docx:", build_docx(markdown, BASE / f"{stem}.docx"))
        except PermissionError as error:
            print("docx skipped (file is open in another app):", error)
        print("html:", build_html(markdown, BASE / f"{stem}.html"))
