import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';

/** A request that may take as long as it needs. The connection guard sends these with sendPatiently. */
export interface PatientInit extends RequestInit {
  patient?: boolean;
}

/**
 * Asks a model on this computer, and waits as long as it takes.
 *
 * It goes through fetch, so that the switch for outside connections sees it like any other request.
 */
export const patientPost = (address: string, body: unknown, options: { headers?: Record<string, string>; signal: AbortSignal }): Promise<Response> =>
  fetch(address, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(body),
    signal: options.signal,
    patient: true,
  } as PatientInit);

/**
 * Sends without a time limit and without following redirects.
 *
 * Node's own fetch gives up when nothing came back for five minutes. A model without a graphics chip
 * can need longer than that to read a long text, and the engine says nothing until it has read it all.
 */
export function sendPatiently(url: URL, { method, headers, body, signal }: RequestInit): Promise<Response> {
  const text = String(body ?? '');
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(
      url,
      {
        method,
        headers: { ...(headers as Record<string, string>), 'Content-Length': Buffer.byteLength(text) },
        signal: signal ?? undefined,
      },
      (answer) => {
        resolve(new Response(Readable.toWeb(answer) as ReadableStream<Uint8Array>, { status: answer.statusCode ?? 500, statusText: answer.statusMessage }));
      },
    );
    request.on('error', reject);
    request.end(text);
  });
}
