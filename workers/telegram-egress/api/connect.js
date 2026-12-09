import { timingSafeEqual } from "node:crypto";
import { connect } from "node:net";
import { once } from "node:events";
import { pipeline } from "node:stream/promises";
import WebSocket, { createWebSocketStream } from "ws";

// Both peers are fixed. TLS to the Worker starts and ends outside this process.
const callback = "wss://www.startdota.ru/api/telegram-egress/socket";
const worker = "startplus-tg-proxy.startdota-startplus.workers.dev";

export default async function handle(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.EGRESS_CONNECT_KEY;
  const expected = Buffer.from("Bearer " + secret);
  const actual = Buffer.from(req.headers.authorization || "");
  const ticket = req.headers["x-connection-ticket"];
  if (req.method !== "POST" || !secret || actual.length !== expected.length ||
      !timingSafeEqual(expected, actual) || typeof ticket !== "string" ||
      !/^[a-f0-9]{64}$/.test(ticket)) {
    return res.status(403).end();
  }
  const socket = new WebSocket(callback, {
    headers: { "X-Connection-Ticket": ticket },
    handshakeTimeout: 8000, perMessageDeflate: false,
  });
  const stream = createWebSocketStream(socket);
  stream.on("error", () => socket.terminate());
  let upstream;
  const deadline = setTimeout(() => { socket.terminate(); upstream?.destroy(); }, 75000);
  try {
    await once(socket, "open");
    upstream = connect(443, worker);
    await Promise.all([pipeline(stream, upstream), pipeline(upstream, stream)]);
    res.status(204).end();
  } catch {
    res.status(502).end();
  } finally {
    clearTimeout(deadline);
    upstream?.destroy();
    socket.terminate();
  }
}
