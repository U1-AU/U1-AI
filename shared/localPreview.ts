/** U1's own page must never be framed, and only this computer's addresses are allowed. */
export function localAddress(value: string, ownPort: string): string | undefined {
  try {
    value = value.trim();
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value)) return undefined;
    const url = new URL(/^https?:/i.test(value) ? value : `http://${value}`);
    if (url.username || url.password || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return undefined;
    const port = url.port || (url.protocol === 'https:' ? '443' : '80');
    if (port === ownPort) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}
