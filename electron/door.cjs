const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');

/** Reads the key that the server made when it started, and checks that the server on the port is really U1's. */
module.exports = function createDoor({ appUrl, keyFile, get = http.get }) {
  const key = () => {
    try {
      return fs.readFileSync(keyFile, 'utf8').trim();
    } catch {
      return '';
    }
  };

  let verifiedKey = '';
  let generation = 0;
  const authorizedKey = () => verifiedKey;
  const revoke = () => { generation += 1; verifiedKey = ''; };

  /** 'ours', 'stranger' when something else answers on the port, or 'none'. */
  function check(timeout = 1500) {
    const challenge = crypto.randomBytes(16).toString('hex');
    const currentGeneration = ++generation;
    return new Promise((resolve) => {
      let settled = false;
      let deadline;
      const finish = (status, secret = '') => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        if (currentGeneration !== generation) return resolve('stranger');
        verifiedKey = status === 'ours' ? secret : '';
        resolve(status);
      };
      const request = get(`${appUrl}/api/health?challenge=${challenge}`, { timeout }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (part) => (body = (body + part).slice(0, 2000)));
        res.on('aborted', () => finish('stranger'));
        res.on('error', () => finish('stranger'));
        res.on('end', () => {
          const secret = key();
          // Anyone can answer for an empty key.
          if (!secret || res.statusCode !== 200) return finish('stranger');
          const expected = crypto.createHmac('sha256', secret).update(challenge).digest('hex');
          try {
            finish(JSON.parse(body).answer === expected ? 'ours' : 'stranger', secret);
          } catch {
            finish('stranger');
          }
        });
      });
      request.on('error', (error) => finish(error.code === 'ECONNREFUSED' ? 'none' : 'stranger'));
      const timedOut = () => { finish('stranger'); request.destroy(); };
      request.on('timeout', timedOut);
      if (!settled) deadline = setTimeout(timedOut, timeout);
    });
  }

  /** Adds the key to what U1's own pages ask for. A page that U1 previews gets nothing. */
  function open(session) {
    session.webRequest.onBeforeSendHeaders({ urls: [`${appUrl}/*`] }, (details, callback) => {
      const asker = details.frame?.url || details.referrer || '';
      const own = asker.startsWith(`${appUrl}/`) || details.resourceType === 'mainFrame';
      const secret = authorizedKey();
      callback({ requestHeaders: own && secret ? { ...details.requestHeaders, 'X-U1-Key': secret } : details.requestHeaders });
    });
  }

  return { key: authorizedKey, check, open, revoke };
};
