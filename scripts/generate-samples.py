from html import escape
import os
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A5
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer


ROOT = Path(__file__).resolve().parents[1]
SAMPLES = ROOT / "samples"
TITLE_EN = "Under the Mushroom Lamp"
TITLE_ZH = "菌灯之下"
TAGLINE = "A quiet place where books grow."

PARTS = [
    (
        "第一部 安静的房间 · Part One: The Quiet Room",
        [
            (
                "第一章 门轻轻打开 · Chapter One: The Door Opens",
                [
                    (
                        "Rain whispered against the window when a small mouse found a door between two shelves. Behind it waited a round room, one chair, and a mushroom lamp glowing like late afternoon.",
                        "雨声轻轻落在窗上。一只小鼠在两排书架之间发现了一扇门。门后是一个圆圆的房间，一把椅子，还有一盏像午后阳光一样温暖的菌灯。",
                    ),
                    (
                        "No one asked for a password. The room simply grew quiet enough for the first page to be heard.",
                        "没有人索要口令。房间只是慢慢安静下来，安静到足以听见第一页被翻开的声音。",
                    ),
                ],
            ),
            (
                "第二章 书架醒来 · Chapter Two: The Shelf Wakes",
                [
                    (
                        "The room held no clock. It measured evenings by bookmarks: a green thread for adventures, a copper leaf for histories, and a paper moon for stories not yet finished.",
                        "房间里没有钟。它用书签丈量夜晚：绿线留给冒险，铜叶留给历史，纸月亮则留给尚未读完的故事。",
                    ),
                    (
                        "Whenever a book closed, the shelf remembered the exact sentence where the reader had paused. Nothing hurried, and nothing was lost.",
                        "每当书本合上，书架都会记住读者停下的那一句。这里没有催促，也没有遗失。",
                    ),
                ],
            ),
        ],
    ),
    (
        "第二部 书页生长 · Part Two: Where Pages Grow",
        [
            (
                "第一章 纸上的小路 · Chapter One: Paths on Paper",
                [
                    (
                        "On the next evening, letters climbed from the page like tiny vines. They crossed languages without losing their meaning and made a path beneath the warm cap of the lamp.",
                        "第二天夜里，文字像细小的藤蔓一样爬出书页。它们穿过不同的语言，却没有丢失含义，在温暖的菌盖下铺成了一条小路。",
                    ),
                    (
                        "The mouse followed slowly. A good reading room, it decided, should make space for wonder and leave enough silence around every thought.",
                        "小鼠慢慢向前走。它想，一间好的阅读室应该为惊奇留出位置，也应该在每个念头周围留下足够的安静。",
                    ),
                ],
            ),
            (
                "第二章 可以回来的地方 · Chapter Two: A Place to Return",
                [
                    (
                        "When the lamp finally dimmed, the mouse closed the book. The path folded neatly back into the pages, waiting at the same place for tomorrow.",
                        "菌灯终于暗下来时，小鼠合上了书。那条小路整齐地折回书页，停在原处，等待明天。",
                    ),
                    (
                        "Outside, the rain had stopped. Inside, one new story had taken root. The room was small, but there was always space for another book to grow.",
                        "窗外的雨已经停了。房间里，一个新故事刚刚扎根。这里虽然不大，却总有地方让下一本书生长。",
                    ),
                ],
            ),
        ],
    ),
]


def plain_text():
    lines = [TITLE_ZH, TITLE_EN, TAGLINE, "Moushroom · 书菌", ""]
    for part, chapters in PARTS:
        lines.extend([part, ""])
        for chapter, pairs in chapters:
            lines.extend([chapter, ""])
            for english, chinese in pairs:
                lines.extend([english, "", chinese, ""])
    lines.extend(["尾声 明天的一页 · Epilogue: Tomorrow's Page", "", TAGLINE, ""])
    return "\n".join(lines)


def write_txt():
    text = plain_text()
    (SAMPLES / "moushroom-sample.txt").write_text(text, encoding="utf-8")
    (SAMPLES / "moushroom-sample-gb18030.txt").write_bytes(text.encode("gb18030"))


def xhtml(title, body):
    return f'''<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head><title>{escape(title)}</title><link rel="stylesheet" href="../style.css" type="text/css"/></head>
<body>{body}</body>
</html>'''


