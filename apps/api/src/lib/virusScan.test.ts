import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createClamdScanner, ScannerUnavailableError } from './virusScan';

/** A tiny stand-in for clamd that speaks the INSTREAM protocol and answers with `reply`. */
function fakeClamd(reply: (received: Buffer) => string) {
  const servers: net.Server[] = [];
  return {
    async start() {
      const server = net.createServer((socket) => {
        let data = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          data = Buffer.concat([data, chunk]);
          // Command, then (length + bytes)*, then a zero length.
          const command = 'zINSTREAM\0';
          if (data.length < command.length) return;
          let offset = command.length;
          const parts: Buffer[] = [];
          while (offset + 4 <= data.length) {
            const size = data.readUInt32BE(offset);
            if (size === 0) {
              socket.end(reply(Buffer.concat(parts)) + '\0');
              return;
            }
            if (offset + 4 + size > data.length) return;
            parts.push(data.subarray(offset + 4, offset + 4 + size));
            offset += 4 + size;
          }
        });
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      return (server.address() as net.AddressInfo).port;
    },
    stop: () => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))),
  };
}

describe('createClamdScanner', () => {
  const clamd = fakeClamd((file) =>
    file.includes('EICAR') ? 'stream: Eicar-Signature FOUND' : 'stream: OK',
  );
  afterEach(() => clamd.stop());

  it('streams the file (even a large one) and reads a clean answer', async () => {
    const port = await clamd.start();
    const scanner = createClamdScanner({ host: '127.0.0.1', port });
    expect(await scanner.scan(Buffer.alloc(300_000, 'a'))).toEqual({ status: 'clean' });
  });

  it('reports the virus name when something is found', async () => {
    const port = await clamd.start();
    const scanner = createClamdScanner({ host: '127.0.0.1', port });
    expect(await scanner.scan(Buffer.from('xx EICAR xx'))).toEqual({
      status: 'infected',
      signature: 'Eicar-Signature',
    });
  });

  it('treats an unreachable or unhappy scanner as unavailable', async () => {
    const closed = createClamdScanner({ host: '127.0.0.1', port: 9, timeoutMs: 2000 });
    await expect(closed.scan(Buffer.from('x'))).rejects.toBeInstanceOf(ScannerUnavailableError);

    const bad = fakeClamd(() => 'INSTREAM size limit exceeded. ERROR');
    const port = await bad.start();
    const scanner = createClamdScanner({ host: '127.0.0.1', port });
    await expect(scanner.scan(Buffer.from('x'))).rejects.toBeInstanceOf(ScannerUnavailableError);
    await bad.stop();
  });
});
