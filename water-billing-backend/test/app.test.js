import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/app.js";

test("serves the health endpoint and the SPA while keeping unknown API routes as JSON 404s", async (context) => {
    const frontendDistPath = mkdtempSync(join(tmpdir(), "water-billing-frontend-"));
    const expectedHtml = "<!doctype html><html><body>SPA entry</body></html>";
    writeFileSync(join(frontendDistPath, "index.html"), expectedHtml);

    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const app = createApp({ frontendDistPath });
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    assert.equal(app.get("trust proxy"), 1);

    const server = app.listen(0, "127.0.0.1");
    context.after(async () => {
        await new Promise((resolveClose) => server.close(resolveClose));
        rmSync(frontendDistPath, { recursive: true, force: true });
    });
    await once(server, "listening");

    const address = server.address();
    const origin = `http://127.0.0.1:${address.port}`;

    const health = await fetch(`${origin}/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, "healthy");

    const spaRoute = await fetch(`${origin}/accounts/refresh`);
    assert.equal(spaRoute.status, 200);
    assert.equal(await spaRoute.text(), readFileSync(join(frontendDistPath, "index.html"), "utf8"));

    // Browsers send Origin when loading the built scripts and calling the API.
    const asset = await fetch(`${origin}/accounts/refresh`, {
        headers: { Origin: "https://untrusted.example" },
    });
    assert.equal(asset.status, 200);

    const sameOriginApi = await fetch(`${origin}/api/unknown`, { headers: { Origin: origin } });
    assert.equal(sameOriginApi.status, 404);

    const foreignApi = await fetch(`${origin}/api/unknown`, {
        headers: { Origin: "https://untrusted.example" },
    });
    assert.equal(foreignApi.status, 403);

    const unknownApi = await fetch(`${origin}/api/unknown`);
    assert.equal(unknownApi.status, 404);
    assert.match(unknownApi.headers.get("content-type"), /application\/json/);
    assert.match((await unknownApi.json()).error, /no active server components/);
});
