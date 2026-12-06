import { GithubRepository } from "../Repository/GithubRepository.ts";
import {
  GitHubUserActivity,
  GitHubUserAll,
  GitHubUserIssue,
  GitHubUserPullRequest,
  GitHubUserRepository,
  UserInfo,
} from "../user_info.ts";
import {
  queryUserActivity,
  queryUserAll,
  queryUserIssue,
  queryUserPullRequest,
  queryUserRepository,
} from "../Schemas/index.ts";
import { Retry } from "../Helpers/Retry.ts";
import { CONSTANTS } from "../utils.ts";
import { EServiceKindError, ServiceError } from "../Types/index.ts";
import { Logger } from "../Helpers/Logger.ts";
import { requestGithubData } from "./request.ts";

// Need to be here - Exporting from another file makes array of null
export const TOKENS = [
  Deno.env.get("GITHUB_TOKEN1"),
  Deno.env.get("GITHUB_TOKEN2"),
];

export const normalizeTokens = (
  tokens: Array<string | undefined>,
): Array<string> => {
  const configuredTokens = tokens
    .filter((token): token is string => token !== undefined)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  return configuredTokens.length > 0 ? configuredTokens : [""];
};

export class GithubApiService extends GithubRepository {
  async requestUserAll(
    username: string,
  ): Promise<GitHubUserAll | ServiceError> {
    return await this.executeQuery<GitHubUserAll>(queryUserAll, {
      username,
    });
  }
  async requestUserRepository(
    username: string,
    after?: string,
  ): Promise<GitHubUserRepository | ServiceError> {
    return await this.executeQuery<GitHubUserRepository>(queryUserRepository, {
      username,
      ...(after ? { after } : {}),
    });
  }
  async requestUserActivity(
    username: string,
  ): Promise<GitHubUserActivity | ServiceError> {
    return await this.executeQuery<GitHubUserActivity>(queryUserActivity, {
      username,
    });
  }
  async requestUserIssue(
    username: string,
  ): Promise<GitHubUserIssue | ServiceError> {
    return await this.executeQuery<GitHubUserIssue>(queryUserIssue, {
      username,
    });
  }
  async requestUserPullRequest(
    username: string,
  ): Promise<GitHubUserPullRequest | ServiceError> {
    return await this.executeQuery<GitHubUserPullRequest>(
      queryUserPullRequest,
      { username },
    );
  }
  async requestUserInfo(username: string): Promise<UserInfo | ServiceError> {
    // Use single combined query instead of 4 separate queries to reduce Function Duration
    try {
      const result = await this.requestUserAll(username);
      if (result instanceof ServiceError) {
        return result;
      }
      let page = result.repositories.pageInfo;
      const cursors = new Set<string>();
      while (page?.hasNextPage) {
        if (!page.endCursor || cursors.has(page.endCursor)) {
          throw new Error("Repository pagination did not advance");
        }
        cursors.add(page.endCursor);
        const next = await this.requestUserRepository(username, page.endCursor);
        if (next instanceof ServiceError) return next;
        result.repositories.nodes.push(...next.repositories.nodes);
        page = next.repositories.pageInfo;
      }
      return UserInfo.fromCombined(result);
    } catch (error: unknown) {
      Logger.error(
        `Error fetching user info for username ${username}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return new ServiceError(
        "Unable to fetch GitHub user information",
        EServiceKindError.UPSTREAM_ERROR,
      );
    }
  }

  async executeQuery<T = unknown>(
    query: string,
    variables: { [key: string]: string },
  ) {
    try {
      const retryTokens = normalizeTokens(TOKENS);
      const retry = new Retry(
        retryTokens.length,
        CONSTANTS.DEFAULT_GITHUB_RETRY_DELAY,
      );
      return await retry.fetch<Promise<T>>(async ({ attempt }) => {
        return await requestGithubData(
          query,
          variables,
          retryTokens[attempt],
        );
      });
    } catch (error: unknown) {
      if (error instanceof Error && error.cause instanceof ServiceError) {
        Logger.error(error.cause.message);
        return error.cause;
      }
      const cause = error instanceof Error ? error.cause : undefined;
      let details: string;
      if (cause instanceof Error) {
        details = cause.message;
      } else if (cause !== undefined) {
        details = JSON.stringify(cause, null, 2) ?? String(cause);
      } else if (error instanceof Error) {
        details = error.message;
      } else {
        details = String(error);
      }
      Logger.error(details);
      if (details.toLowerCase().includes("rate limit")) {
        return new ServiceError(
          "Rate limit exceeded",
          EServiceKindError.RATE_LIMIT,
        );
      }
      return new ServiceError(
        "Unable to fetch data from GitHub",
        EServiceKindError.UPSTREAM_ERROR,
      );
    }
  }
}
