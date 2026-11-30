import { cookies } from 'next/headers';

const SESSION_COOKIE_NAME = 'mobcomm_session';

function getInternalApiBase(): string {
  return (
    process.env.INTERNAL_API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    'http://127.0.0.1:4000'
  );
}

export async function fetchServerJson<T>(path: string): Promise<T | null> {
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!sessionToken) {
      return null;
    }

    const res = await fetch(`${getInternalApiBase()}${path}`, {
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });

    if (!res.ok) {
      return null;
    }

    return (await res.json()) as T;
  } catch {
    return null;
  }
}
