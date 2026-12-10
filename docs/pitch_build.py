"""Build docs/pitch.pdf — Bondra's six-slide pitch plus two appendix pages.

Run from the repo root:  py docs/pitch_build.py
Requires reportlab (present in this environment). No network, no assets beyond
the certificate crop captured from the running app (docs/qa/certificate.png).

Every number is a demo parameter or a verified build/test result. The deck is
honest about what ran on preprod (the loan desk) and what is simulated (the
certificate walkthrough).
"""

from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas

W, H = landscape(A4)  # 842 x 595
M = 56  # margin

INK = HexColor("#08090d")
INK2 = HexColor("#12141d")
TEXT = HexColor("#e9e7e2")
DIM = HexColor("#9a978f")
FAINT = HexColor("#5f5d58")
GOLD = HexColor("#d8b46a")
MINT = HexColor("#7ad6b1")
RED = HexColor("#e8897c")
LINE = HexColor("#23262f")

SERIF = "Times-Roman"
SERIF_I = "Times-Italic"
SANS = "Helvetica"
SANS_B = "Helvetica-Bold"
MONO = "Courier"
MONO_B = "Courier-Bold"

OUT = Path(__file__).with_name("pitch.pdf")
CERT = Path(__file__).with_name("qa") / "certificate.png"

REPO = "https://github.com/rahaman786mys/bondra"
DEMO = "https://rahaman786mys.github.io/bondra/"
OPEN_TX = "https://preprod.cardanoscan.io/transaction/3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624"
REPAY_TX = "https://preprod.cardanoscan.io/transaction/05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee"
CI = "https://github.com/rahaman786mys/bondra/actions/workflows/ci.yml"


