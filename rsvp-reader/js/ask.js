// Asks other sites for pages without telling them where this app lives.
//
// With every request to another site, a browser sends the address of the site
// that is asking. That address can contain its owner's name, and then everyone
// who is asked for a page learns who wants to read it. A worker whose program is
// given as text, and not as a file on a site, belongs to no site. For that one,
// the browser sends "null" instead of an address.
const PROGRAM = `onmessage = async ({ data: { id, url, ms, headers } }) => {
  try {
    const answer = await fetch(url, { headers, signal: AbortSignal.timeout(ms), referrerPolicy: 'no-referrer', credentials: 'omit' });
    const body = await answer.arrayBuffer();
    postMessage({ id, status: answer.status, type: answer.headers.get('content-type') ?? '', body }, [body]);
  } catch ({ name, message }) { postMessage({ id, failed: { name, message } }); }
};`;

const waiting = new Map(); // the requests that have no answer yet
let worker, last = 0;

/** Does what fetch does, for other sites. Fails if the answer takes longer than `seconds`. */
export function ask(url, seconds, headers = {}) {
  worker ??= start();
  return new Promise((done, fail) => {
    waiting.set(++last, { done, fail });
    worker.postMessage({ id: last, url: String(url), ms: seconds * 1000, headers });
  });
}

function start() {
  const started = new Worker(`data:text/javascript,${encodeURIComponent(PROGRAM)}`);
  started.onmessage = ({ data: { id, status, type, body, failed } }) => {
    const { done, fail } = waiting.get(id);
    waiting.delete(id);
    if (failed) fail(Object.assign(new Error(failed.message), { name: failed.name }));
    else done(new Response(body.byteLength ? body : null, { status, headers: { 'content-type': type } }));
  };
  started.onerror = () => {
    worker = undefined; // so that the next request tries a new one
    for (const { fail } of waiting.values()) fail(new Error('The request could not be made.'));
    waiting.clear();
  };
  return started;
}
