// Prints the report of the load check at the very end, so its last line is the last of the command.
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

export const REPORT_NAME = "load-report";

export default class LoadReporter implements Reporter {
    private report: string | undefined;

    onTestEnd(_test: TestCase, { attachments }: TestResult): void {
        const attached = attachments.find(({ name }) => name === REPORT_NAME);
        if (attached?.body) this.report = attached.body.toString("utf8");
    }

    onEnd(): void {
        if (this.report !== undefined) process.stdout.write(`\n${this.report}\n`);
    }
}
