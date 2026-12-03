/** Money is always whole cents (an integer), never a float: 0.1 + 0.2 is not 0.3
 * in floating point, and a budget that is off by a cent is a budget you stop
 * trusting. Floats appear only at the very edge, when text is shown. */

export const CURRENCY = "EUR";
const LOCALE = "en-IE";
const MAX_CENTS = 100_000_000; // 1,000,000.00: far beyond any personal expense

/** Parse what a person types into whole cents, or null if it isn't an amount.
 *
 * Accepts "3.50", "3,50", "12", "€12.5", "1,234.56" and "1.234,56". With two
 * kinds of separator, the LAST one is the decimal point. A lone separator is a
 * decimal point, EXCEPT when exactly three digits follow it ("1,234", "3.505"):
 * that could mean a thousand or three decimals, and guessing wrong would record
 * 1000x the amount, so it is rejected and the person types it unambiguously
 * ("1234" or "3.50"). Works on the text itself, so no float touches the number. */
export function parseAmountToCents(input: string): number | null {
  const text = input.replace(/[\s €$£]/g, "");
  if (!/^\d[\d.,]*$/.test(text)) return null;

  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  const decimalAt = Math.max(lastDot, lastComma);

  let whole = text;
  let fraction = "";
  if (decimalAt !== -1) {
    const after = text.length - decimalAt - 1;
    const bothKinds = lastDot !== -1 && lastComma !== -1;
    if (!bothKinds && after === 3) return null; // ambiguous: thousands or decimals?
    whole = text.slice(0, decimalAt);
    fraction = text.slice(decimalAt + 1);
  }
  whole = whole.replace(/[.,]/g, "");
  if (whole === "" || fraction.length > 2 || !/^\d*$/.test(fraction)) return null;

  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_CENTS) return null;
  return cents;
}

/** 350 -> "€3.50". Cents are divided by 100 only here, only to be displayed. */
export function formatCents(cents: number): string {
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY }).format(
    cents / 100,
  );
}

export function sumCents(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
