export function browser(origin) {
  const cookies = new Map();
  const header = () => Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; ');
  async function fetchApi(path, method = 'GET', body) {
    const response = await fetch(origin + path, {
      method,
      headers: {
        Cookie: header(), Origin: origin,
        ...(body ? { 'Content-Type': Buffer.isBuffer(body) ? 'image/png' : 'application/json' } : {}),
      },
      body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body),
    });
    for (const setCookie of response.headers.getSetCookie()) {
      const [pair] = setCookie.split(';');
      const [name, value] = pair.split('=');
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  }
  return { cookies, header, fetchApi };
}
