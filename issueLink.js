// The number of the first issue of this repository linked in a text, or null.
// Compares the parsed host and path: a substring also matches other sites and repositories.
export function findIssueNumber(text, org, repo) {
  for (const match of text.match(/https:\/\/[^\s<>()[\]]+/g) ?? []) {
    // The punctuation or the Markdown that follows a link is not part of it.
    const link = match.replace(/[.,;:!?"'*_~`|]+$/, '');
    if (!URL.canParse(link)) continue;
    const { host, pathname } = new URL(link);
    if (host !== 'github.com') continue;

    const [, linkOrg, linkRepo, kind, number] = pathname.split('/');
    const sameRepo = `${linkOrg}/${linkRepo}`.toLowerCase() === `${org}/${repo}`.toLowerCase();
    if (sameRepo && kind === 'issues' && /^\d+$/.test(number)) return number;
  }
  return null;
}
