/** Such as `12:03`, in the time zone of the buyer. */
export function formatTime(timestamp: string): string {
    return new Date(timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
