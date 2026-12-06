import { soxa } from "../../deps.ts";
import {
  EServiceKindError,
  QueryDefaultResponse,
  ServiceError,
} from "../Types/index.ts";

export async function requestGithubData<T = unknown>(
  query: string,
  variables: { [key: string]: string },
  token = "",
) {
  const response = await soxa.post("", { query, variables }, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  }) as { data: QueryDefaultResponse<{ user?: T | null }> };
  const responseData = response.data;

  if (responseData?.errors?.length) throw handleError(responseData);

  if (responseData?.data?.user != null) {
    return responseData.data.user;
  }

  throw handleError(responseData);
}

function handleError(
  responseData: QueryDefaultResponse<{ user?: unknown }>,
): ServiceError {
  const arrayErrors = responseData?.errors || [];
  const errorMessages = arrayErrors
    .map((error) => error.message ?? "")
    .filter((message) => message.length > 0);
  const allMessages = [...errorMessages, responseData?.message ?? ""];
  const isRateLimitExceeded =
    arrayErrors.some((error) =>
      (error.type ?? "").includes(EServiceKindError.RATE_LIMIT)
    ) || allMessages.some((message) =>
      message.toLowerCase().includes("rate limit")
    );

  if (isRateLimitExceeded) {
    return new ServiceError(
      "Rate limit exceeded",
      EServiceKindError.RATE_LIMIT,
    );
  }

  const isNotFound =
    arrayErrors.some((error) =>
      (error.type ?? "").includes(EServiceKindError.NOT_FOUND)
    ) || (responseData?.data?.user === null && arrayErrors.length === 0);
  if (isNotFound) {
    return new ServiceError("Not found", EServiceKindError.NOT_FOUND);
  }

  const message = allMessages.filter((value) => value.length > 0).join("; ");
  return new ServiceError(
    message || "GitHub returned an unsuccessful GraphQL response",
    EServiceKindError.UPSTREAM_ERROR,
  );
}
