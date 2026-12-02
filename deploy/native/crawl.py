"""Render a public source in an isolated Chrome context and extract its Markdown."""
import asyncio
import contextlib
import json
import os
import sys
from urllib.parse import urlsplit


async def crawl(url):
    from crawl4ai import DefaultMarkdownGenerator, LXMLWebScrapingStrategy
    from playwright.async_api import async_playwright

    if urlsplit(url).scheme not in ("http", "https"):
        raise ValueError("Expected a web page")
    proxy = {
        "server": os.environ["HARTA_CRAWL_PROXY"],
        "username": "harta",
        "password": os.environ["HARTA_CRAWL_PROXY_PASSWORD"],
        "bypass": "<-loopback>",
    }
    async with async_playwright() as playwright:
        # Only the local forwarding proxy needs a directly resolvable address.
        browser = await playwright.chromium.launch(
            channel="chrome", chromium_sandbox=True, proxy=proxy,
            args=["--disable-quic", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
        )
        try:
            context = await browser.new_context(accept_downloads=False, service_workers="block")

            async def web_only(route):
                if urlsplit(route.request.url).scheme in ("http", "https"):
                    await route.continue_()
                else:
                    await route.abort()

            await context.route("**/*", web_only)
            page = await context.new_page()
            response = await page.goto(url, wait_until="load", timeout=20000)
            if not response or not response.ok or urlsplit(page.url).scheme not in ("http", "https"):
                return {"ok": False}
            final_url, html = page.url, await page.content()
        finally:
            await browser.close()

    cleaned = LXMLWebScrapingStrategy().scrap(final_url, html).cleaned_html
    text = DefaultMarkdownGenerator().generate_markdown(cleaned, base_url=final_url).raw_markdown
    return {"ok": len(text) >= 80, "url": final_url, "text": text[:16000]}


if __name__ == "__main__":
    try:
        with contextlib.redirect_stdout(sys.stderr):
            result = asyncio.run(crawl(sys.argv[1]))
    except Exception as exc:
        result = {"ok": False, "why": type(exc).__name__}
    print(json.dumps(result, ensure_ascii=False))
