// The number of the first issue of this repository linked in a text, or null.
// Compares the parsed host and path: a substring also matches other sites and repositories.
export function findIssueNumber(text, org, repo) {
  for (const link of text.match(/https:\/\/[^\s<>()[\]]+/g) ?? []) {
    if (!URL.canParse(link)) continue;
    const { host, pathname } = new URL(link);
    if (host !== 'github.com') continue;

    const [, linkOrg, linkRepo, kind, number] = pathname.split('/');
    const sameRepo = `${linkOrg}/${linkRepo}`.toLowerCase() === `${org}/${repo}`.toLowerCase();
    const issue = kind === 'issues' && number?.match(/^\d+\b/);
    if (sameRepo && issue) return issue[0];
  }
  return null;
}
