import { err, ok, ResultAsync } from "neverthrow";
import config from "./config.js";
import { wrapError } from "./db/errors.js";

/** Tells the mock operator to forget its payments. Only a 2xx answer counts as done. */
export function resetOperator(operatorUrl: string): ResultAsync<void, Error> {
    const request = async () =>
        fetch(`${operatorUrl.replace(/\/$/, "")}${config.operator.resetPath}`, {
            method: "POST",
            // A redirect is not an answer of the operator, and following it could end in a 2xx.
            redirect: "manual",
            signal: AbortSignal.timeout(config.operator.resetTimeoutMs),
        });
    return ResultAsync.fromPromise(request(), wrapError("The request to the operator failed")).andThen((response) =>
        response.ok ? ok() : err(new Error(`The operator answered ${response.status}`)),
    );
}
