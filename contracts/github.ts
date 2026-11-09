export interface GitHubUser {
  login: string;
  name: string;
  avatarUrl: string;
  profileUrl: string;
  publicRepos: number;
  ownedPrivateRepos: number;
  followers: number;
}

export interface GitHubRepository {
  id: number;
  name: string;
  fullName: string;
  url: string;
  description: string;
  isPrivate: boolean;
  isFork: boolean;
  language: string;
  stars: number;
  forks: number;
  openIssues: number;
  updatedAt: string;
  pushedAt: string;
  defaultBranch: string;
}

export interface GitHubProject {
  id: string;
  title: string;
  number: number;
  url: string;
  closed: boolean;
  updatedAt: string;
  description: string;
}

export interface GitHubUsageItem {
  product: string;
  sku: string;
  model: string;
  unitType: string;
  quantity: number;
  netAmount: number;
  source: "usage" | "premium_request" | "ai_credit";
}

export interface GitHubBilling {
  status: "ok" | "unavailable";
  year: number;
  month: number;
  items: GitHubUsageItem[];
  notices: string[];
}

export interface GitHubOverview {
  user: GitHubUser;
  repositories: GitHubRepository[];
  projects: GitHubProject[];
  projectNotice?: string;
  billing: GitHubBilling;
  fetchedAt: string;
  fromCache: boolean;
}
