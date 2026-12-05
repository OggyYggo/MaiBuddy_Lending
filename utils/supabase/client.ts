import { createBrowserClient } from "@supabase/ssr";

const diagnosticFetch: typeof fetch = async (input, init) => {
  const requestUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const pathname = new URL(requestUrl).pathname;
  const isDashboardStatsRequest = pathname.startsWith('/rest/v1/v_');
  const isBorrowersRequest = pathname.endsWith('/rest/v1/borrowers');
  const signal = init?.signal === undefined && input instanceof Request ? input.signal : init?.signal;

  try {
    const response = await fetch(input, init);
    if (!response.ok && (isBorrowersRequest || isDashboardStatsRequest)) {
      const body = await response.clone().text();
      const requestType = isDashboardStatsRequest ? 'dashboard statistics' : 'borrowers';
      console.error(
        `Supabase ${requestType} request failed (${response.status} ${response.statusText}) at ${pathname}. Response: ${body || '(empty response body)'}`,
      );
    }
    return response;
  } catch (error) {
    const wasCancelled = signal?.aborted && error instanceof DOMException && error.name === 'AbortError';
    if (!wasCancelled && (isBorrowersRequest || isDashboardStatsRequest)) {
      console.error(`Supabase network request failed at ${pathname}: ${String(error)}`);
    }
    throw error;
  }
};

export const createClient = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase environment variables');
  }

  return createBrowserClient(
    supabaseUrl,
    supabaseKey,
    { global: { fetch: diagnosticFetch } },
  );
};
