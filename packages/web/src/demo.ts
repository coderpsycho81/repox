/** The static demo has no server. Its answers were recorded by scripts/build-demo.mjs. */
export const IS_DEMO = import.meta.env.VITE_DEMO === '1';

type Answers = Record<string, { status: number; type: string; file?: string; body: string }>;

let answers: Promise<Answers> | null = null;

export async function recorded(path: string, search: URLSearchParams): Promise<Response> {
  answers ??= fetch('/demo.json').then((response) => {
    if (!response.ok) throw new Error(`demo.json: ${response.status}`);
    return response.json() as Promise<Answers>;
  });
  // A failed download must not be remembered.
  const all = await answers.catch((error: unknown) => {
    answers = null;
    throw error;
  });
  search.sort();
  const answer = all[`${path}?${search}`];
  if (!answer) return new Response(null, { status: 404 });
  return new Response(answer.body, { status: answer.status, headers: { 'Content-Type': answer.type, ...(answer.file && { 'Content-Disposition': answer.file }) } });
}
