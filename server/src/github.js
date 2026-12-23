// Collects a contributor's public GitHub activity and turns it into progress stats.

const GH = "https://api.github.com";
const cache = new Map(); // key -> { at, data }
const TTL_MS = 10 * 60 * 1000;

function headers() {
  const h = {
    Accept: "application/vnd.github+json",
    "User-Agent": "oss-progress-tracker",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function gh(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;

  const res = await fetch(GH + path, { headers: headers() });
  if (res.status === 401) {
    throw new GitHubError("The server's GitHub token was rejected", 401);
  }
  if (res.status === 404) throw new GitHubError("GitHub user not found", 404);
  if (res.status === 403 || res.status === 429) {
    const reset = res.headers.get("x-ratelimit-reset");
    const when = reset ? new Date(Number(reset) * 1000).toLocaleTimeString() : "soon";
    throw new GitHubError(
      `GitHub rate limit hit (resets ${when}). Please try again later.`,
      429,
    );
  }
  if (!res.ok) throw new GitHubError(`GitHub API error ${res.status}`, res.status);
  const data = await res.json();
  cache.set(path, { at: Date.now(), data });
  return data;
}

const repoFromUrl = (url) => url.replace("https://api.github.com/repos/", ""); // owner/name

function daysBetween(a, b) {
  return Math.floor((b - a) / 86400000);
}

const search = (q, extra = "") =>
  gh(`/search/issues?q=${encodeURIComponent(q)}&per_page=100${extra}`);

// "aossie" -> "aossie", "AOSSIE-Org" -> "aossie", "antrea-io" -> "antrea"
const orgKey = (name) => name.toLowerCase().replace(/[-_](org|io|sh|devs|project|hq)$/, "").replace(/[-_]/g, "");

// People type "aossie" when the organisation is really "AOSSIE-Org". Prefer an org they
// have contributed to; otherwise look for a common suffix when the typed one is empty.
async function resolveOrg(typed, contributed) {
  const key = orgKey(typed);
  const mine =
    contributed.find((o) => o.org.toLowerCase() === typed.toLowerCase()) ||
    contributed.find((o) => orgKey(o.org) === key) ||
    (key.length >= 5 && contributed.find((o) => orgKey(o.org).includes(key)));
  if (mine) return mine.org;
  const lookup = (name) => gh(`/users/${name}`).catch(() => null);
  const exact = await lookup(typed);
  if (exact?.type === "Organization" && exact.public_repos > 2) return exact.login;
  for (const suffix of ["-org", "-io", "-sh", "-devs"]) {
    const other = await lookup(typed + suffix);
    if (other?.type === "Organization" && other.public_repos > (exact?.public_repos ?? 0)) return other.login;
  }
  return exact?.login || typed;
}

const issueFields = (i) => ({
  title: i.title,
  url: i.html_url,
  repo: repoFromUrl(i.repository_url),
  comments: i.comments,
  labels: (i.labels || []).map((l) => l.name),
  createdAt: i.created_at,
});

// Unassigned issues to pick up. Ones in the repo they already know come first, then the
// org's "good first issue" ones, then its newest open ones.
async function openIssues(org, knownRepo) {
  const find = (scope) =>
    gh(`/search/issues?q=${encodeURIComponent(`${scope} state:open type:issue no:assignee`)}&sort=created&order=desc&per_page=6`)
      .then((r) => r.items.map(issueFields))
      .catch(() => []);
  const [known, first] = await Promise.all([
    knownRepo ? find(`repo:${knownRepo}`) : [],
    find(`org:${org} label:"good first issue"`),
  ]);
  if (known.length) return { issues: [...known, ...first.filter((i) => i.repo !== knownRepo)].slice(0, 8), beginner: false };
  return first.length ? { issues: first, beginner: true } : { issues: await find(`org:${org}`), beginner: false };
}

export async function getProgress(username, typedOrgs = []) {
  const user = await gh(`/users/${encodeURIComponent(username)}`);
  const login = user.login;

  // Keep search calls to a minimum: unauthenticated search is limited to 10/minute.
  const [prs, issues, reviews, events] = await Promise.all([
    search(`author:${login} type:pr`, "&sort=created&order=desc"),
    search(`author:${login} type:issue`, "&sort=created&order=desc"),
    search(`reviewed-by:${login} type:pr -author:${login}`),
    gh(`/users/${login}/events/public?per_page=100`).catch(() => []),
  ]);

  // ---- Pull requests ----
  const prItems = prs.items.map((p) => {
    const repo = repoFromUrl(p.repository_url);
    const merged = Boolean(p.pull_request?.merged_at);
    return {
      title: p.title,
      url: p.html_url,
      repo,
      org: repo.split("/")[0],
      state: merged ? "merged" : p.state, // merged | open | closed
      draft: Boolean(p.draft),
      createdAt: p.created_at,
      closedAt: p.closed_at,
      mergedAt: p.pull_request?.merged_at || null,
      comments: p.comments,
    };
  });

  const external = prItems.filter((p) => p.org.toLowerCase() !== login.toLowerCase());
  const count = (arr, s) => arr.filter((p) => p.state === s).length;

  // Per-org breakdown (external contributions only - that's what mentors look at)
  const byOrg = {};
  for (const p of external) {
    byOrg[p.org] ??= { org: p.org, merged: 0, open: 0, closed: 0, repos: new Set() };
    byOrg[p.org][p.state]++;
    byOrg[p.org].repos.add(p.repo);
  }
  const orgs = Object.values(byOrg)
    .map((o) => ({ ...o, repos: [...o.repos], total: o.merged + o.open + o.closed }))
    .sort((a, b) => b.merged - a.merged || b.total - a.total);

  // Stale open PRs (waiting > 14 days) need a nudge
  const now = Date.now();
  const staleOpen = external
    .filter((p) => p.state === "open" && daysBetween(new Date(p.createdAt), now) > 14)
    .map((p) => ({ ...p, ageDays: daysBetween(new Date(p.createdAt), now) }));

  // Monthly PR activity for the last 12 months
  const monthly = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const key = d.toISOString().slice(0, 7);
    monthly.push({
      month: key,
      label: d.toLocaleString("en", { month: "short" }),
      opened: prItems.filter((p) => p.createdAt.startsWith(key)).length,
      merged: prItems.filter((p) => p.mergedAt?.startsWith(key)).length,
    });
  }

  // ---- Activity / streak from public events (GitHub only returns ~90 days) ----
  const activeDays = new Set((Array.isArray(events) ? events : []).map((e) => e.created_at.slice(0, 10)));
  let streak = 0;
  for (let i = 0; i < 90; i++) {
    const day = new Date(now - i * 86400000).toISOString().slice(0, 10);
    if (activeDays.has(day)) streak++;
    else if (i > 0) break; // allow today to be empty
  }
  const lastActivity = Array.isArray(events) && events[0] ? events[0].created_at : null;

  // ---- Issues ----
  const issueItems = issues.items.map((i) => ({
    title: i.title,
    url: i.html_url,
    repo: repoFromUrl(i.repository_url),
    state: i.state,
    createdAt: i.created_at,
  }));

  // ---- Target orgs: PRs and open issues for each, so advice can be specific ----
  const targetOrgs = [];
  const targetProgress = [];
  for (const typed of typedOrgs) {
    const org = await resolveOrg(typed, orgs);
    if (targetOrgs.includes(org)) continue;
    targetOrgs.push(org);
    const asked = typed.toLowerCase() === org.toLowerCase() ? undefined : typed;
    let found;
    try {
      // Query the org directly so older PRs are counted too.
      const r = await search(`author:${login} type:pr org:${org}`, "&sort=created&order=desc");
      const list = r.items.map((p) => ({
        title: p.title,
        url: p.html_url,
        repo: repoFromUrl(p.repository_url),
        state: p.pull_request?.merged_at ? "merged" : p.state,
        createdAt: p.created_at,
      }));
      const merged = list.filter((p) => p.state === "merged").length;
      const open = list.filter((p) => p.state === "open").length;
      found = { merged, open, closed: list.length - merged - open, total: r.total_count, list };
    } catch {
      // Search failed (usually the rate limit) - fall back to the recent-PR sample.
      const o = orgs.find((x) => x.org === org) || { merged: 0, open: 0, closed: 0, total: 0 };
      found = { ...o, list: external.filter((p) => p.org === org), approx: true };
    }
    const byRepo = {};
    for (const p of found.list) byRepo[p.repo] = (byRepo[p.repo] || 0) + 1;
    const { list, ...counts } = found;
    targetProgress.push({
      ...counts,
      org,
      asked,
      repos: Object.keys(byRepo).sort((a, b) => byRepo[b] - byRepo[a]),
      pullRequests: list.slice(0, 12),
      ...(await openIssues(org, Object.keys(byRepo).sort((a, b) => byRepo[b] - byRepo[a])[0])),
    });
  }

  const focusOrgs = (targetOrgs.length ? targetOrgs : orgs.slice(0, 3).map((o) => o.org)).slice(0, 5);
  let goodFirstIssues = targetProgress.flatMap((t) => t.issues.slice(0, 5)).slice(0, 10);
  if (!targetOrgs.length && focusOrgs.length) {
    const q = focusOrgs.map((o) => `org:${o}`).join(" ") + ' label:"good first issue" state:open type:issue no:assignee';
    goodFirstIssues = await gh(`/search/issues?q=${encodeURIComponent(q)}&sort=created&order=desc&per_page=10`)
      .then((r) => r.items.map(issueFields))
      .catch(() => []);
  }

  return {
    fetchedAt: new Date().toISOString(),
    profile: {
      login,
      name: user.name,
      avatar: user.avatar_url,
      bio: user.bio,
      url: user.html_url,
      followers: user.followers,
      publicRepos: user.public_repos,
      createdAt: user.created_at,
    },
    stats: {
      totalPRs: prs.total_count,
      sampledPRs: prItems.length,
      mergedPRs: count(prItems, "merged"),
      openPRs: count(prItems, "open"),
      closedUnmerged: count(prItems, "closed"),
      externalPRs: external.length,
      externalMerged: count(external, "merged"),
      mergeRate: (() => {
        const decided = external.filter((p) => p.state !== "open").length;
        return decided ? Math.round((count(external, "merged") / decided) * 100) : 0;
      })(),
      issuesOpened: issues.total_count,
      reviewsGiven: reviews.total_count,
      orgsContributed: orgs.length,
      activeDaysLast90: activeDays.size,
      currentStreak: streak,
      lastActivity,
    },
    orgs,
    targetOrgs,
    targetProgress,
    monthly,
    recentPRs: prItems.slice(0, 15),
    staleOpen,
    recentIssues: issueItems.slice(0, 10),
    goodFirstIssues,
    focusOrgs,
  };
}
