"""Build docs/pitch.pdf — Bondra's 10-slide pitch deck.

Run from the repo root:  py docs/pitch_build.py
Requires reportlab (present in this environment). No network, no assets.

The deck is honest about scope: every number it cites is either a demo
parameter or a verified build/test result. Team/links are placeholders the
owner fills in before submitting.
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


class Deck:
    def __init__(self, path: Path):
        self.c = canvas.Canvas(str(path), pagesize=(W, H))
        self.c.setTitle("Bondra — fixed-term bonds on Cardano")
        self.c.setAuthor("Bondra")
        self.n = 0

    # ————— primitives —————
    def bg(self, accent="gold"):
        c = self.c
        c.setFillColor(INK)
        c.rect(0, 0, W, H, stroke=0, fill=1)
        # soft corner glows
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
        words = text.split()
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
        return y - leading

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


def build():
    d = Deck(OUT)

    # 1 — cover
    d.page()
    d.kicker("BONDRA PROTOCOL · CARDANO")
    d.title("Fixed-term bonds, on chain.", size=56, y=H - 170, italic_part="on chain.")
    d.para(
        "A transferable bond certificate with baked coupons and a lending desk that funds them. "
        "Composed on IOG's contracts-library, enforced by Aiken.",
        M, H - 300, 520, size=13, color=DIM, leading=21,
    )
    d.c.setFillColor(GOLD)
    d.c.setFont(MONO, 9)
    d.c.drawString(M, 120, "DEPOSIT > CERTIFICATE > COUPON STEPS > MATURITY")
    d.c.setFillColor(FAINT)
    d.c.setFont(MONO, 8)
    d.c.drawString(M, 96, "CARDANO DEVX HACKATHON · DECEMBER 2026")
    d.footer("01 · COVER")
    d.end()

    # 2 — the gap
    d.page()
    d.kicker("THE GAP")
    d.title("Bonds on Cardano lack custody, events and transfer.")
    y = H - 250
    d.card(M, y, 230, 110, "No transferable primitive",
           "Certificates are receipts: they cannot be sold, so holders are locked in until maturity.")
    d.card(M + 246, y, 230, 110, "Yield without a desk",
           "ADA sits idle; fixed-term credit needs a pool, collateral and settlement — not a spreadsheet.")
    d.card(M + 492, y, 230, 110, "Trust by promise",
           "Coupon schedules, deadlines and LTV enforced by an operator cannot be verified by a buyer.")
    d.c.setFillColor(GOLD)
    d.c.setFont(MONO_B, 8)
    d.c.drawString(M, 312, "CARDANO DEFI 51.3/100   ·   ON-CHAIN CREDIT 42.5   ·   YIELD VAULTS 36.3   ·   LENDING UTILISATION 1.0%")
    d.c.setFillColor(FAINT)
    d.c.setFont(MONO, 7)
    d.c.drawString(M, 296, "SOURCE: CARDANO DEFI ECOSYSTEM ASSESSMENT, DEC 2026 — 25 CATEGORIES, TIER-WEIGHTED")
    d.para(
        "Bondra answers with one composed object: a CIP-113 certificate whose step lives in the asset "
        "name, a coupon token whose value lives in the asset name, and a loan desk whose terms live in "
        "a governed Settings datum.",
        M, 190, W - 2 * M, size=12, color=TEXT, leading=19,
    )
    d.footer("02 · PROBLEM")
    d.end()

    # 3 — the instrument
    d.page()
    d.kicker("THE INSTRUMENT · BOND-4")
    d.title("Deposit once, claim in steps, retire at maturity.")
    steps = [
        ("DEPOSIT", "principal > vault\ncertificate step 0 minted"),
        ("CLAIM k", "cert advances\ncoupon cNt(amount k) minted"),
        ("REDEEM", "burn cNt at vault\npaid exactly its name"),
        ("MATURITY", "cert retires\nprincipal coupon minted"),
    ]
    x = M
    for i, (t, b) in enumerate(steps):
        d.c.setFillColor(INK2)
        d.c.setStrokeColor(HexColor("#3a3320") if i < 3 else LINE)
        d.c.roundRect(x, H - 360, 165, 130, 10, stroke=1, fill=1)
        d.c.setFillColor(GOLD)
        d.c.setFont(MONO_B, 8)
        d.c.drawString(x + 14, H - 250, t)
        d.c.setFillColor(DIM)
        d.c.setFont(SANS, 9.5)
        for j, line in enumerate(b.split("\n")):
            d.c.drawString(x + 14, H - 274 - j * 16, line)
        x += 180
    d.c.setFillColor(FAINT)
    d.c.setFont(MONO, 8)
    d.c.drawString(M, H - 400, "DEMO PARAMETERS · 100 ADA UNIT · 4 STEPS · 2.50 ADA/STEP · 10% PER TERM")
    d.para(
        "Coupon terms are baked into the vault's coupon policy at deploy time — the vault needs no "
        "oracle and no schedule keeper. Whoever holds the certificate when a step arrives receives "
        "that coupon.",
        M, H - 446, W - 2 * M, size=12, color=TEXT, leading=19,
    )
    d.footer("03 · MECHANISM")
    d.end()

    # 4 — transferability
    d.page()
    d.kicker("WHY IT IS A BOND, NOT A RECEIPT")
    d.title("The certificate is the claim — sell it and the future follows.")
    d.para(
        "The certificate is a CIP-113 asset at the holder's stake credential. Transferring it moves "
        "the remaining coupons and the principal claim atomically: the vault never learns who owns it.",
        M, H - 170, 700, size=12, color=TEXT, leading=19,
    )
    y = H - 300
    d.table(M, y, [
        ["Coupon token", "cNt · asset name = lovelace amount"],
        ["Redemption", "burn-to-pay at the vault · exact"],
        ["Double redeem", "impossible — the token is destroyed"],
        ["Graduation", "principal-only coupon at maturity"],
        ["Custody", "programmable logic base, holder-staked"],
    ], [220, 520], header=["PROPERTY", "ENFORCED BY"])
    d.card(M + 470, 120, 260, 120, "The test that matters",
           "Transfer the certificate, then have the new holder claim the rest. Walked in the browser "
           "demo and covered by the library's e2e.")
    d.footer("04 · TRANSFERABILITY")
    d.end()

    # 5 — loan desk
    d.page("mint")
    d.kicker("THE LOAN DESK", color=MINT)
    d.title("Collateral locks, notes unlock, interest funds coupons.")
    y = H - 200
    d.card(M, 250, 340, 140, "One script, datum-dispatched",
           "Pool UTxOs carry PoolDatum; escrows carry LoanEscrowDatum. Branches find each other from "
           "their own input address — no self-referential script parameters.")
    d.card(M + 360, 250, 340, 140, "One-shot notes",
           "Opening a loan spends the borrower's seed UTxO to mint a note NFT. Burning exactly -1 is "
           "the only way collateral leaves.")
    rows = [
        ["Lend", "note +1 · escrow created · pool -principal · LTV bound"],
        ["Settle", "note -1 · pool +principal+interest · escrow paired"],
        ["Repay", "borrower signs · debt settled · collateral back"],
        ["Liquidate", "after deadline · keeper settles · collateral back"],
    ]
    d.table(M, 222, rows, [110, 630], header=["REDEEMER", "MUST HOLD"], row_h=18)
    d.para("Interest is linear per coupon step from Settings; there is no oracle anywhere in the desk.",
           M, 112, W - 2 * M, size=11, color=DIM, leading=17)
    d.footer("05 · LOAN DESK")
    d.end()

    # 6 — composition
    d.page()
    d.kicker("COMPOSED, NOT FORKED")
    d.title("Reuse the library where it is strong; write only what is missing.")
    y = H - 200
    d.card(M, 170, 350, 200, "contracts-library (reused)",
           "Event-triggered assets · vault + coupon policy · issuance minting · programmable logic "
           "base custody · registry · Settings governance (typed) · MeshJS builders.")
    d.card(M + 370, 170, 350, 200, "Bondra (new)",
           "loan_desk spend validator (pool + escrows) · loan_note one-shot policy · settings "
           "envelope + interest/LTV math · MeshJS loan builders + CLI · 5-screen web app + demo engine.")
    d.para(
        "The whole product stays inside the hackathon brief: cardano-init scaffold, contracts-library "
        "as the load-bearing core, and tests for every validator Bondra adds.",
        M, 110, W - 2 * M, size=11, color=DIM, leading=17,
    )
    d.footer("06 · ARCHITECTURE")
    d.end()

    # 7 — governance & safety
    d.page()
    d.kicker("GOVERNANCE & SAFETY")
    d.title("No admin key inside the desk. Terms are read, visible, delayed.")
    y = H - 210
    d.table(M, y, [
        ["pause_protocol", "stops new lending and settlement"],
        ["interest_bps_per_step", "linear per-step interest, read at close"],
        ["max_ltv_bps", "principal × 10,000 ≤ collateral × LTV"],
        ["loan_term_steps", "deadline = opened_at + term × interval"],
    ], [230, 500], header=["SETTINGS FIELD", "EFFECT"])
    d.card(M, 120, 350, 120, "Two-transaction lifecycle",
           "Propose → delay → apply, via the library's typed Settings. Every desk spend takes the "
           "Settings UTxO as a reference input, so its use is visible on chain.")
    d.card(M + 370, 120, 350, 120, "Disclosed limits",
           "ADA-only collateral · no partial repay · pause blocks settlement until unpaused · "
           "interest uses the close-time rate. All in spec/bondra.md.")
    d.footer("07 · SAFETY")
    d.end()

    # 8 — evidence
    d.page("mint")
    d.kicker("EVIDENCE", color=MINT)
    d.title("Everything claimed here is buildable and tested.")
    y = H - 210
    rows = [
        ["Aiken validators", "19 checks · 0 errors · 0 warnings"],
        ["Devnet integration", "11/11 · Settings → pool → open → repay → pause"],
        ["Bond CLI flow", "settings → core → bond → deposit → claim → graduate → redeems"],
        ["Off-chain", "tsc clean · 9/9 unit tests · blueprint bundled"],
        ["Web app", "production build · full lifecycle walked in a browser"],
    ]
    d.table(M, y, rows, [260, 470], header=["LAYER", "RESULT"], row_h=22)
    d.card(M, 110, 720, 110, "Reproduce",
           "just build && just test (devnet leg self-skips). On Windows run devnet/scripts/devnet-test.sh "
           "under WSL. The UI: just -f ui/Justfile dev.")
    d.footer("08 · EVIDENCE")
    d.end()

    # 9 — economics (the hackathon asks for possible profitability)
    d.page()
    d.kicker("POSSIBLE PROFITABILITY")
    d.title("An issuance rail, prefunded by the sponsor.")
    d.card(M, 300, 226, 150, "Prefunded coupons",
           "A DAO treasury sponsors a capped series and funds the coupon reserve upfront. Coupons "
           "are covered by construction — they never depend on borrower demand.")
    d.card(M + 244, 300, 226, 150, "Issuance fee",
           "Bondra charges 50–100 bps of the raise plus servicing, quoted separately from network "
           "costs. First payer: a treasury that already budgets holder incentives.")
    d.card(M + 488, 300, 226, 150, "Desk upside",
           "Borrower interest (300 bps/step ~12%/term) grows the pool. Break-even ~48% "
           "utilisation against a 6%/term coupon + 50 bps origination; below that the reserve covers.")
    d.c.setFillColor(GOLD)
    d.c.setFont(MONO_B, 8)
    d.c.drawString(M, 272, "COUPON 6%/TERM · BORROWER 300 BPS/STEP · ORIGINATION 50 BPS · BREAK-EVEN ~48% UTILISATION")
    d.para(
        "Why now: Cardano DeFi scores 51.3/100 with no shared vault standard, and the holder can "
        "sell the certificate before maturity — an exit a locked vault receipt cannot offer. No "
        "emissions and no protocol token: the reserve pays the instrument, fees are a governance "
        "switch rather than a premise.",
        M, 220, W - 2 * M, size=11, color=TEXT, leading=18,
    )
    d.footer("09 · ECONOMICS")
    d.end()

    # 10 — the app
    d.page()
    d.kicker("THE APP")
    d.title("Five screens that make the mechanism obvious.")
    y = H - 190
    d.table(M, y, [
        ["Overview", "TVL · pool · coupon yield · the instrument"],
        ["Mint bond", "order ticket · certificate preview · total return"],
        ["My bonds", "coupon timeline · claim · redeem · transfer · graduate"],
        ["Loan desk", "LTV-checked open · positions · repay / liquidate · fund"],
        ["Governance", "current + pending settings · propose/apply · hashes"],
    ], [190, 540], header=["SCREEN", "WHAT IT SHOWS"], row_h=22)
    d.card(M, 120, 720, 130, "Killer demo (60 s)",
           "Mint > wait a step > claim > redeem > transfer to the buyer persona > claim as buyer > "
           "graduate > redeem principal. Demo cadence 15 s; production vaults bake contractual intervals.")
    d.footer("10 · APP")
    d.end()

    # 11 — close
    d.page()
    d.kicker("WHY BONDRA")
    d.title("A real DeFi object, composed from the library.", size=32, y=H - 120)
    d.card(M, 258, 350, 110, "Real",
           "Fixed-term credit with transferable claims, collateralized lending and on-chain "
           "settlement — not a token wrapper.")
    d.card(M + 370, 258, 350, 110, "Composed",
           "contracts-library for the bond and governance; Bondra for the desk and the product. "
           "Every addition tested.")
    d.card(M, 130, 350, 110, "Legible",
           "Spec, invariants and threat model in the repo; every parameter visible on chain; a UI "
           "that teaches the mechanism.")
    d.card(M + 370, 130, 350, 110, "Next",
           "Multi-asset collateral with oracle-priced LTV · partial repay · coupon marketplace · "
           "governance over Settings.")
    d.c.setFillColor(GOLD)
    d.c.setFont(MONO, 9)
    d.c.drawString(M, 86, "REPOSITORY · github.com/<owner>/bondra   ·   TEAM · <owner>")
    d.c.setFillColor(FAINT)
    d.c.setFont(MONO, 7)
    d.c.drawString(M, 68, "PLACEHOLDERS: OWNER TO FILL REPO URL AND TEAM BEFORE SUBMISSION")
    d.footer("11 · CLOSE")
    d.end()

    d.save()
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    build()
