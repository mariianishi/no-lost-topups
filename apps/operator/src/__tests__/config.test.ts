import { describe, expect, test } from "vitest";
import { testControlsSetting, webhookSettings } from "../config.js";

const REQUIRED = {
    WEBHOOK_URL: "http://api:3000/webhooks",
    WEBHOOK_SECRET: "test-only-webhook-secret",
};
const DEFAULTS = {
    url: REQUIRED.WEBHOOK_URL,
    secret: REQUIRED.WEBHOOK_SECRET,
    timeoutMs: 5000,
    retryDelaysMs: [2000, 10000, 30000],
};

describe("the webhook settings", () => {
    test.each<[string, NodeJS.ProcessEnv]>([
        ["unset", {}],
        ["empty", { WEBHOOK_TIMEOUT_MS: "", WEBHOOK_RETRY_DELAYS_MS: "" }],
    ])("have a 5 s timeout and delays of 2, 10 and 30 s when those are %s", (_name, env) => {
        expect(webhookSettings({ ...REQUIRED, ...env })._unsafeUnwrap()).toEqual(DEFAULTS);
    });

    test("take the timeout and the delays from the environment", () => {
        const settings = webhookSettings({
            ...REQUIRED,
            WEBHOOK_TIMEOUT_MS: "100",
            WEBHOOK_RETRY_DELAYS_MS: "0,20,2147483647",
        });

        expect(settings._unsafeUnwrap()).toEqual({
            ...DEFAULTS,
            timeoutMs: 100,
            retryDelaysMs: [0, 20, 2147483647],
        });
    });

    test.each<[string, string | undefined]>([
        ["WEBHOOK_URL", undefined],
        ["WEBHOOK_URL", ""],
        ["WEBHOOK_URL", "api:3000/webhooks"],
        ["WEBHOOK_URL", "/webhooks"],
        ["WEBHOOK_URL", "ftp://api/webhooks"],
        ["WEBHOOK_URL", "http://user:test-only-password@api:3000/webhooks"],
        ["WEBHOOK_SECRET", undefined],
        ["WEBHOOK_SECRET", ""],
        ["WEBHOOK_TIMEOUT_MS", "0"],
        ["WEBHOOK_TIMEOUT_MS", "-1"],
        ["WEBHOOK_TIMEOUT_MS", "1.5"],
        ["WEBHOOK_TIMEOUT_MS", "5s"],
        ["WEBHOOK_TIMEOUT_MS", "2147483648"],
        ["WEBHOOK_RETRY_DELAYS_MS", "2000,x"],
        ["WEBHOOK_RETRY_DELAYS_MS", "2000,"],
        ["WEBHOOK_RETRY_DELAYS_MS", ",2000"],
        ["WEBHOOK_RETRY_DELAYS_MS", "2000,-1"],
        ["WEBHOOK_RETRY_DELAYS_MS", "2147483648"],
    ])("are refused with %s %j, in an error that names it", (name, value) => {
        const { message } = webhookSettings({ ...REQUIRED, [name]: value })._unsafeUnwrapErr();

        expect(message).toContain(name);
        expect(message).not.toContain(REQUIRED.WEBHOOK_SECRET);
        expect(message).not.toContain("test-only-password");
    });
});

describe("the setting of the test controls", () => {
    test.each<[string | undefined, boolean]>([
        ["true", true],
        ["false", false],
        ["", false],
        [undefined, false],
    ])("from OPERATOR_TEST_CONTROLS %j is %s", (value, on) => {
        expect(testControlsSetting({ OPERATOR_TEST_CONTROLS: value })._unsafeUnwrap()).toBe(on);
    });

    test.each(["yes", "TRUE", "1", "true ", "off"])("refuses %j, in an error that names it", (value) => {
        const result = testControlsSetting({ OPERATOR_TEST_CONTROLS: value });

        expect(result._unsafeUnwrapErr().message).toBe("OPERATOR_TEST_CONTROLS must be true or false");
    });
});
