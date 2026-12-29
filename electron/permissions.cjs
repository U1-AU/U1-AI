/** Fail closed for missing frame details, embedded content and non-U1 origins. */
function createPermissionPolicy({ appUrl, confirmMicrophone, confirmScreen, getScreens }) {
  const origin = (url) => {
    try { return new URL(url).origin === appUrl; } catch { return false; }
  };
  const alive = (contents) => contents && !contents.isDestroyed() && origin(contents.getURL());
  const trusted = (contents, details = {}) =>
    alive(contents) && details.isMainFrame === true && origin(details.requestingUrl) &&
    (details.securityOrigin === undefined || origin(details.securityOrigin)) &&
    details.embeddingOrigin === undefined;
  const routine = (permission) => permission === 'clipboard-sanitized-write' || permission === 'notifications';

  function check(contents, permission, requestingOrigin, details) {
    // A negative media check requires an actual permission request, not a cached grant.
    return Boolean(trusted(contents, details) && origin(requestingOrigin) && routine(permission));
  }

  async function request(contents, permission, details) {
    if (!trusted(contents, details)) return false;
    if (routine(permission)) return true;
    const types = details.mediaTypes;
    if (permission === 'display-capture') {
      // The OS picker or the fallback dialog supplies the actual consent.
      return Array.isArray(types) && types.length === 1 && types[0] === 'video';
    }
    if (permission !== 'media' || !Array.isArray(types) || types.length !== 1 || types[0] !== 'audio') return false;
    const page = contents.getURL();
    const approved = await confirmMicrophone(contents);
    return Boolean(approved && trusted(contents, details) && contents.getURL() === page);
  }

  async function screen(request) {
    const frame = request.frame;
    const trustedFrame = () => frame && !frame.detached && frame === frame.top &&
      origin(frame.url) && origin(request.securityOrigin) && request.userGesture === true &&
      request.videoRequested === true && request.audioRequested === false;
    if (!trustedFrame()) return {};
    const page = frame.url;
    if (!(await confirmScreen()) || !trustedFrame() || frame.url !== page) return {};
    const [source] = await getScreens();
    return source && trustedFrame() && frame.url === page ? { video: source } : {};
  }

  return { check, request, screen };
}
module.exports = { createPermissionPolicy };
