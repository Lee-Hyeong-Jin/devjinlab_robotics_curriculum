import messages from '../../messages/forbidden.json'
import type { Locale } from '../i18n/locales'

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/** A document response keeps the authorization result outside the streaming page renderer. */
export function forbiddenDocument(locale: Locale): string {
  const copy = messages[locale]
  const title = escapeHtml(copy.forbidden)
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
  body { margin: 0; background: light-dark(#f7f8fa, #0f1115); color: light-dark(#1a1d21, #e6e8eb); }
  main { max-width: 42rem; margin: min(10vh, 5rem) auto; padding-inline: 1rem; }
  section { border: 1px solid color-mix(in srgb, CanvasText 20%, Canvas);
    background: light-dark(#fff, #171a1f); border-radius: .5rem; padding: clamp(1.25rem, 4vw, 2.5rem); text-align: center; }
  h1 { font-size: 1.375rem; margin: 0; }
  p { margin: .75rem 0 1rem; line-height: 1.6; }
  a { display: inline-flex; min-height: 2.75rem; align-items: center; padding-inline: .75rem;
    border: 1px solid currentColor; border-radius: .375rem; color: light-dark(#0b7a6b, #2bb5a0); }
  a:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
</style>
</head>
<body><main><section aria-labelledby="title">
<h1 id="title">${title}</h1>
<p>${escapeHtml(copy.forbiddenBody)}</p>
<a href="/">${escapeHtml(copy.home)}</a>
</section></main></body>
</html>`
}
