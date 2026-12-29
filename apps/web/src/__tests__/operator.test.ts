import { describe, expect, test } from "vitest";
import { parseDelay } from "../operator";

describe("reading the delay field", () => {
    test.each([
        ["0", 0],
        ["5", 5],
        ["08", 8],
        ["3600", 3600],
    ])('takes "%s" as %i seconds', (typed, seconds) => {
        expect(parseDelay(typed)).toBe(seconds);
    });

    test.each(["", "-1", "1.5", "3601", "1e3", "5s"])('refuses "%s"', (typed) => {
        expect(parseDelay(typed)).toBeUndefined();
    });
});