def write_epub():
    entries = []
    nav_parts = []
    chapter_number = 0
    for part, chapters in PARTS:
        nav_chapters = []
        for chapter, pairs in chapters:
            chapter_number += 1
            filename = f"chapter-{chapter_number}.xhtml"
            heading = f"<h1>{escape(part)}</h1>" if len(nav_chapters) == 0 else ""
            paragraphs = "".join(
                f'<p lang="en">{escape(english)}</p><p lang="zh-CN">{escape(chinese)}</p>'
                for english, chinese in pairs
            )
            entries.append((filename, xhtml(chapter, f"{heading}<h2>{escape(chapter)}</h2>{paragraphs}")))
            nav_chapters.append(f'<li><a href="text/{filename}">{escape(chapter)}</a></li>')
        nav_parts.append(f'<li><span>{escape(part)}</span><ol>{"".join(nav_chapters)}</ol></li>')

    manifest = "".join(
        f'<item id="chapter-{index}" href="text/{filename}" media-type="application/xhtml+xml"/>'
        for index, (filename, _) in enumerate(entries, start=1)
    )
    spine = "".join(f'<itemref idref="chapter-{index}"/>' for index in range(1, len(entries) + 1))
    package = f'''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:identifier id="book-id">urn:uuid:9bd68f64-9d55-4c75-a398-f4bcaf1af46b</dc:identifier>
  <dc:title>{TITLE_EN} · {TITLE_ZH}</dc:title>
  <dc:creator>Moushroom contributors</dc:creator>
  <dc:language>en</dc:language><dc:language>zh-CN</dc:language>
  <meta property="dcterms:modified">2026-08-30T00:00:00Z</meta>
</metadata>
<manifest>
  <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
  <item id="style" href="style.css" media-type="text/css"/>
  <item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml"/>
  {manifest}
</manifest>
<spine><itemref idref="cover"/>{spine}</spine>
</package>'''
    nav = xhtml(
        "Contents",
        f'<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Contents · 目录</h1><ol>{"".join(nav_parts)}</ol></nav>',
    )
    cover = xhtml(
        TITLE_EN,
        f'<main class="cover"><p class="mark">Moushroom · 书菌</p><h1>{TITLE_EN}</h1><h2>{TITLE_ZH}</h2><p class="tagline">{TAGLINE}</p><p class="sample">An original bilingual sample book · 原创双语示例书</p></main>',
    )
    style = '''body { color: #2f332f; background: #f7f3e9; font-family: Georgia, "Songti SC", serif; line-height: 1.75; margin: 5%; }
h1 { margin: 2.5em 0 1.3em; color: #8a5d35; font-size: 1.45em; }
h2 { margin: 1.8em 0 1.2em; font-size: 1.25em; }
p { margin: 0 0 1em; }
p[lang="zh-CN"] { color: #51493d; }
.cover { min-height: 75vh; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.cover h1 { margin: 1em 0 .2em; font-size: 2em; }
.cover h2 { margin: 0; color: #8a5d35; }
.mark { color: #8a5d35; letter-spacing: .08em; }
.tagline { margin-top: 1.5em; font-style: italic; }
.sample { color: #776d5e; font-size: .85em; }
nav ol { padding-left: 1.4em; } nav li { margin: .55em 0; } nav span { font-weight: bold; } a { color: #8a5d35; }
'''
    container = '''<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>'''

    with ZipFile(SAMPLES / "moushroom-sample.epub", "w") as book:
        book.writestr("mimetype", "application/epub+zip", compress_type=ZIP_STORED)
        book.writestr("META-INF/container.xml", container, compress_type=ZIP_DEFLATED)
        book.writestr("EPUB/package.opf", package, compress_type=ZIP_DEFLATED)
        book.writestr("EPUB/nav.xhtml", nav, compress_type=ZIP_DEFLATED)
        book.writestr("EPUB/style.css", style, compress_type=ZIP_DEFLATED)
        book.writestr("EPUB/text/cover.xhtml", cover, compress_type=ZIP_DEFLATED)
        for filename, contents in entries:
            book.writestr(f"EPUB/text/{filename}", contents, compress_type=ZIP_DEFLATED)


