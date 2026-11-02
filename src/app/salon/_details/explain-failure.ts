import { SESSION_EXPIRED_MESSAGE, type EditError } from "@/lib/salon/edit";

/**
 * A failed call to the server has two common causes the browser cannot tell apart: the
 * session ended (the request proxy answers with a redirect to /login) or the server is
 * unreachable. Ask the page itself, without following redirects, to find out which.
 */
export async function explainFailure(): Promise<EditError> {
  try {
    const res = await fetch(window.location.href, { method: "HEAD", redirect: "manual", credentials: "same-origin", cache: "no-store" });
    if (res.type === "opaqueredirect" || res.status === 401 || (res.status >= 300 && res.status < 400)) {
      return { kind: "signin", message: SESSION_EXPIRED_MESSAGE };
    }
  } catch {
    // Not reachable at all: fall through to the retry message.
  }
  return { kind: "unavailable", message: "Could not reach the server. Nothing was changed; try again in a moment." };
}
