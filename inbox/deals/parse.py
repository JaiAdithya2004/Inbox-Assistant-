"""Money and dates are read by code, so a model slip cannot change a number silently."""
import math
import re
from datetime import date

FLAGS = re.IGNORECASE | re.ASCII
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
SCALE = {"k": 1e3, "thousand": 1e3, "lakh": 1e5, "lakhs": 1e5, "lac": 1e5, "crore": 1e7}


def amounts_in(text):
    """Every number in the text, with suffixes applied: "1,20,000" -> 120000, "25k" -> 25000, "3 lakh" -> 300000."""
    out = []
    for number, suffix in re.findall(r"(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakhs?|lac|crore)?\b", text, FLAGS):
        value = float(number.replace(",", "")) * (SCALE[suffix.lower()] if suffix else 1)
        out.append(math.floor(value + 0.5))
    return out


def revised_amount(text):
    """For "1,40,000 instead of 1,20,000" or "from 1,20,000 to 1,40,000": returns (old price, new price)."""
    amount = r"(?:(?:rs\.?|inr|usd|\u20b9|\$)\s*)?(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|thousand|lakhs?|lac|crore)\b)?)"
    patterns = [
        (rf"\bfrom\s+{amount}\s+to\s+{amount}", True),
        (rf"{amount}\s*,?\s+(?:instead of|rather than)\s+{amount}", False),
        (rf"\b(?:instead of|rather than)\s+{amount}[^.\d$\u20b9]{{0,40}}?{amount}", True),
    ]
    for pattern, old_comes_first in patterns:
        match = re.search(pattern, text, FLAGS)
        if match:
            first, second = amounts_in(match[1])[0], amounts_in(match[2])[0]
            return (first, second) if old_comes_first else (second, first)
    return None


def days_between(start, end):
    return (date.fromisoformat(end) - date.fromisoformat(start)).days


def dates_in(text, received_at):
    """Reads "15 and 25 November", "15-25 November" and "10 December". Returns (start, end).

    A missing year is the year the email arrived, rolled forward if that would be over six months in the past.
    """
    pattern = (
        r"\b(\d{1,2})(?:st|nd|rd|th)?(?:\s*(?:-|–|to|and)\s*(\d{1,2})(?:st|nd|rd|th)?)?"
        rf"\s+({'|'.join(MONTHS)})(?:\s+(\d{{4}}))?"
    )
    received = received_at[:10]
    start, found = None, []
    for match in re.finditer(pattern, text, FLAGS):
        first_day, last_day, month_name, stated_year = match.groups()

        def iso(day):
            year = int(stated_year or received[:4])
            try:
                result = date(year, MONTHS.index(month_name.lower()) + 1, int(day))
                if not stated_year and (date.fromisoformat(received) - result).days > 183:
                    result = result.replace(year=year + 1)
            except ValueError:  # "31 February"
                return None
            return result.isoformat()

        if last_day:
            start = start or iso(first_day)
        day = iso(last_day or first_day)
        if day:
            found.append(day)
    return start, max(found, default=None)
