// Money on the page. An amount is a whole number of cents, and no floating point arithmetic is done
// on it: the digits are moved around as text.
import config from "./config";

/** Dollars with a dot and at most two decimals, and a sign so that a negative one is told apart. */
const AMOUNT = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/** The cents of a typed amount, or why it is none that the store takes. */
export function parseAmount(text: string): ParsedAmount {
    const typed = text.trim();
    if (typed === "") return { problem: "not_positive" };

    const parts = AMOUNT.exec(typed);
    if (!parts) return { problem: "invalid" };
    const [, sign, dollars, decimals = ""] = parts;
    const cents = Number(`${dollars}${decimals.padEnd(2, "0")}`);
    if (sign || cents === 0) return { problem: "not_positive" };
    return cents > config.amount.maxCents ? { problem: "invalid" } : { cents };
}

/** The cents as the amount field holds them, such as `50.00`. */
export function formatAmount(cents: number): string {
    const digits = String(Math.abs(cents)).padStart(3, "0");
    return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Such as `$50.00` or `-$80.00`. */
export function formatMoney(cents: number): string {
    return `${cents < 0 ? "-" : ""}$${formatAmount(cents)}`;
}

/** What an operation did to the balance, such as `+$50.00`, or `none`. */
export function formatEffect(cents: number): string {
    if (cents === 0) return "none";
    return `${cents > 0 ? "+" : ""}${formatMoney(cents)}`;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type ParsedAmount = { cents: number } | { problem: "not_positive" | "invalid" };
