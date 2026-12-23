const NAME_RE = /^[a-z\d][a-z\d-]{0,38}$/i;

// Accepts a plain name ("kubernetes", "@kubernetes") or a GitHub profile / organisation link
// ("https://github.com/kubernetes", "github.com/orgs/kubernetes/repositories").
// Returns the name, or null for anything else (other sites, repository links, etc.).
export function parseGitHubName(input) {
  let value = input.trim().replace(/^@/, "");
  const link = value.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^?#]*)/i);
  if (link) {
    const parts = link[1].split("/").filter(Boolean);
    if (parts[0]?.toLowerCase() === "orgs") value = parts[1] || "";
    else value = parts.length === 1 ? parts[0] : "";
  }
  return NAME_RE.test(value) ? value : null;
}
