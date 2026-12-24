/**
 * Standardized shared fetch client with typed error handling (#742).
 */

import { getToken } from "@/lib/auth-store";

export interface ApiErrorDetail {
  status: number;
  message: string;
  body?: unknown;
}

export class ApiError extends Error {
  public status: number;
  public body?: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<T> {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL || "";
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${baseUrl}${cleanPath}`;

  const headers = new Headers(options.headers || {});
  
  if (options.json !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const token = getToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const fetchOptions: RequestInit = {
    ...options,
    headers,
  };

  if (options.json !== undefined) {
    fetchOptions.body = JSON.stringify(options.json);
    delete (fetchOptions as { json?: unknown }).json;
  }

  let response: Response;
  try {
    response = await fetch(url, fetchOptions);
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error", err);
  }

  let responseBody: unknown;
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    try {
      responseBody = await response.json();
    } catch {
      responseBody = null;
    }
  } else {
    try {
      responseBody = await response.text();
    } catch {
      responseBody = null;
    }
  }

  if (!response.ok) {
    let message = `API error ${response.status}`;
    if (responseBody && typeof responseBody === "object") {
      const errObj = responseBody as Record<string, unknown>;
      if (typeof errObj.error === "string") {
        message = errObj.error;
      } else if (typeof errObj.message === "string") {
        message = errObj.message;
      }
    } else if (typeof responseBody === "string" && responseBody.trim().length > 0) {
      message = responseBody;
    }
    throw new ApiError(response.status, message, responseBody);
  }

  return responseBody as T;
}
