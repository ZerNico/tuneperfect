export async function executeWithConstantTime<T>(fn: () => Promise<T>, targetTimeMs: number) {
  const startTime = performance.now();

  try {
    const result = await fn();
    const elapsedTime = performance.now() - startTime;
    const remainingTime = Math.max(0, targetTimeMs - elapsedTime);

    if (remainingTime > 0) {
      await new Promise((resolve) => setTimeout(resolve, remainingTime));
    }

    return result;
  } catch (error) {
    const elapsedTime = performance.now() - startTime;
    const remainingTime = Math.max(0, targetTimeMs - elapsedTime);

    if (remainingTime > 0) {
      await new Promise((resolve) => setTimeout(resolve, remainingTime));
    }

    throw error;
  }
}

/** Parsed like the browser that follows the redirect does: any other reading of the URL can be tricked. */
export function isValidRedirectUrl(redirectUrl?: string, allowedUrls: string[] = []): redirectUrl is string {
  const origin = URL.parse(redirectUrl ?? "")?.origin;
  // URLs without a real origin (`javascript:`, `data:`) all report "null".
  if (!origin || origin === "null") return false;
  return allowedUrls.some((url) => URL.parse(url)?.origin === origin);
}
