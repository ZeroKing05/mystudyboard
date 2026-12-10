"""Builds tests/fixtures/lecture.pdf: a short Greek lecture on biological nitrogen removal."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "lecture.pdf"
pdfmetrics.registerFont(TTFont("DejaVu", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))

PAGES = [
    ("Βιολογική απομάκρυνση αζώτου", [
        "Στα λύματα το άζωτο υπάρχει κυρίως ως αμμωνιακό άζωτο (NH₄⁺).",
        "Η περίσσεια αζώτου προκαλεί ευτροφισμό στους υδάτινους αποδέκτες.",
        "Η βιολογική απομάκρυνση γίνεται σε δύο στάδια:",
        "1. Νιτροποίηση  2. Απονιτροποίηση",
    ]),
    ("Νιτροποίηση", [
        "Η Νιτροποίηση είναι η οξείδωση του αμμωνιακού αζώτου σε νιτρικά.",
        "Γίνεται σε αερόβιες συνθήκες, με παρουσία οξυγόνου (O₂).",
        "Στάδιο 1: NH₄⁺ → NO₂⁻ (βακτήρια Nitrosomonas)",
        "Στάδιο 2: NO₂⁻ → NO₃⁻ (βακτήρια Nitrobacter)",
        "Απαιτούνται περίπου 4,57 g O₂ ανά g αζώτου που οξειδώνεται.",
    ]),
    ("Απονιτροποίηση", [
        "Η Απονιτροποίηση είναι η αναγωγή των νιτρικών σε αέριο άζωτο.",
        "Γίνεται σε ανοξικές συνθήκες, χωρίς διαλυμένο οξυγόνο.",
        "NO₃⁻ → NO₂⁻ → NO → N₂O → N₂ ↑",
        "Χρειάζεται πηγή άνθρακα (π.χ. μεθανόλη) για τα βακτήρια.",
        "Τελικό αποτέλεσμα: απομάκρυνση αζώτου με τη μορφή αερίου (N₂).",
    ]),
]

c = canvas.Canvas(str(OUT), pagesize=A4)
w, h = A4
for title, lines in PAGES:
    c.setFont("DejaVu", 22)
    c.drawString(60, h - 90, title)
    c.setFont("DejaVu", 13)
    y = h - 140
    for line in lines:
        c.drawString(60, y, line)
        y -= 26
    c.showPage()
c.save()
print(OUT, OUT.stat().st_size)
