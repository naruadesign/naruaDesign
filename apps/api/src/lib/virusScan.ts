import net from 'node:net';

export type ScanResult = { status: 'clean' } | { status: 'infected'; signature: string };

/** The scanner could not give an answer (not running, timed out, file too big for it). */
export class ScannerUnavailableError extends Error {}

/** Anything that can scan a file's bytes for malware. */
export interface VirusScanner {
  scan(content: Buffer): Promise<ScanResult>;
}

interface ClamdOptions {
  host: string;
  port: number;
  timeoutMs?: number;
}

const CHUNK = 64 * 1024;

/**
 * Talks to a ClamAV daemon (clamd, free and open source) using its INSTREAM command:
 * the file is streamed over TCP and never written to the scanner's disk. ClamAV also looks
 * inside archives such as ZIP and Office files.
 */
export function createClamdScanner({ host, port, timeoutMs = 60_000 }: ClamdOptions): VirusScanner {
  return {
    scan(content) {
      return new Promise<ScanResult>((resolve, reject) => {
        const socket = net.connect({ host, port });
        let reply = '';
        const fail = (message: string) => {
          socket.destroy();
          reject(new ScannerUnavailableError(message));
        };

        socket.setTimeout(timeoutMs, () => fail('The virus scanner timed out.'));
        socket.on('error', (err) => fail(`The virus scanner is not reachable: ${err.message}`));
        socket.on('data', (data) => (reply += data.toString('utf8')));
        socket.on('close', () => {
          const text = reply.replace(/\0/g, '').trim();
          const found = /^stream: (.+) FOUND$/.exec(text);
          if (found?.[1]) return resolve({ status: 'infected', signature: found[1] });
          if (text.endsWith('OK')) return resolve({ status: 'clean' });
          reject(new ScannerUnavailableError(`Unexpected scanner reply: ${text || '(none)'}`));
        });

        socket.on('connect', () => {
          socket.write('zINSTREAM\0');
          for (let offset = 0; offset < content.length; offset += CHUNK) {
            const chunk = content.subarray(offset, offset + CHUNK);
            const size = Buffer.alloc(4);
            size.writeUInt32BE(chunk.length);
            socket.write(size);
            socket.write(chunk);
          }
          socket.write(Buffer.alloc(4)); // zero length = end of the file
        });
      });
    },
  };
}
