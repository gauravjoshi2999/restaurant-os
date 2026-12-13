"""Private P139 comparison for a single normal Cashfree credit and Union Bank SMS.

Pass one JSON object on private stdin. No command-line identifiers or online
requests. Use the signed-in payment, settlement and refund eligibility views
for the fields below. Enter INR amounts as decimal strings and both dates in
IST. Set payer_reports_receipt to true only on an explicit recipient statement.
Never infer that field from a merchant credit. The review is offline and does
not set a provider or database hold. Keep source records out of Git and logs.
This compares supplied observations. It cannot authenticate a bank message,
establish refund pricing, initiate a payment or approve a restaurant payout.
"""
import json
import re
import sys
from datetime import datetime


def paise(text):
    if not isinstance(text, str) or not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,2})?", text):
        raise ValueError
    whole, _, frac = text.partition(".")
    return int(whole) * 100 + int(frac.ljust(2, "0"))


def refund_review(evidence):
    """A payer can also be the merchant. Eligibility never overrides reported receipt."""
    reported = evidence.get("payer_reports_receipt")
    if reported is not None and type(reported) is not bool:
        raise ValueError
    posted = paise(evidence["preview"]["refunded"])
    if reported is True and posted == 0:
        return "DO_NOT_REISSUE_RECIPIENT_REPORT_PROVIDER_ZERO"
    if posted:
        return "DO_NOT_REISSUE_RECONCILE_PROVIDER_AMOUNT"
    return "HOLD_SEPARATE_REFUND_REVIEW"


def compare(evidence):
    bank = " ".join(evidence["sms"].split())
    if len(re.findall(r"\bUTR\b", bank)) != 1 or bank.count("Credited for") != 1:
        raise ValueError
    match = re.search(
        r"\bYour SB A/c \*(\d{4}) Credited for Rs\.(\d+\.\d{2}) on "
        r"(\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}) by NEFT/\s*"
        r"CASHFREE PAYMENTS IN UTR:\s*([A-Z0-9]{10,32})(?=\s|$)", bank, re.ASCII)
    if not match or "Union Bank of India" not in bank:
        raise ValueError
    suffix, credited, timestamp, utr = match.groups()
    p, s, preview = evidence["payment"], evidence["settlement"], evidence["preview"]
    settled = datetime.strptime(s["settled_at"], "%Y-%m-%d %H:%M:%S")
    received = datetime.strptime(timestamp, "%d-%m-%Y %H:%M:%S")
    linked = (p["status"] == "Success" and p["settlement_status"] == "Settled"
              and s["type"] == "Normal Settlement" and s["bank_status"] == "Success"
              and s["status"] == "Success" and p["utr"] == s["utr"] == utr
              and isinstance(s["id"], str) and re.fullmatch(r"[0-9]+", s["id"])
              and p["settlement_id"] == s["id"] and suffix == s["account_last4"])
    if not linked or paise(credited) <= 0 or paise(credited) != paise(s["net"]):
        raise ValueError
    if received.date() != settled.date():
        # Preserve both timestamps for the operator. Do not auto-match a different day.
        raise ValueError
    amount = paise(p["amount"])
    single_credit = amount == paise(s["payment_credit"]) == paise(s["net"])
    full_eligible = (amount > 0 and paise(preview["eligible"]) == amount
                     and paise(preview["refunded"]) == paise(preview["disputed"]) == 0)
    return {"bank_sms_matches_settlement": True,
            "provider_minus_sms_seconds": int((settled - received).total_seconds()),
            "payment_equals_credit_and_net": single_credit,
            "full_amount_shown_eligible": full_eligible,
            "refund_review": refund_review(evidence),
            "execution_authorized": False}


if __name__ == "__main__":
    try:
        result = compare(json.load(sys.stdin))
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError, RecursionError):
        sys.exit("HOLD: incomplete, ambiguous or conflicting observations. Review privately.")
    print(json.dumps(result, sort_keys=True))
