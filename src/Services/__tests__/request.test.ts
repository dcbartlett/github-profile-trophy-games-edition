import { assertEquals, soxa, stub } from "../../../deps.ts";
import { queryUserAll, queryUserIssue } from "../../Schemas/index.ts";
import { EServiceKindError, ServiceError } from "../../Types/index.ts";
import { requestGithubData } from "../request.ts";

Deno.test("GraphQL request sends the query and variables as the POST body", async () => {
  let requestBody: unknown;
  let requestConfig: unknown;
  const mock = stub(
    soxa,
    "post",
    (_url: string, data: unknown, config: unknown) => {
      requestBody = data;
      requestConfig = config;
      return Promise.resolve({
        data: { data: { user: { login: "octocat" } } },
      });
    },
  );

  try {
    const user = await requestGithubData<{ login: string }>(
      "query user($username: String!) { user(login: $username) { login } }",
      { username: "octocat" },
      "test-token",
    );

    assertEquals(user, { login: "octocat" });
    assertEquals(requestBody, {
      query:
        "query user($username: String!) { user(login: $username) { login } }",
      variables: { username: "octocat" },
    });
    assertEquals(requestConfig, {
      headers: { Authorization: "Bearer test-token" },
    });
  } finally {
    mock.restore();
  }
});

Deno.test("GraphQL errors preserve their details and are not reported as not found", async () => {
  const mock = stub(soxa, "post", () =>
    Promise.resolve({
      data: {
        errors: [{
          type: "GRAPHQL_VALIDATION_FAILED",
          message: "Field `issues` requires a first or last argument",
        }],
      },
    })
  );

  try {
    let result: unknown;
    try {
      await requestGithubData("query", { username: "octocat" });
    } catch (error: unknown) {
      result = error;
    }
    assertEquals(result instanceof ServiceError, true);
    if (!(result instanceof ServiceError)) return;
    assertEquals(result.code, 502);
    assertEquals(
      result.cause,
      EServiceKindError.UPSTREAM_ERROR,
    );
    assertEquals(
      result.message,
      "Field `issues` requires a first or last argument",
    );
  } finally {
    mock.restore();
  }
});

Deno.test("user issue count queries provide pagination arguments", () => {
  assertEquals(
    queryUserIssue.includes("openIssues: issues(first: 1, states: OPEN)"),
    true,
  );
  assertEquals(
    queryUserAll.includes("closedIssues: issues(first: 1, states: CLOSED)"),
    true,
  );
});
