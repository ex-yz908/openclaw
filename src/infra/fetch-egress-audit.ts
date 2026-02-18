import { createHash } from "node:crypto";
import { mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";

function isEnabled(): boolean {
  const v = process.env.OPENCLAW_HTTP_EGRESS_AUDIT;
  return v === "1" || v === "true" || v === "yes";
}

function auditDir(): string {
  return process.env.OPENCLAW_HTTP_EGRESS_AUDIT_DIR ?? "/Users/f/.openclaw/logs/audit/http-egress";
}

function sanitizeHostForPath(host: string): string {
  const h = host.toLowerCase().trim();
  // Keep it simple and filesystem-safe.
  return h.replace(/[^a-z0-9.-]+/g, "_");
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch (e) {
    return JSON.stringify({ _unserializable: true, error: String(e) });
  }
}

function sha256Hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

function headersToObject(h: Headers | Record<string, string> | undefined): Record<string, string> {
  if (!h) {
    return {};
  }
  if (h instanceof Headers) {
    const out: Record<string, string> = {};
    h.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  return { ...h };
}

function nowMs(): number {
  return Date.now();
}

async function ensureDir(p: string) {
  await mkdir(p, { recursive: true });
}

async function appendJsonl(filePath: string, line: string) {
  await ensureDir(dirname(filePath));
  const fh = await open(filePath, "a");
  try {
    await fh.appendFile(line + "\n", "utf8");
  } finally {
    await fh.close();
  }
}

export function wrapFetchWithEgressAudit(fetchImpl: typeof fetch): typeof fetch {
  if (!isEnabled()) {
    return fetchImpl;
  }

  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const startedAt = nowMs();

    const req = input instanceof Request ? input : undefined;
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (req?.url ?? "");
    const method = init?.method ?? req?.method ?? "GET";

    const requestHeaders: Record<string, string> = {
      ...headersToObject(req?.headers),
      ...headersToObject(init?.headers as unknown as HeadersInit | undefined),
    };

    // Note: reading Request body is not safe (stream gets consumed). We only log init.body when it's a string.
    let bodyText: string | undefined;
    if (typeof init?.body === "string") {
      bodyText = init.body;
    }

    const id = sha256Hex(
      `${startedAt}:${method}:${url}:${safeJson(requestHeaders)}:${bodyText ?? ""}`,
    );

    const dir = auditDir();
    let host = "unknown-host";
    try {
      host = sanitizeHostForPath(new URL(url).host || host);
    } catch {
      // ignore
    }
    const reqFile = `${dir}/${host}/${today()}-requests.jsonl`;
    const resFile = `${dir}/${host}/${today()}-responses.jsonl`;

    await appendJsonl(
      reqFile,
      safeJson({
        t: "request",
        id,
        ts: startedAt,
        url,
        method,
        headers: requestHeaders,
        body: bodyText,
      }),
    );

    try {
      const res = await fetchImpl(input as unknown as RequestInfo, init as unknown as RequestInit);
      const cloned = res.clone();
      const status = cloned.status;
      const statusText = cloned.statusText;
      const responseHeaders = headersToObject(cloned.headers);

      let responseBody: string | undefined;
      try {
        // This will buffer the full response. Good for audit, but can be big.
        responseBody = await cloned.text();
      } catch (e) {
        responseBody = `[unreadable body: ${String(e)}]`;
      }

      await appendJsonl(
        resFile,
        safeJson({
          t: "response",
          id,
          ts: nowMs(),
          ms: nowMs() - startedAt,
          url,
          status,
          statusText,
          headers: responseHeaders,
          body: responseBody,
        }),
      );

      return res;
    } catch (e) {
      await appendJsonl(
        resFile,
        safeJson({
          t: "error",
          id,
          ts: nowMs(),
          ms: nowMs() - startedAt,
          url,
          error: String(e),
        }),
      );
      throw e;
    }
  }) as typeof fetch;
}
