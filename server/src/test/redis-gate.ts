import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';

export type RedisGate = {
  url: string;
  open(): Promise<void>;
  dropNextRequest(): void;
  stopAnswering(): void;
  close(): Promise<void>;
};

const listening = (server: Server, port: number) =>
  new Promise<number>((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });

const closed = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()));

async function freePort(): Promise<number> {
  const probe = createServer();
  const port = await listening(probe, 0);
  await closed(probe);
  return port;
}

export async function redisGate(target = process.env.REDIS_URL as string): Promise<RedisGate> {
  const redis = new URL(target);
  const gate = new URL(target);
  gate.hostname = '127.0.0.1';
  gate.port = String(await freePort());

  const sockets = new Set<Socket>();
  let server: Server | null = null;
  let requestsToDrop = 0;
  let answering = true;

  const keep = (socket: Socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.on('close', () => sockets.delete(socket));
    return socket;
  };

  const relay = (client: Socket) => {
    const upstream = keep(connect(Number(redis.port || 6379), redis.hostname));
    keep(client);
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
    upstream.on('data', (chunk) => client.write(chunk));
    client.on('data', (chunk) => {
      if (requestsToDrop > 0) {
        requestsToDrop -= 1;
        client.destroy();
      } else if (answering) {
        upstream.write(chunk);
      }
    });
  };

  return {
    url: gate.toString(),
    open: async () => {
      answering = true;
      server = createServer(relay);
      await listening(server, Number(gate.port));
    },
    dropNextRequest: () => {
      requestsToDrop += 1;
    },
    stopAnswering: () => {
      answering = false;
    },
    close: async () => {
      const stopping = server ? closed(server) : Promise.resolve();
      server = null;
      for (const socket of sockets) socket.destroy();
      await stopping;
    },
  };
}
