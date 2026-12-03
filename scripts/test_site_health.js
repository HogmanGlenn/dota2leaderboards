const assert = require("node:assert/strict");
const { snapshotProblems, monitoredPagePaths, leaderboardPageProblems, collectProblems, publishIncident, monitor } = require("./site_health");

async function main() {
  const now = Date.parse("2026-11-27T10:00:00Z");
  const fresh = { leaderboard: [{ rank: 1, name: "Player" }], fetched_at: now / 1000, time_posted: now / 1000 - 3600 };
  assert.deepEqual(snapshotProblems("europe", fresh, now), []);
  assert.match(snapshotProblems("china", { ...fresh, time_posted: now / 1000 - 4 * 3600 }, now)[0], /time_posted is over three hours old/);
  for (const timestamp of [null, "1795770000", -1, now / 1000 + 3600]) {
    assert.match(snapshotProblems("china", { ...fresh, fetched_at: timestamp }, now)[0], /invalid fetched_at/);
  }
  assert.match(snapshotProblems("china", { ...fresh, leaderboard: [] }, now)[0], /missing or empty/);

  const context = { repo: { owner: "Owner", repo: "leaderboards" }, serverUrl: "https://github.com", runId: 123, payload: {} };
  let runs = [{ conclusion: "cancelled" }, { conclusion: "success" }];
  let networkFailure = false;
  const issues = [];
  const comments = [];
  const github = {
    rest: {
      actions: { listWorkflowRuns: async () => ({ data: { workflow_runs: runs } }) },
      issues: {
        listForRepo: () => {},
        create: async (input) => {
          const issue = { ...input, number: issues.length + 1, html_url: "https://github.com/Owner/leaderboards/issues/1", state: "open" };
          issues.push(issue);
          return { data: issue };
        },
        createComment: async (input) => { comments.push(input); },
        update: async (input) => { Object.assign(issues.find((issue) => issue.number === input.issue_number), input); },
      },
    },
    paginate: async () => issues.filter((issue) => issue.state === "open"),
  };
  const origin = "https://dota2leaderboards.com";
  const paths = ["/", "/europe/", "/europe/page/2/", "/americas/", "/americas/page/2/",
    "/china/", "/china/page/2/", "/china/page/196/", "/china/page/200/", "/southeast-asia/", "/southeast-asia/page/2/"];
  const sitemap = `<urlset>${paths.map((path) => `<url><loc>${origin}${path}</loc></url>`).join("")}</urlset>`;
  const pageHtml = (url) => `<title>Dota 2 Leaderboard</title><link rel="canonical" href="${url}"><div id="root"><table><tbody><tr><td>Player</td></tr></tbody></table></div>`;
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    if (networkFailure && url.includes("china")) throw new Error("Network unavailable");
    return { ok: true, status: 200, json: async () => fresh,
      text: async () => url.endsWith("/sitemap.xml") ? sitemap : pageHtml(url) };
  };
  assert.deepEqual(await collectProblems({ github, context, fetchImpl, now }), []);
  assert.ok(requested.includes(`${origin}/china/page/196/`), "Monitor must cover deep pagination as well as the homepage");
  assert.equal(requested.length, 14, "Successful checks are bounded to four data files, one sitemap, and nine HTML pages");
  assert.deepEqual(monitoredPagePaths(sitemap), ["/", "/europe/", "/europe/page/2/", "/americas/", "/americas/page/2/",
    "/china/", "/china/page/196/", "/southeast-asia/", "/southeast-asia/page/2/"]);
  assert.throws(() => monitoredPagePaths(sitemap.replace("</urlset>", `<loc>https://user@dota2leaderboards.com/private/</loc></urlset>`)), /noncanonical or external/);
  const firstPages = paths.filter((path) => !path.includes("/page/"));
  assert.deepEqual(monitoredPagePaths(`<urlset>${firstPages.map((path) => `<loc>${origin}${path}</loc>`).join("")}</urlset>`), firstPages);
  for (const invalid of ["", "<urlset></urlset>", sitemap.replace("</urlset>", ""),
    sitemap.replace(`${origin}/europe/`, `${origin}/`), sitemap.replace(`${origin}/china/`, `${origin}/missing/`),
    sitemap.replace(`${origin}/`, "https://example.com/"), sitemap.replace(`${origin}/`, `${origin}/?page=2`),
    sitemap.replace(`${origin}/`, "https://user@dota2leaderboards.com/"), sitemap.replace(`${origin}/`, `${origin}/#top`)]) {
    assert.throws(() => monitoredPagePaths(invalid), /Sitemap/);
  }
  const validHtml = pageHtml(`${origin}/china/page/196/`);
  assert.deepEqual(leaderboardPageProblems("/china/page/196/", validHtml), []);
  assert.match(leaderboardPageProblems("/china/page/196/", validHtml.replace("<tr>", "<div>"))[0], /missing its leaderboard/);
  assert.match(leaderboardPageProblems("/china/page/196/", validHtml.replace('rel="canonical"', 'rel="alternate"'))[0], /incorrect canonical/);
  assert.match(leaderboardPageProblems("/china/page/196/", validHtml.replace(`${origin}/china/page/196/`, `${origin}/china/`))[0], /incorrect canonical/);
  assert.match(leaderboardPageProblems("/china/page/196/", validHtml + `<link rel="canonical" href="${origin}/china/page/196/">`)[0], /incorrect canonical/);
  assert.match(leaderboardPageProblems("/china/page/196/", validHtml + '<meta name="robots" content="noindex,follow">')[0], /noindex/);
  assert.match(leaderboardPageProblems("/china/page/196/", validHtml, "googlebot: noindex")[0], /noindex/);

  const target = `${origin}/china/page/196/`;
  for (const failure of [503, 429, "network"]) {
    let attempts = 0;
    const recovered = await collectProblems({ github, context, now, fetchImpl: async (url) => {
      if (url === target && ++attempts === 1) {
        if (failure === "network") throw new Error("Temporary network failure");
        return { ok: false, status: failure };
      }
      return fetchImpl(url);
    } });
    assert.deepEqual(recovered, [], "A recovered temporary failure must not create an incident");
    assert.equal(attempts, 2);
  }
  for (const status of [503, 404]) {
    let attempts = 0;
    const failed = await collectProblems({ github, context, now, fetchImpl: async (url) => {
      if (url === target) { attempts += 1; return { ok: false, status }; }
      return fetchImpl(url);
    } });
    assert.deepEqual(failed, [`/china/page/196/: published page returned HTTP ${status}.`]);
    assert.equal(attempts, status === 503 ? 2 : 1, "Persistent server failures retry once; missing routes fail directly");
  }
  const wrongCanonical = await collectProblems({ github, context, now, fetchImpl: async (url) =>
    url === target ? { ok: true, status: 200, text: async () => pageHtml(`${origin}/`) } : fetchImpl(url) });
  assert.deepEqual(wrongCanonical, ["/china/page/196/: published page has an incorrect canonical URL."]);
  const unsafeSitemap = await collectProblems({ github, context, now, fetchImpl: async (url) => {
    assert.equal(new URL(url).origin, origin, "Monitor must never fetch an external sitemap URL");
    return url.endsWith("/sitemap.xml") ? { ok: true, status: 200, text: async () => sitemap.replace(`${origin}/`, "https://example.com/") } : fetchImpl(url);
  } });
  assert.equal(unsafeSitemap.length, 1);
  assert.match(unsafeSitemap[0], /Sitemap contains a noncanonical or external URL/);
  runs = [{ conclusion: "failure", html_url: "https://github.com/Owner/leaderboards/actions/runs/456" }];
  networkFailure = true;
  const problems = await collectProblems({ github, context, fetchImpl, now });
  assert.equal(problems.length, 5);
  assert.ok(problems.some((problem) => problem.includes("china: health check could not complete")));
  assert.ok(problems.some((problem) => problem.includes("/actions/runs/456")));
  const httpProblems = await collectProblems({ github, context, fetchImpl: async () => ({ ok: false, status: 503 }), now });
  assert.equal(httpProblems.filter((problem) => problem.includes("HTTP 503")).length, 5);

  assert.equal(await publishIncident({ github, context, problems: [] }), null);
  await publishIncident({ github, context, problems });
  assert.equal(issues.length, 1);
  assert.deepEqual(issues[0].assignees, ["Owner"]);
  assert.match(issues[0].body, /@Owner/);
  await publishIncident({ github, context, problems: ["Another failed run"] });
  assert.equal(issues.length, 1, "Repeated failures must not create duplicate alerts");
  assert.equal(comments.length, 0, "Repeated failures must not send hourly comments");
  await publishIncident({ github, context, problems: [] });
  assert.equal(issues[0].state, "closed");
  assert.equal(comments.length, 1);
  await publishIncident({ github, context, problems });
  assert.equal(issues.length, 2, "A new incident after recovery must send a new alert");

  await monitor({
    github, context: { ...context, payload: { inputs: { test_notification: "true" } } },
    core: { info: () => {}, setFailed: () => assert.fail("Notification tests must not fail health checks") },
  });
  assert.equal(issues.length, 3);
  assert.equal(issues[2].state, "closed");
  assert.equal(issues[1].state, "open", "A notification test must not close a real incident");
  console.log("Site health tests passed: freshness, sitemap safety, canonical pages, pagination, retries, incident alerts, deduplication, recovery, and notification test.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
