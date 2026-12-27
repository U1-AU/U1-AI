const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');

/** Reads the key that the server made when it started, and checks that the server on the port is really U1's. */
module.exports = function createDoor({ appUrl, keyFile }) {
  const key = () => {
    try {
      return fs.readFileSync(keyFile, 'utf8').trim();
    } catch {
      return '';
    }
  };

  /** 'ours', 'stranger' when something else answers on the port, or 'none'. */
  function check(timeout = 1500) {
    const challenge = crypto.randomBytes(16).toString('hex');
    return new Promise((resolve) => {
      const request = http.get(`${appUrl}/api/health?challenge=${challenge}`, { timeout }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (part) => (body = (body + part).slice(0, 2000)));
        res.on('end', () => {
          const secret = key();
          // Anyone can answer for an empty key.
          if (!secret) return resolve('stranger');
          const expected = crypto.createHmac('sha256', secret).update(challenge).digest('hex');
          try {
            resolve(JSON.parse(body).answer === expected ? 'ours' : 'stranger');
          } catch {
            resolve('stranger');
          }
        });
      });
      request.on('error', () => resolve('none'));
      request.on('timeout', () => {
        request.destroy();
        resolve('none');
      });
    });
  }

  /** Adds the key to what U1's own pages ask for. A page that U1 previews gets nothing. */
  function open(session) {
    session.webRequest.onBeforeSendHeaders({ urls: [`${appUrl}/*`] }, (details, callback) => {
      const asker = details.frame?.url || details.referrer || '';
      const own = asker.startsWith(`${appUrl}/`) || details.resourceType === 'mainFrame';
      callback({ requestHeaders: own ? { ...details.requestHeaders, 'X-U1-Key': key() } : details.requestHeaders });
    });
  }

  return { key, check, open };
};
