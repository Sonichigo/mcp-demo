/**
 * Shared MCP tool definition — used by all three transports.
 *
 * The point of the demo: this exact same tool logic gets wired up
 * three different ways. Only the transport changes.
 */

import { z } from "zod";

export const GITHUB_REPO_STATS_SCHEMA = {
  owner: z.string().describe("GitHub owner/org, e.g. 'harness'"),
  repo: z.string().describe("Repository name, e.g. 'mcp-server'"),
};

export type GithubRepoStatsArgs = {
  owner: string;
  repo: string;
};

export async function githubRepoStats({ owner, repo }: GithubRepoStatsArgs) {
  // Real call to GitHub's public REST API — no auth needed for public repos
  // Rate limit: 60 req/hr per IP without a token, plenty for a demo
  const url = `https://api.github.com/repos/${owner}/${repo}`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "mcp-transport-talk-demo",
    },
  });

  if (!res.ok) {
    throw new Error(`GitHub API ${res.status}: ${res.statusText}`);
  }

  const data = (await res.json()) as {
    full_name: string;
    description: string;
    stargazers_count: number;
    forks_count: number;
    open_issues_count: number;
    language: string;
    updated_at: string;
    html_url: string;
  };

  return {
    repo: data.full_name,
    description: data.description,
    stars: data.stargazers_count,
    forks: data.forks_count,
    open_issues: data.open_issues_count,
    primary_language: data.language,
    last_updated: data.updated_at,
    url: data.html_url,
  };
}

export const TOOL_NAME = "github_repo_stats";
export const TOOL_DESCRIPTION =
  "Fetches public statistics (stars, forks, issues, language) for a GitHub repository.";
