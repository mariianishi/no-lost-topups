import { err, ok, Result } from "neverthrow";

// Without "//", everything after the scheme would be read as the database name.
const SCHEME = /^postgres(ql)?:\/\//i;
// The first "/", "?" or "#" ends the host part. One of them left unencoded in a password makes the
// start of the password a host, and the rest of it, with its "@", a database name.
const AT_AFTER_HOST = /:\/\/[^/?#]*[/?#].*@/s;

/** The host and port as postgres.js reads them: from the text as written, after the last "@". */
function writtenServer(url: string): string {
    const [authority = ""] = url.slice(url.indexOf("://") + 3).split(/[/?]/);
    return authority.slice(authority.lastIndexOf("@") + 1);
}

/**
 * Reads a Postgres URL, and refuses one that postgres.js could take for another database or server
 * than the one returned. No error message repeats any of it, because it holds a password.
 */
export function parseDatabaseUrl(url: string): Result<DatabaseAddress, Error> {
    const notPostgres = "The database URL is not a postgres:// URL";
    if (!SCHEME.test(url)) return err(new Error(notPostgres));
    // Checked on the text as written, because parsing drops ".." segments and what they hold.
    if (AT_AFTER_HOST.test(url)) {
        return err(
            new Error(
                'The database URL has an "@" after its host: in a password write "/" as %2F, "?" as %3F '
                    + 'and "#" as %23, and anywhere after the host write "@" as %40',
            ),
        );
    }
    const parsed = URL.parse(url);
    if (!parsed) return err(new Error(notPostgres));
    // postgres.js takes the database, host and port from parameters over the ones of the URL, and
    // sends the others to the server, which takes a "database" one over the path.
    if (parsed.search) {
        return err(new Error('The database URL has a parameter after "?", and none is allowed'));
    }
    const { host: server, hostname, port } = parsed;
    // postgres.js tries each host of a list, decodes a "%", keeps what the parser drops or ends the
    // host at, and takes port 0 as no port.
    if (!hostname || /[,%]/.test(server) || server !== writtenServer(url) || port === "0") {
        return err(new Error("The database URL must name one host, written plainly, and no port or one above 0"));
    }
    const database = parsed.pathname.slice(1);
    if (!database) return err(new Error("The database URL has no database name"));
    // postgres.js decodes it, so another name than the one here would be used.
    if (database.includes("%")) {
        return err(new Error("The database URL has a database name with a character to encode"));
    }
    return ok({ database, server });
}

function percentDecode(text: string): Result<string, Error> {
    try {
        return ok(decodeURIComponent(text));
    } catch {
        return err(new Error('The database URL has a "%" that encodes nothing: write "%" as %25'));
    }
}

/** Also reads who logs in, for setup, which gives each role the password of its URL. */
export function parseDatabaseLogin(url: string): Result<DatabaseLogin, Error> {
    return parseDatabaseUrl(url).andThen((address) => {
        const { username, password } = new URL(url);
        if (!password) return err(new Error("The database URL has no password"));
        return Result.combine([percentDecode(username), percentDecode(password)]).map(([user, secret]) => ({
            ...address,
            user,
            password: secret,
        }));
    });
}

/** The same server and user, on the maintenance database that every Postgres has. */
export function maintenanceUrl(url: string): string {
    const maintenance = new URL(url);
    maintenance.pathname = "/postgres";
    return maintenance.href;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface DatabaseAddress {
    database: string;
    /** Host and port, safe to log: it holds no credentials. */
    server: string;
}

export interface DatabaseLogin extends DatabaseAddress {
    user: string;
    password: string;
}