class Deck:
    def __init__(self, path: Path):
        self.c = canvas.Canvas(str(path), pagesize=(W, H))
        self.c.setTitle("Bondra — transferable fixed-term ADA certificates")
        self.c.setAuthor("Bondra")
        self.n = 0

    # ————— primitives —————
    def bg(self, accent="gold"):
        c = self.c
        c.setFillColor(INK)
        c.rect(0, 0, W, H, stroke=0, fill=1)
        c.setFillColor(HexColor("#16130b") if accent == "gold" else HexColor("#0b1613"))
        c.circle(W - 80, H - 60, 260, stroke=0, fill=1)
        c.setFillColor(INK)
        c.circle(W - 80, H - 60, 240, stroke=0, fill=1)

    def kicker(self, text, color=GOLD, y=H - M - 8, x=M):
        c = self.c
        c.setFillColor(color)
        c.setFont(MONO, 8)
        c.drawString(x, y, text.upper())

    def title(self, text, size=40, y=H - M - 58, color=TEXT, italic_part=None):
        c = self.c
        max_w = W - 2 * M

        def width_at(sz):
            if italic_part and italic_part in text:
                head, tail = text.split(italic_part, 1)
                return (
                    c.stringWidth(head, SERIF, sz)
                    + c.stringWidth(italic_part, SERIF_I, sz)
                    + c.stringWidth(tail, SERIF, sz)
                )
            return c.stringWidth(text, SERIF, sz)

        while size > 24 and width_at(size) > max_w:
            size -= 2
        if italic_part and italic_part in text:
            head, tail = text.split(italic_part, 1)
            c.setFillColor(color)
            c.setFont(SERIF, size)
            w = c.stringWidth(head, SERIF, size)
            c.drawString(M, y, head)
            c.setFillColor(GOLD)
            c.setFont(SERIF_I, size)
            c.drawString(M + w, y, italic_part)
            c.setFillColor(color)
            c.setFont(SERIF, size)
            c.drawString(M + w + c.stringWidth(italic_part, SERIF_I, size), y, tail)
        else:
            c.setFillColor(color)
            c.setFont(SERIF, size)
            c.drawString(M, y, text)

    def para(self, text, x, y, width, size=11, color=DIM, leading=17, font=SANS):
        c = self.c
        c.setFillColor(color)
        c.setFont(font, size)
        # Explicit newlines separate lines/blocks; the wrapper only breaks
        # overlong lines. This keeps bullet lists readable on a shared screen.
        for chunk in text.split("\n"):
            if chunk == "":
                y -= leading * 0.55
                continue
            words = chunk.split()
            line = ""
            for word in words:
                trial = f"{line} {word}".strip()
                if c.stringWidth(trial, font, size) <= width:
                    line = trial
                else:
                    c.drawString(x, y, line)
                    y -= leading
                    line = word
            if line:
                c.drawString(x, y, line)
                y -= leading
        return y

    def card(self, x, y, w, h, title, body, accent=GOLD):
        c = self.c
        c.setFillColor(INK2)
        c.setStrokeColor(LINE)
        c.roundRect(x, y, w, h, 10, stroke=1, fill=1)
        c.setFillColor(accent)
        c.setFont(MONO_B, 8)
        c.drawString(x + 16, y + h - 22, title.upper())
        self.para(body, x + 16, y + h - 42, w - 32, size=10, leading=15)

    def table(self, x, y, rows, col_widths, header=None, size=9.5, row_h=20):
        c = self.c
        cy = y
        if header:
            c.setFont(MONO_B, 7.5)
            c.setFillColor(FAINT)
            for (w, cell) in zip(col_widths, header):
                c.drawString(x, cy, cell.upper())
                x += w
            x -= sum(col_widths)
            cy -= 6
            c.setStrokeColor(LINE)
            c.line(x, cy, x + sum(col_widths), cy)
            cy -= 14
        for row in rows:
            for (w, cell) in zip(col_widths, row):
                color = TEXT if cell == row[0] else DIM
                if cell.startswith("+"):
                    color = MINT
                c.setFillColor(color)
                c.setFont(SANS if cell == row[0] else MONO, size if cell == row[0] else size - 1)
                c.drawString(x, cy, cell)
                x += w
            x -= sum(col_widths)
            cy -= row_h
        return cy

    def link(self, text, url, x, y, size=8.5, color=MINT, font=MONO):
        c = self.c
        c.setFillColor(color)
        c.setFont(font, size)
        c.drawString(x, y, text)
        w = c.stringWidth(text, font, size)
        c.linkURL(url, (x, y - 2, x + w, y + size + 2), relative=0)

    def footer(self, label):
        c = self.c
        c.setFillColor(FAINT)
        c.setFont(MONO, 7)
        c.drawString(M, 26, "BONDRA · CARDANO DEVX HACKATHON 2026")
        c.drawRightString(W - M, 26, label)
        self.n += 1

    def page(self, label="", accent="gold"):
        self.bg(accent)
        return self

    def end(self):
        self.c.showPage()

    def save(self):
        self.c.save()


def arrow(c, x1, y, x2, color=GOLD):
    c.setStrokeColor(color)
    c.setLineWidth(1.2)
    c.line(x1, y, x2 - 7, y)
    p = c.beginPath()
    p.moveTo(x2, y)
    p.lineTo(x2 - 9, y + 4)
    p.lineTo(x2 - 9, y - 4)
    p.close()
    c.setFillColor(color)
    c.drawPath(p, fill=1, stroke=0)


