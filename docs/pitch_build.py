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
    d.title("Its unclaimed", size=40, y=H - 242)
    d.title("coupons and principal", size=40, y=H - 288)
    d.title("claim follow it.", size=40, y=H - 334)
    d.para(
        "The certificate carries the unclaimed coupons and the principal claim. When it changes "
        "hands, those rights go to the new holder.",
        M, H - 386, 360, size=13, color=TEXT, leading=21,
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
        d.c.drawString(460, 78, "BONDRA CERTIFICATE · SIMULATION")

    d.c.setFillColor(GOLD)
    d.c.setFont(MONO, 8)
    d.c.drawString(M, 118, "SIMULATION · 100 ADA PRINCIPAL · FOUR 2.50 ADA COUPONS · 10% PER TERM")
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
    c.drawString(330, 400, "MODELED COUPON RESERVE")
    d.para("6,000 ADA for a 100,000 ADA series at 6% per term.",
           330, 382, 222, size=9, color=DIM, leading=13)

    # flow B — holder to certificate
    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(M, 190, 160, 92, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(M + 14, 260, "HOLDER · SIMULATION")
    d.para("Deposits 100 ADA principal.", M + 14, 242, 132, size=9, color=DIM, leading=13)

    arrow(c, M + 168, 228, 236)
    c.setFillColor(FAINT); c.setFont(MONO, 7)
    c.drawString(M + 172, 178, "PRINCIPAL")

    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(238, 190, 190, 92, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(252, 260, "CERTIFICATE")
    d.para("The certificate sits at the holder's stake credential. Its asset name tracks the coupon step.",
           252, 242, 162, size=9, color=DIM, leading=13)

    arrow(c, 434, 228, 502)
    c.setFillColor(FAINT); c.setFont(MONO, 7)
    c.drawString(438, 178, "BEARER")

    c.setFillColor(INK2); c.setStrokeColor(GOLD)
    c.roundRect(504, 190, 282, 92, 10, stroke=1, fill=1)
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(518, 260, "CLAIMS · SIMULATION")
    d.para("Four 2.50 ADA coupons and 100 ADA principal at maturity. Unclaimed rights follow the certificate.",
           518, 242, 254, size=9, color=DIM, leading=13)

    d.para(
        "The loan desk lends ADA against separate ADA collateral. Interest stays in the pool. "
        "Bondra has no mechanism to send that interest to the coupon reserve.",
        M, 132, W - 2 * M, size=11, color=TEXT, leading=18,
    )
    d.footer("02 · THE FUNDING MODEL")
    d.end()

    # ————————————————————— 3 · TRANSFER —————————————————————
    d.page("mint")
    d.kicker("THE TRANSFER · SIMULATION", color=MINT)
    d.title("Watch the remaining payments move.", italic_part="move.")
    c = d.c

    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(M, 150, 330, 260, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(M + 16, 386, "HOLDER · AFTER COUPON 1")
    d.para(
        "• Coupon 1 — 2.50 ADA paid to the Holder\n\n"
        "• Coupons 2–4 — still unclaimed\n\n"
        "• Principal — 100 ADA at maturity\n\n"
        "• Holder signs the simulated transfer",
        M + 16, 354, 298, size=10.5, color=DIM, leading=16,
    )
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(M + 16, 166, "7.50 ADA IN UNCLAIMED COUPONS")

    arrow(c, 394, 280, 446)
    c.setFillColor(FAINT); c.setFont(MONO, 7)
    c.drawString(398, 290, "TRANSFER")

    c.setFillColor(INK2); c.setStrokeColor(MINT)
    c.roundRect(456, 150, 330, 260, 10, stroke=1, fill=1)
    c.setFillColor(MINT); c.setFont(MONO_B, 8)
    c.drawString(472, 386, "BUYER · AFTER TRANSFER")
    d.para(
        "• Receives the right to claim coupons 2–4\n\n"
        "• Receives the 100 ADA principal claim\n\n"
        "• Holds the transferred certificate\n\n"
        "• Coupon 1 remains paid to the Holder",
        472, 354, 298, size=10.5, color=DIM, leading=16,
    )
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(472, 166, "7.50 ADA IN COUPON CLAIMS + 100 ADA PRINCIPAL")

    d.para(
        "The transfer changes who can claim future payments. The Simulation does not settle a "
        "sale or pay the remaining coupons at transfer.",
        M, 112, W - 2 * M, size=10.5, color=TEXT, leading=16,
    )
    d.footer("03 · THE PAYOFF")
    d.end()

    # ————————————————————— 4 · EVIDENCE —————————————————————
    d.page()
    d.kicker("PREPROD RECEIPTS · SIMULATION")
    d.title("On-chain receipts. Simulated transfer.", italic_part="Simulated transfer.")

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
    d.para("Open used 10 + 50 ADA pool inputs. Repay restored 50 ADA to the pool and returned all 150 ADA of collateral.",
           M + 16, 276, 318, size=8.8, color=DIM, leading=13)

    c.setFillColor(INK2); c.setStrokeColor(LINE)
    c.roundRect(M + 370, 232, 350, 158, 10, stroke=1, fill=1)
    c.setFillColor(GOLD); c.setFont(MONO_B, 8)
    c.drawString(M + 386, 372, "CERTIFICATE WALKTHROUGH · SIMULATION")
    c.setFillColor(TEXT); c.setFont(SERIF, 19)
    c.drawString(M + 386, 322, "mint › claim › redeem › transfer")
    c.setStrokeColor(LINE); c.line(M + 386, 304, M + 704, 304)
    d.para("The Buyer can claim coupons 2–4 when due and 100 ADA at maturity. All balances in this walkthrough are simulated.",
           M + 386, 284, 318, size=8.8, color=DIM, leading=13)

    d.link("OPEN  3ad9c209…bd69a624  ↗", OPEN_TX, M, 212, size=8)
    d.link("REPAY 05c93b5f…d9fceaee  ↗", REPAY_TX, M, 198, size=8)

    d.c.setFillColor(FAINT); d.c.setFont(MONO, 7)
    d.c.drawString(M, 180, "CARDANO PREPROD · HISTORICAL RECEIPTS")
    d.c.drawString(M + 370, 212, "CERTIFICATE TRANSFER SHOWN IN SIMULATION")

    d.c.setFillColor(LINE)
    d.c.line(M, 158, W - M, 158)

    d.para(
        "ContractsLibrary supplies the CIP-113 vault, coupon policy and typed Settings. "
        "Bondra adds the Aiken loan desk, the MeshJS builders and the app.",
        M, 132, W - 2 * M, size=10.5, color=TEXT, leading=16,
    )
    d.footer("04 · EVIDENCE")
    d.end()

    # ————————————————————— 5 · WHO PAYS —————————————————————
    d.page()
    d.kicker("SPONSOR PRICING · MODEL")
    d.title("Who pays Bondra? A sponsoring treasury.", italic_part="sponsoring treasury.")

    c = d.c
    boxes = [
        (M, 210, "100,000 ADA SERIES", "Illustrative cap for one treasury series"),
        (M + 236, 210, "6,000 ADA COUPON RESERVE", "6% term coupon, funded upfront by the treasury"),
        (M + 472, 200, "500–1,000 ADA GROSS FEES", "Illustrative issuance fee at 50–100 bps"),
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
    d.c.drawString(M, 246, "SERVICING QUOTED SEPARATELY · NETWORK COSTS PASSED THROUGH")

    d.para(
        "The first customer is a treasury that already budgets holder incentives. It funds the "
        "coupon reserve and pays Bondra to issue and service the series. The pilot measures whether "
        "those fees cover delivery costs.",
        M, 196, W - 2 * M, size=11, color=TEXT, leading=18,
    )
    d.para(
        "Appendix A2 models how much desk income could offset coupon cost if it were remitted. "
        "The loan desk and coupon reserve operate separately today.",
        M, 138, W - 2 * M, size=9.5, color=DIM, leading=15,
    )
    d.c.setFillColor(FAINT); d.c.setFont(MONO, 7)
    d.c.drawString(M, 108, "NO EMISSIONS · NO PROTOCOL TOKEN · THE RESERVE PAYS THE INSTRUMENT")
    d.footer("05 · BUSINESS MODEL")
    d.end()

    # ————————————————————— 6 · CLOSE —————————————————————
    d.page()
    d.kicker("NEXT MILESTONE")
    d.title("One paid, capped treasury pilot.", size=44, italic_part="paid")
    d.para(
        "One treasury funds a capped coupon series and pays Bondra to issue and service it. The "
        "pilot measures the revenue and delivery cost of that series.",
        M, H - 210, 560, size=12, color=TEXT, leading=20,
    )

    d.card(M, 230, 210, 110, "One sponsor", "a treasury that already pays holder incentives")
    d.card(M + 226, 230, 210, 110, "One series", "capped size, prefunded coupon reserve")
    d.card(M + 452, 230, 210, 110, "Measured", "fee revenue and cost per series")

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
    d.c.drawString(M, 106, "THE CERTIFICATE CHANGES HANDS · UNCLAIMED COUPONS AND PRINCIPAL FOLLOW")
    d.footer("06 · CLOSE")
    d.end()

    # ————————————————————— A1 · EVIDENCE DETAIL —————————————————————
    d.page()
    d.kicker("APPENDIX A1 · EVIDENCE DETAIL")
    d.title("Build, test and chain evidence.", size=34)
    d.table(
        M, H - 180,
        [
            ["Aiken validators", "25 checks · 0 errors · 0 warnings"],
            ["Off-chain unit tests", "9 passed"],
            ["Yaci smoke test", "1 passed"],
            ["Yaci desk scenarios", "2 passed · open -> repay; builder rejects paused lending"],
            ["Public Preprod", "Desk open and repay · split pool and full collateral return"],
            ["Hosted Simulation", "Mint -> claim -> redeem -> transfer · no funds move"],
            ["Separate CIP-113 CLI run", "Owner-reported Yaci lifecycle · outside the required CI suite"],
        ],
        [190, 540], header=["LAYER", "RESULT"], row_h=24,
    )
    d.para(
        "Local reproduction: just build and CARDANO_INIT_REQUIRE_DEVNET=1 just test. The required "
        "devnet suite exercises the loan desk. The separate CIP-113 CLI harness is documented in "
        "the README.",
        M, 206, W - 2 * M, size=10.5, color=TEXT, leading=17,
    )
    d.link("CI workflow · github.com/rahaman786mys/bondra/actions/workflows/ci.yml", CI, M, 164, size=8)
    d.para(
        "The Preprod receipts cover the loan desk. The certificate walkthrough is a Simulation.",
        M, 128, W - 2 * M, size=9, color=FAINT, leading=14,
    )
    d.footer("A1 · EVIDENCE")
    d.end()

    # ————————————————————— A2 · MECHANICS & ECONOMICS —————————————————————
    d.page()
    d.kicker("APPENDIX A2 · MECHANICS & ECONOMICS")
    d.title("Desk rules and the coupon-cost model.", size=32)
    d.table(
        M, H - 180,
        [
            ["Escrow identity", "Stores the borrower, note policy and name, and the loan's terms."],
            ["Interest", "Uses the finite upper validity bound, capped at the snapshotted term."],
            ["Opening checks", "One desk escrow output; value and datum read from that output."],
            ["Exit pairing", "Exits have no independent one-to-one escrow/pool pairing check."],
            ["Pause", "Blocks note minting and lending. Exits still require readable Settings."],
            ["Liquidation", "Strictly after deadline; burn the note; debt to pool, surplus to borrower."],
            ["Settings authority", "One authorized key; propose then apply; Preprod delay is zero."],
        ],
        [190, 540], header=["RULE", "SCOPE"], row_h=24,
    )

    d.c.setFillColor(GOLD); d.c.setFont(MONO_B, 8)
    d.c.drawString(M, 190, "THE 48% FIGURE IS A MODELED COUPON-COST OFFSET")
    d.para(
        "With equal bond and desk capital, four full steps at 300 bps and a collected 50 bps "
        "origination fee, 6% ÷ (12% + 0.5%) implies about 48% utilisation. At 1% utilisation, "
        "modeled gross desk income is 0.125% of desk capital per term, before costs. The fee and "
        "remittance are modeled. Operating break-even depends on fee revenue and delivery costs.",
        M, 168, W - 2 * M, size=9.5, color=DIM, leading=15,
    )
    d.footer("A2 · MECHANICS")
    d.end()

    d.save()
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    build()
