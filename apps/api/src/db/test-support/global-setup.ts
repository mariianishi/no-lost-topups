// Runs once before the database tests. A failure here fails the whole run, so no database test is
// ever skipped.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ok, safeTry } from "neverthrow";
import type { TestProject } from "vitest/node";
import { requireVariable } from "../../config.js";
import { readSetupConfig } from "../setup-config.js";
import { prepareDatabase, setupRolesAndDatabases } from "../setup.js";
import { checkTestDatabaseUrl } from "../test-database-guard.js";
import { openTestDatabase } from "./test-database.js";

const ENV_FILE = fileURLToPath(new URL("../../../../../.env", import.meta.url));

export default async function setup(project: TestProject): Promise<void> {
    // A variable that is already set wins over the file.
    if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

    const result = await safeTry(async function* () {
        // Every test URL, before anything connects.
        for (const variable of ["TEST_DATABASE_URL", "TEST_DATABASE_OWNER_URL"]) {
            const url = yield* requireVariable(process.env, variable);
            yield* checkTestDatabaseUrl(url);
        }
        const config = yield* readSetupConfig(process.env);

        yield* setupRolesAndDatabases(config.superuserUrl, config.passwords, [config.test.database]);
        const sql = yield* openTestDatabase(config.test.ownerUrl);
        const prepared = await prepareDatabase(sql);
        await sql.end();
        yield* prepared;
        return ok(config);
    });

    if (result.isErr()) throw result.error;
    const { test, superuserUrl, passwords } = result.value;
    project.provide("testDatabaseUrl", test.appUrl);
    project.provide("testDatabaseOwnerUrl", test.ownerUrl);
    project.provide("superuserUrl", superuserUrl);
    project.provide("readonlyPassword", passwords.agent_readonly);
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

declare module "vitest" {
    export interface ProvidedContext {
        /** The test database, as store_app. */
        testDatabaseUrl: string;
        /** The test database, as store_owner. */
        testDatabaseOwnerUrl: string;
        /** Only to pass on to the commands that the tests run. No test connects with it. */
        superuserUrl: string;
        readonlyPassword: string;
    }
}
