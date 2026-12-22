/**
 * What a router's management page says about itself without signing in: its status, server name,
 * sign-in realm and title. Anyone can copy it, so it is a hint beside the keys, never proof.
 */
import { get } from 'node:http';

const MAX_BYTES = 64 * 1024;

export function describePage(status, headers, body) {
  const realm = headers['www-authenticate']?.match(/realm="([^"]*)"/i)?.[1];
  const title = body.match(/<title[^>]*>([^<]*)</i)?.[1]?.trim();
  return JSON.stringify([status, headers.server ?? null, realm ?? null, title ?? null]);
}

/** Plain HTTP only: a page behind TLS has a key, which says more. */
export function pageOf(host, port = 80, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const request = get({ host, port, path: '/', agent: false }, (response) => {
      let body = '';
      const finish = () => {
        clearTimeout(timer);
        request.destroy();
        resolve(describePage(response.statusCode, response.headers, body));
      };
      response.setEncoding('latin1');
      response.on('data', (chunk) => {
        body += chunk;
        if (body.length > MAX_BYTES) finish();
      });
      response.on('end', finish);
      response.on('error', () => {});
    });
    const timer = setTimeout(() => request.destroy(new Error('timeout')), timeoutMs);
    request.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}
