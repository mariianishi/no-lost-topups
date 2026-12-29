import { describe, expect, test } from "vitest";
import { formatAmount, formatEffect, formatMoney, parseAmount } from "../money";

describe("the typed amount", () => {
    test.each([
        ["50.00", 5000],
        ["50", 5000],
        ["12.5", 1250],
        ["19.99", 1999],
        // Each of these is off by a fraction of a cent in floating point.
        ["0.29", 29],
        ["4.35", 435],
        ["0.01", 1],
        [" 50.00 ", 5000],
        ["007", 700],
        ["21474836.47", 2147483647],
    ])("%j is %i cents", (text, cents) => {
        expect(parseAmount(text)).toEqual({ cents });
    });

    test.each(["", "  ", "0", "0.00", "-5", "-0.01"])("%j is not greater than zero", (text) => {
        expect(parseAmount(text)).toEqual({ problem: "not_positive" });
    });

    test.each(["12.345", "12,50", "1e3", "abc", "$50", "50.", ".5", "1 000", "21474836.48", "99999999999999999999"])(
        "%j is not an amount that the store takes",
        (text) => {
            expect(parseAmount(text)).toEqual({ problem: "invalid" });
        },
    );
});

describe("money", () => {
    test.each([
        [0, "$0.00"],
        [5, "$0.05"],
        [7000, "$70.00"],
        [100000000, "$1000000.00"],
        [-8000, "-$80.00"],
    ])("%i cents is written %s", (cents, text) => {
        expect(formatMoney(cents)).toBe(text);
    });

    test.each([
        [5000, "+$50.00"],
        [-8000, "-$80.00"],
        [0, "none"],
    ])("a balance effect of %i cents is written %s", (cents, text) => {
        expect(formatEffect(cents)).toBe(text);
    });

    test("the amount field holds cents as dollars with a dot", () => {
        expect(formatAmount(1999)).toBe("19.99");
        expect(formatAmount(5)).toBe("0.05");
    });
});