def write_pdf():
    font_path = Path(os.environ.get("MOUSHROOM_SAMPLE_FONT", Path.home() / "Library/Fonts/Sarasa-SuperTTC.ttc"))
    if not font_path.exists():
        raise FileNotFoundError(
            "Set MOUSHROOM_SAMPLE_FONT to a redistributable TrueType Chinese font; "
            "the committed PDF uses Sarasa Gothic SC under SIL OFL 1.1."
        )
    font_index = int(os.environ.get("MOUSHROOM_SAMPLE_FONT_INDEX", "193" if font_path.suffix.lower() == ".ttc" else "0"))
    pdfmetrics.registerFont(TTFont("MoushroomCJK", str(font_path), subfontIndex=font_index))
    styles = getSampleStyleSheet()
    title = ParagraphStyle(
        "SampleTitle", parent=styles["Title"], fontName="MoushroomCJK", fontSize=26,
        leading=34, alignment=TA_CENTER, textColor=HexColor("#3f382d"), spaceAfter=6 * mm,
    )
    centered = ParagraphStyle(
        "Centered", parent=styles["BodyText"], fontName="MoushroomCJK", fontSize=11,
        leading=18, alignment=TA_CENTER, textColor=HexColor("#8a5d35"), spaceAfter=4 * mm,
    )
    part_style = ParagraphStyle(
        "Part", parent=styles["Heading1"], fontName="MoushroomCJK", fontSize=17,
        leading=25, textColor=HexColor("#8a5d35"), spaceAfter=8 * mm,
    )
    chapter_style = ParagraphStyle(
        "Chapter", parent=styles["Heading2"], fontName="MoushroomCJK", fontSize=13,
        leading=20, textColor=HexColor("#3f382d"), spaceBefore=6 * mm, spaceAfter=5 * mm,
    )
    english = ParagraphStyle(
        "English", parent=styles["BodyText"], fontName="Helvetica", fontSize=10.5,
        leading=17, textColor=HexColor("#353932"), spaceAfter=3 * mm,
    )
    chinese = ParagraphStyle(
        "Chinese", parent=styles["BodyText"], fontName="MoushroomCJK", fontSize=10.5,
        leading=18, textColor=HexColor("#51493d"), spaceAfter=7 * mm,
    )

    def page(canvas, doc):
        canvas.saveState()
        canvas.setFillColor(HexColor("#f7f3e9"))
        canvas.rect(0, 0, A5[0], A5[1], fill=1, stroke=0)
        canvas.setStrokeColor(HexColor("#d8c9aa"))
        canvas.line(18 * mm, 14 * mm, A5[0] - 18 * mm, 14 * mm)
        canvas.setFillColor(HexColor("#8a7c68"))
        canvas.setFont("MoushroomCJK", 8)
        canvas.drawString(18 * mm, 9 * mm, "Moushroom · 书菌")
        canvas.drawRightString(A5[0] - 18 * mm, 9 * mm, str(doc.page))
        canvas.restoreState()

    document = SimpleDocTemplate(
        str(SAMPLES / "moushroom-sample.pdf"), pagesize=A5,
        leftMargin=18 * mm, rightMargin=18 * mm, topMargin=20 * mm, bottomMargin=20 * mm,
        title=f"{TITLE_EN} · {TITLE_ZH}", author="Moushroom contributors",
    )
    story = [
        Spacer(1, 35 * mm), Paragraph("Moushroom · 书菌", centered),
        Paragraph(f"{TITLE_EN}<br/>{TITLE_ZH}", title),
        Paragraph(f"<i>{TAGLINE}</i>", centered),
        Spacer(1, 12 * mm), Paragraph("An original bilingual sample book<br/>原创双语示例书", centered),
        PageBreak(),
    ]
    for part, chapters in PARTS:
        story.append(Paragraph(escape(part), part_style))
        for chapter, pairs in chapters:
            story.append(Paragraph(escape(chapter), chapter_style))
            for english_text, chinese_text in pairs:
                story.extend([
                    Paragraph(escape(english_text), english),
                    Paragraph(escape(chinese_text), chinese),
                ])
        story.append(PageBreak())
    story.extend([
        Spacer(1, 38 * mm), Paragraph("尾声 明天的一页<br/>Epilogue: Tomorrow's Page", title),
        Paragraph(f"<i>{TAGLINE}</i>", centered),
    ])
    document.build(story, onFirstPage=page, onLaterPages=page)


if __name__ == "__main__":
    SAMPLES.mkdir(exist_ok=True)
    write_txt()
    write_epub()
    write_pdf()
    print("Generated Moushroom sample books in samples/")
