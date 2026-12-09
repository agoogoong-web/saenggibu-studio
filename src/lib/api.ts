// 화면에서 /api 를 부르는 한 곳. 로그인이 풀리면(401) 로그인 화면을 다시 띄운다.

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  let r: Response;
  try {
    r = await fetch(path, {
      ...rest,
      ...(json !== undefined ? { body: JSON.stringify(json), method: rest.method ?? "POST" } : {}),
      headers: { "content-type": "application/json", ...(rest.headers ?? {}) },
    });
  } catch {
    throw new ApiError("인터넷 연결을 확인해 주세요", 0);
  }
  const isJson = (r.headers.get("content-type") ?? "").includes("json");
  const body = (isJson ? await r.json() : {}) as T & { error?: string };
  if (r.status === 401) window.dispatchEvent(new Event("sgb:signed-out"));
  if (!r.ok) throw new ApiError(body.error ?? "잠시 뒤 다시 시도해 주세요", r.status);
  return body;
}
