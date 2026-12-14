/*
    Puts text on the system clipboard. The async Clipboard API needs a secure context, which
    some webviews do not grant the app's own scheme, so the old copy command is the fallback.
*/
export async function copyText(text: string): Promise<void> {
    if (navigator.clipboard !== undefined) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch {
            // Refused (no permission or insecure context): the fallback below still works there.
        }
    }
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.append(field);
    try {
        field.select();
        // execCommand is deprecated but is the only copy path left when the API above is refused.
        if (!document.execCommand("copy")) {
            throw new Error("The clipboard is not available.");
        }
    } finally {
        field.remove();
        previousFocus?.focus({ preventScroll: true });
    }
}