def build():
    d = Deck(OUT)

    # ————————————————————— 1 · COVER —————————————————————
    d.page()
    d.kicker("BONDRA · CARDANO DEVX HACKATHON 2026")
    d.title("The certificate", size=40, y=H - 150)
    d.title("changes hands.", size=40, y=H - 196)
    d.title("The remaining", size=40, y=H - 242, italic_part="remaining")
    d.title("payments follow.", size=40, y=H - 288)
    d.para(
        "Bondra lets Cardano treasuries issue transferable, fixed-term ADA "
        "certificates with coupons funded upfront.",
        M, H - 340, 360, size=13, color=TEXT, leading=21,
    )
    d.para(
        "A bearer certificate carries the unclaimed coupons and the principal claim. "
        "Whoever holds it owns what is left — no registry, no transfer agent.",
        M, 168, 360, size=10.5, color=DIM, leading=17,
    )

    if CERT.exists():
        d.c.setFillColor(HexColor("#1a1c22"))
        d.c.roundRect(452, 92, 344, 300, 6, stroke=0, fill=1)
        d.c.drawImage(
            str(CERT), 460, 100, width=328, height=284,
            preserveAspectRatio=True, anchor="c", mask="auto",
        )
        d.c.setFillColor(FAINT)
        d.c.setFont(MONO, 7)
        d.c.drawString(460, 78, "THE REAL CERTIFICATE · SIMULATED ADA")

    d.c.setFillColor(GOLD)
    d.c.setFont(MONO, 8)
    d.c.drawString(M, 118, "100 ADA PRINCIPAL  ·  FOUR 2.50 ADA COUPONS  ·  TRANSFERABLE AT ANY STEP")
    d.footer("01 · COVER")
    d.end()

    # ————————————————————— 2 · WHO FUNDS —————————————————————
    d.page()
    d.kicker("WHO FUNDS THE COUPONS")
    d.title("The treasury funds the coupons upfront.", italic_part="upfront.")

    c = d.c
    # flow A — sponsor to reserve
    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(M, 330, 200, 92, 10, stroke=1, fill=1)
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(M + 14, 400, "SPONSORING TREASURY")
    d.para("already budgets holder incentives", M + 14, 382, 172, size=9, color=DIM, leading=13)

    arrow(c, M + 208, 368, 314)
    c.setFillColor(FAINT); c.setFont(MONO, 7)
    c.drawString(M + 214, 318, "FUNDS UPFRONT")

    c.setFillColor(INK2); c.setStrokeColor(GOLD)
    c.roundRect(316, 330, 250, 92, 10, stroke=1, fill=1)
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(330, 400, "PREFUNDED COUPON RESERVE")
    d.para("6,000 ADA for a 100,000 ADA series.\nCoupons are covered by construction.",
           330, 382, 222, size=9, color=DIM, leading=13)

    # flow B — holder to certificate
    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(M, 190, 160, 92, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(M + 14, 260, "HOLDER")
    d.para("deposits 100 ADA principal", M + 14, 242, 132, size=9, color=DIM, leading=13)

    arrow(c, M + 168, 228, 236)
    c.setFillColor(FAINT); c.setFont(MONO, 7)
    c.drawString(M + 172, 178, "PRINCIPAL")

    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(238, 190, 190, 92, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(252, 260, "CERTIFICATE")
    d.para("minted at the holder's stake credential.\nThe step lives in the asset name.",
           252, 242, 162, size=9, color=DIM, leading=13)

    arrow(c, 434, 228, 502)
    c.setFillColor(FAINT); c.setFont(MONO, 7)
    c.drawString(438, 178, "BEARER")

    c.setFillColor(INK2); c.setStrokeColor(GOLD)
    c.roundRect(504, 190, 282, 92, 10, stroke=1, fill=1)
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(518, 260, "WHAT THE CERTIFICATE CARRIES")
    d.para("four 2.50 ADA coupons · 100 ADA principal at maturity.\nSell it and both claims move.",
           518, 242, 254, size=9, color=DIM, leading=13)

    d.para(
        "The loan desk is a separate product: ADA against overcollateralised escrows. "
        "It can grow the reserve, but the coupons never depend on borrower demand.",
        M, 132, W - 2 * M, size=11, color=TEXT, leading=18,
    )
    d.footer("02 · THE FUNDING MODEL")
    d.end()

    # ————————————————————— 3 · TRANSFER —————————————————————
    d.page("mint")
    d.kicker("THE TRANSFER", color=MINT)
    d.title("Watch the remaining payments move.", italic_part="move.")
    c = d.c

    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(M, 150, 330, 260, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(M + 16, 386, "HOLDER · AFTER COUPON 1")
    d.para(
        "• Coupon 1 — redeemed: 2.50 ADA paid\n\n"
        "• Coupons 2–4 — unclaimed, travel with it\n\n"
        "• Principal — 100 ADA at maturity\n\n"
        "• Holds — the certificate",
        M + 16, 354, 298, size=10.5, color=DIM, leading=16,
    )
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(M + 16, 166, "7.50 ADA STILL INSIDE")

    arrow(c, 394, 280, 446)
    c.setFillColor(FAINT); c.setFont(MONO, 7)
    c.drawString(398, 290, "TRANSFER")

    c.setFillColor(INK2); c.setStrokeColor(MINT)
    c.roundRect(456, 150, 330, 260, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(472, 386, "BUYER · AFTER TRANSFER")
    d.para(
        "• Receives coupons 2–4: 7.50 ADA\n\n"
        "• Receives the 100 ADA principal claim\n\n"
        "• Pays the agreed price\n\n"
        "• Holds the same certificate, same asset",
        472, 354, 298, size=10.5, color=DIM, leading=16,
    )
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(472, 166, "NOTHING ELSE MOVES")

    d.para(
        "The certificate is the claim. There is no registry update and no second instrument: "
        "the remaining coupons and the principal right are inside the asset that changed hands.",
        M, 112, W - 2 * M, size=10.5, color=TEXT, leading=16,
    )
    d.footer("03 · THE PAYOFF")
    d.end()

    # ————————————————————— 4 · EVIDENCE —————————————————————
    d.page()
    d.kicker("EVIDENCE")
    d.title("What actually ran on Cardano.", italic_part="ran")

    c = d.c
    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(M, 232, 350, 158, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(M + 16, 372, "LOAN DESK · PREPROD")
    for i, (big, label) in enumerate([("150 ADA", "COLLATERAL LOCKED"), ("50 ADA", "BORROWED"), ("50 ADA", "REPAID · 0 INTEREST")]):
        c.setFillColor(TEXT); c.setFont(SERIF, 23)
        c.drawString(M + 16 + i * 112, 322, big)
        c.setFillColor(FAINT); c.setFont(MONO, 6.5)
        c.drawString(M + 16 + i * 112, 308, label)
    c.setStrokeColor(LINE); c.line(M + 16, 294, M + 334, 294)
    d.para("split pool: 10 + 50 ADA inputs; the desk recovered the debt and returned the remainder.",
           M + 16, 276, 318, size=8.8, color=DIM, leading=13)

    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(M + 370, 232, 350, 158, 10, stroke=1, fill=1)
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(M + 386, 372, "CERTIFICATE WALKTHROUGH · SIMULATION")
    c.setFillColor(TEXT); c.setFont(SERIF, 19)
    c.drawString(M + 386, 322, "mint › claim › redeem › transfer")
    c.setStrokeColor(LINE); c.line(M + 386, 304, M + 704, 304)
    d.para("no funds move in this walkthrough; the buyer receives the unclaimed coupons and principal claim.",
           M + 386, 284, 318, size=8.8, color=DIM, leading=13)

    d.link("OPEN  3ad9c209…bd69a624  ↗", OPEN_TX, M, 204, size=8)
    d.link("REPAY 05c93b5f…d9fceaee  ↗", REPAY_TX, M + 370, 204, size=8)

    d.c.setFillColor(FAINT); d.c.setFont(MONO, 7)
    d.c.drawString(M, 184, "EVERY HASH OPENS THE PREPROD EXPLORER")
    d.c.drawString(M + 370, 184, "HOSTED DEMO: CERTIFICATE ONLY, CLEARLY LABELLED")

    d.c.setFillColor(LINE)
    d.c.line(M, 152, W - M, 152)

    d.para(
        "ContractsLibrary supplies the CIP-113 vault, coupon policy and typed Settings. "
        "Bondra adds the Aiken loan desk, the MeshJS builders and the app.",
        M, 128, W - 2 * M, size=10.5, color=TEXT, leading=16,
    )
    d.footer("04 · EVIDENCE")
    d.end()

    # ————————————————————— 5 · WHO PAYS —————————————————————
    d.page()
    d.kicker("POSSIBLE PROFITABILITY")
    d.title("Who pays Bondra? A sponsoring treasury.", italic_part="sponsoring treasury.")

    c = d.c
    boxes = [
        (M, 210, "100,000 ADA SERIES", "a capped series,\nnot an open-ended fund"),
        (M + 236, 210, "6,000 ADA PREFUNDED", "6% / term coupon reserve\nfunded at issuance"),
        (M + 472, 200, "500–1,000 ADA FEES", "50–100 bps gross\nissuance fee"),
    ]
    for x, w, head, body in boxes:
        c.setFillColor(INK2); c.setStrokeColor(GOLD if "FEES" in head else LINE)
        c.roundRect(x, 262, w, 104, 10, stroke=1, fill=1)
        c.setFillColor(GOLD); c.setFont(MONO_B, 8)
        c.drawString(x + 14, 342, head)
        d.para(body, x + 14, 324, w - 28, size=9.5, color=DIM, leading=14)
    arrow(c, M + 214, 314, M + 236)
    arrow(c, M + 450, 314, M + 472)

    d.c.setFillColor(FAINT); d.c.setFont(MONO, 7)
    d.c.drawString(M, 246, "PROPOSED PRICING · SERVICING QUOTED SEPARATELY · NETWORK COSTS PASS-THROUGH")

    d.para(
        "The first customer already budgets holder incentives. It commits the coupon reserve "
        "upfront, so the instrument is covered by construction; Bondra charges for issuance and "
        "servicing rather than promising a yield it cannot fund.",
        M, 196, W - 2 * M, size=11, color=TEXT, leading=18,
    )
    d.para(
        "The 48% desk-utilisation figure is a modeled coupon-cost offset, not operating "
        "break-even. Assumptions and the 1%-utilisation case are in Appendix A2.",
        M, 138, W - 2 * M, size=9.5, color=DIM, leading=15,
    )
    d.c.setFillColor(FAINT); d.c.setFont(MONO, 7)
    d.c.drawString(M, 108, "NO EMISSIONS · NO PROTOCOL TOKEN · THE RESERVE PAYS THE INSTRUMENT")
    d.footer("05 · BUSINESS MODEL")
    d.end()

    # ————————————————————— 6 · CLOSE —————————————————————
    d.page()
    d.kicker("NEXT MILESTONE")
    d.title("One paid treasury pilot.", size=44, italic_part="paid")
    d.para(
        "A capped series from one treasury, with measured issuance and servicing costs. "
        "That is the milestone; the loan desk remains a separate experiment.",
        M, H - 210, 560, size=12, color=TEXT, leading=20,
    )

    d.card(M, 230, 210, 110, "One sponsor", "a treasury that already pays holder incentives")
    d.card(M + 226, 230, 210, 110, "One series", "capped size, prefunded coupon reserve")
    d.card(M + 452, 230, 210, 110, "Measured", "issuance and servicing cost per series")

    d.c.setFillColor(GOLD); d.c.setFont(MONO_B, 8)
    d.c.drawString(M, 196, "TEAM")
    d.c.setFillColor(TEXT); d.c.setFont(SANS, 12)
    d.c.drawString(M + 70, 196, "Bondra · rahaman786mys")

    d.c.setFillColor(GOLD); d.c.setFont(MONO_B, 8)
    d.c.drawString(M, 168, "REPOSITORY")
    d.link("github.com/rahaman786mys/bondra", REPO, M + 92, 168, size=9)
    d.c.setFillColor(GOLD); d.c.setFont(MONO_B, 8)
    d.c.drawString(M, 144, "HOSTED DEMO")
    d.link("rahaman786mys.github.io/bondra", DEMO, M + 100, 144, size=9)

    d.c.setFillColor(FAINT); d.c.setFont(MONO, 7)
    d.c.drawString(M, 106, "THE CERTIFICATE CHANGES HANDS · THE REMAINING PAYMENTS FOLLOW")
    d.footer("06 · CLOSE")
    d.end()

    # ————————————————————— A1 · EVIDENCE DETAIL —————————————————————
    d.page()
    d.kicker("APPENDIX A1 · EVIDENCE DETAIL")
    d.title("Verified against the candidate commit.", size=34)
    d.table(
        M, H - 180,
        [
            ["Aiken validators", "25 checks · 0 errors · 0 warnings"],
            ["Off-chain unit tests", "9 / 9"],
            ["Devnet CI run", "11 tests: 9 unit + 2 Yaci end-to-end"],
            ["Yaci end-to-end", "open + repay on a split pool · paused lending rejected"],
            ["Preprod loan desk", "open and repay receipts, slide 4"],
            ["Hosted demo", "certificate walkthrough only · no funds move"],
        ],
        [190, 540], header=["LAYER", "RESULT"], row_h=26,
    )
    d.para(
        "Reproduce locally with just build && just test (the devnet leg is required in the "
        "submission environment). The same suite runs on every push in GitHub Actions.",
        M, 212, W - 2 * M, size=10.5, color=TEXT, leading=17,
    )
    d.link("CI workflow · github.com/rahaman786mys/bondra/actions/workflows/ci.yml", CI, M, 164, size=8)
    d.para(
        "Only the SHA submitted by 13 December 2026, 18:00 UTC is judged; this deck describes "
        "that commit. Test counts are from the exact candidate, not an earlier revision.",
        M, 128, W - 2 * M, size=9, color=FAINT, leading=14,
    )
    d.footer("A1 · EVIDENCE")
    d.end()

    # ————————————————————— A2 · MECHANICS & ECONOMICS —————————————————————
    d.page()
    d.kicker("APPENDIX A2 · MECHANICS & ECONOMICS")
    d.title("How the desk prices, and what 48% means.", size=32)
    d.table(
        M, H - 180,
        [
            ["Escrow datum", "borrower · note policy · principal · collateral · opened_at · rate · term"],
            ["Interest", "finite upper validity bound, capped at the term"],
            ["Rate / term", "snapshotted at open; Settings changes apply to new loans"],
            ["Escrow pairing", "exactly one escrow per transaction; datum and value from one output"],
            ["Pause", "gates mint/lend only; repay, settle and liquidation stay open"],
            ["Liquidation", "debt recovered from collateral · remainder to the borrower"],
        ],
        [190, 540], header=["INVARIANT", "ENFORCEMENT"], row_h=24,
    )

    d.c.setFillColor(GOLD); d.c.setFont(MONO_B, 8)
    d.c.drawString(M, 190, "THE 48% FIGURE IS A MODELED COUPON-COST OFFSET")
    d.para(
        "6% coupon ÷ (12% borrower interest + 0.5% origination) gives about 48% desk utilisation. "
        "It assumes equal bond and desk capital, four full interest steps at 300 bps and a "
        "collected 50 bps origination fee. At 1% utilisation the same model yields 0.125% of "
        "desk capital per term, before costs. Operating break-even additionally requires fee "
        "revenue to cover issuance, servicing, security and acquisition.",
        M, 168, W - 2 * M, size=9.5, color=DIM, leading=15,
    )
    d.footer("A2 · MECHANICS")
    d.end()

    d.save()
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    build()
