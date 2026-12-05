import { appContentSecurityPolicy } from "./app-policy.mjs";
import { siteIconLinks } from "../scripts/site-icons.mjs";

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );

export function appBrand(source) {
  const brand = source.match(
    /<a\b[^>]*class="(?:site-brand|public-brand)"[^>]*>([\s\S]*?)<\/a>/,
  )?.[1];
  if (!brand)
    throw new Error("The source workspace shell is missing its brand.");
  return brand;
}

export function appHeader(brand, options, workspace = false) {
  const workspaceLink = `<a class="site-desktop-link" href="/"><span data-app-chrome-text="workspace">Workspace</span></a>`;
  const apiLink = `<a class="site-desktop-link" href="/api/docs/"><span data-app-chrome-text="apiReference">API reference</span></a>`;
  const licenseLink = `<a class="site-credit site-desktop-link" href="/license/">Johan Caripson · MPL-2.0</a>`;
  const websiteLink = `<a class="site-desktop-link" href="${escape(options.websiteOrigin)}/" target="_blank" rel="noopener noreferrer"><span data-app-chrome-text="website">Website</span> <span aria-hidden="true">↗</span></a>`;
  const compactLinks = workspace
    ? `<button class="site-nav-more" type="button" aria-label="Site" data-app-chrome-label="site" popovertarget="workspace-site-more"><span aria-hidden="true">⋯</span></button><div id="workspace-site-more" class="site-nav-popover" popover="auto">${workspaceLink}${apiLink}${licenseLink}${websiteLink}</div>`
    : "";
  return `<header class="site-shell"${workspace ? " data-app-chrome" : ""}><a class="site-brand" href="/">${brand}</a><nav id="workspace-site-nav" aria-label="Site" data-app-chrome-label="site">${workspaceLink}<a href="/help/"><span data-app-chrome-text="guide">Guide</span></a>${apiLink}<a href="/privacy/"><span data-app-chrome-text="privacy">Privacy</span></a>${licenseLink}${websiteLink}<a class="github-link" href="https://github.com/Caripson/visualnerve/issues/new/choose" target="_blank" rel="noopener noreferrer" aria-label="Report an issue on GitHub" data-app-chrome-label="reportIssue"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 6v-3.9a3.4 3.4 0 0 0-.9-2.7c3-.3 6.2-1.5 6.2-6.8A5.3 5.3 0 0 0 18.9 5a4.9 4.9 0 0 0-.1-3.6s-1.2-.4-3.8 1.4a13.2 13.2 0 0 0-7 0C5.4 1 4.2 1.4 4.2 1.4A4.9 4.9 0 0 0 4.1 5a5.3 5.3 0 0 0-1.4 3.7c0 5.3 3.2 6.5 6.2 6.8A3.4 3.4 0 0 0 8 18.2V22"/></svg></a>${compactLinks}</nav></header>`;
}

export function appDocument(title, path, body, brand, options, assets = {}) {
  // Framing protection requires the HTTP header; browsers ignore frame-ancestors in a meta policy.
  const metaCsp = appContentSecurityPolicy(
    options.bridgePorts,
    options.collaborationRelayOrigin,
  )
    .split("; ")
    .filter((directive) => !directive.startsWith("frame-ancestors "))
    .join("; ");
  const styles = [
    "/editor/app.css",
    "/site/app-surface.css",
    ...(assets.styles ?? []),
  ];
  const scripts = ["/appearance.js", ...(assets.scripts ?? [])];
  const relayMeta = options.collaborationRelayOrigin
    ? `<meta name="visual-nerve-collaboration-relay" content="${escape(options.collaborationRelayOrigin)}">`
    : "";
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><meta name="visualnerve-surface" content="isolated-app"><meta name="visualnerve-vault-required" content="true"><meta name="visualnerve-app-origin" content="${escape(options.appOrigin)}">${relayMeta}<meta http-equiv="Content-Security-Policy" content="${escape(metaCsp)}"><title>${escape(title)} · Visual Nerve</title><link rel="canonical" href="${escape(new URL(path, options.appOrigin).href)}">${siteIconLinks()}${styles.map((path) => `<link rel="stylesheet" href="${path}">`).join("")}${scripts.map((path) => `<script src="${path}"${path === "/appearance.js" ? "" : " defer"}></script>`).join("")}${(assets.modules ?? []).map((path) => `<script type="module" src="${path}"></script>`).join("")}</head><body${assets.bodyClass ? ` class="${escape(assets.bodyClass)}"` : ""}>${appHeader(brand, options, assets.workspaceChrome === true)}${body}</body></html>\n`;
}

export function rewriteAppLinks(html, options) {
  return html
    .replaceAll(
      'href="https://app.visualnerve.com/"',
      `href="${escape(options.appOrigin)}/"`,
    )
    .replace(
      /<a\b([^>]*?)href=(['"])(\/[^'"]*)\2([^>]*?)>/g,
      (original, before, quote, href, after) => {
        const path = href.split(/[?#]/)[0];
        if (/^\/app(?:\/|$)/.test(path))
          return `<a${before}href=${quote}/${href.slice(path.length)}${quote}${after}>`;
        if (
          path === "/" ||
          /^\/(?:help|privacy|security|license)(?:\/|$)/.test(path) ||
          /^\/(?:api\/docs|openapi\.yaml|licenses\/)/.test(path)
        )
          return original;
        // Product links leave the app origin explicitly; no marketing page is copied into it.
        const attributes = `${before}${after}`.replace(
          /\s+(?:target|rel)=(['"])[^'"]*\1/g,
          "",
        );
        return `<a${attributes} href="${escape(new URL(href, options.websiteOrigin).href)}" target="_blank" rel="noopener noreferrer">`;
      },
    );
}

export function appBody(source) {
  const body = source.match(/<body\b[^>]*>([\s\S]*?)<\/body>/)?.[1];
  if (!body)
    throw new Error("A source documentation page is missing its body.");
  return body.replace(
    /<header\b[^>]*class="site-shell"[^>]*>[\s\S]*?<\/header>/,
    "",
  );
}

export function policyBody(source) {
  const article = source.match(
    /<article\b[^>]*class="product-article"[^>]*>([\s\S]*?)<\/article>/,
  )?.[1];
  const title = source.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1];
  if (!article || !title)
    throw new Error("A source policy page is missing its article/title.");
  return `<main class="app-document" id="main" tabindex="-1"><h1>${title}</h1>${article}</main>`;
}

export const appSurfaceStyles = `.app-document{max-width:76rem;margin:auto;padding:clamp(1.25rem,4vw,3rem);line-height:1.7;overflow-wrap:anywhere}.app-document h1{font-size:clamp(1.8rem,4vw,2.7rem);line-height:1.2}.app-document h2{margin-top:2rem}.app-document p,.app-document li{max-width:74ch}.app-document table{display:block;overflow:auto;border-collapse:collapse;max-width:100%}.app-document td,.app-document th{padding:.65rem;border:1px solid var(--border)}.app-document pre{overflow:auto;padding:1rem;border:1px solid var(--border);border-radius:.6rem}.app-document a{text-underline-offset:.18em}.site-shell nav a{min-height:2.2rem;display:inline-flex;align-items:center}@media(max-width:760px){.app-document{padding:1.25rem}}\n`;
