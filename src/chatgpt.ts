/** Private GPT Actions. Compile the import and its HTTP allowlist together at startup. */
import { isIP } from "node:net";
import { privateAddress } from "./http.js";
import { createToolset } from "./mcp.js";
import { hasOpenApiCredentials, openApiDocument } from "./openapi.js";
import { RESULT_LIMIT } from "./results.js";
import type { ServeOptions } from "./serve.js";
import { safeName } from "./session.js";
import { specOf } from "./store.js";

function publicOrigin(raw?: string): string {
  const url = raw && URL.canParse(raw) ? new URL(raw) : undefined;
  const host = url?.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "") ?? "";
  if (
    url?.protocol !== "https:" ||
    url.port ||
    url.href !== `${url.origin}/` ||
    /(^|\.)localhost$/.test(host) ||
    (isIP(host) && privateAddress(host))
  )
    throw new Error("--chatgpt needs --public-url with a public HTTPS origin, e.g. https://actions.example.org");
  return url.origin;
}

export function chatgptActions(
  o: Pick<ServeOptions, "sites" | "publicUrl" | "allowWrites" | "filesDir">,
  tools = createToolset(),
) {
  if (o.allowWrites || o.filesDir !== undefined)
    throw new Error("--chatgpt cannot be combined with --allow-writes or --files-dir");
  if (!o.sites?.length) throw new Error("--chatgpt needs an explicit --sites list of installed sites");
  const url = publicOrigin(o.publicUrl);
  const selected = [...new Set(o.sites.map(safeName))].map((name) => {
    const site = specOf(name);
    if (!site?.operations.some((op) => op.readOnly)) throw new Error(`no installed reads for ${name}`);
    return site;
  });
  // Leave two actions for polling a slow call and paging through a large answer.
  if (selected.reduce((sum, s) => sum + s.operations.filter((op) => op.readOnly).length, 0) > 28)
    throw new Error("--chatgpt supports up to 28 reads per schema. Select fewer sites with --sites");
  const doc = openApiDocument(tools, { url, sites: selected.map((s) => s.name), learn: false, chatgpt: true });
  const text = JSON.stringify(doc);
  if (selected.some((s) => hasOpenApiCredentials(s, text)))
    throw new Error("refusing to export: live credentials in the OpenAPI document");
  const reads = new Set(Object.keys(doc.paths as object).filter((path) => path.startsWith("/v1/call/")));
  // Jobs already belong to this server. Results, in contrast, live on disk across clients and restarts.
  const results = new Set<string>();
  return {
    text,
    remember(id: unknown) {
      if (typeof id !== "string") return;
      results.add(id);
      if (results.size > RESULT_LIMIT) results.delete(results.values().next().value!);
    },
    allows(path: string, parts: string[]) {
      // When a site disappears, refuse the call before the usual MCP automatic pull can replace it.
      if (reads.has(path)) return specOf(parts[2]!)?.operations.some((op) => op.name === parts[3] && op.readOnly);
      if (/^\/v1\/jobs\/[^/]+$/.test(path)) return true;
      const id = /^\/v1\/results\/([^/]+)$/.exec(path)?.[1];
      return !!id && results.has(id);
    },
  };
}
