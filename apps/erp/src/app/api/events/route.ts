export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function getUpstreamApiBase(): string {
  return (
    process.env.INTERNAL_API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    'http://127.0.0.1:4000'
  );
}

export async function GET(request: Request): Promise<Response> {
  const cookieHeader = request.headers.get('cookie');
  const headers: Record<string, string> = {
    Accept: 'text/event-stream',
  };
  if (cookieHeader) {
    headers.Cookie = cookieHeader;
  }

  const upstreamController = new AbortController();
  const onAbort = () => upstreamController.abort();
  request.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const upstream = await fetch(`${getUpstreamApiBase()}/api/events`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: upstreamController.signal,
    });

    if (!upstream.ok || !upstream.body) {
      request.signal.removeEventListener('abort', onAbort);
      return new Response(null, { status: upstream.status });
    }

    const reader = upstream.body.getReader();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          while (!request.signal.aborted) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              controller.enqueue(value);
            }
          }
        } catch {
          // Upstream aborted or closed
        } finally {
          request.signal.removeEventListener('abort', onAbort);
          await reader.cancel().catch(() => null);
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        }
      },
      async cancel() {
        upstreamController.abort();
        request.signal.removeEventListener('abort', onAbort);
        await reader.cancel().catch(() => null);
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch {
    request.signal.removeEventListener('abort', onAbort);
    return new Response(null, { status: 502 });
  }
}
