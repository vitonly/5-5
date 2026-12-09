import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import https from "node:https";
import tls from "node:tls";
import { WebSocketServer, createWebSocketStream } from "ws";

const worker = "startplus-tg-proxy.startdota-startplus.workers.dev";
const endpoint = "https://startdota-tg-egress.vercel.app/api/connect";
const key = process.env.EGRESS_CONNECT_KEY;
if (!key) throw Error("EGRESS_CONNECT_KEY is required");
const waiting = new Map();
const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false });

function openStream() {
  const ticket = randomBytes(32).toString("hex");
  return new Promise((resolve, reject) => {
    const fail = () => {
      if (waiting.delete(ticket)) reject(Error("Relay unavailable"));
    };
    const timer = setTimeout(fail, 10000);
    waiting.set(ticket, socket => {
      clearTimeout(timer);
      waiting.delete(ticket);
      resolve(createWebSocketStream(socket));
    });
    fetch(endpoint, { method: "POST", redirect: "error", headers: {
      authorization: "Bearer " + key, "x-connection-ticket": ticket,
    }, signal: AbortSignal.timeout(85000) }).then(r => {
      if (!r.ok) fail();
    }, fail);
  });
}

const server = createServer(async (req, res) => {
  if (!["GET", "POST"].includes(req.method) ||
      !/^\/bot[0-9]+:[A-Za-z0-9_-]+\/[A-Za-z]+(?:\?[^#]*)?$/.test(req.url)) {
    res.writeHead(404).end();
    return;
  }
  let stream;
  try {
    stream = await openStream();
    if (res.destroyed) { stream.destroy(); return; }
    // Supply a new TLS socket per request. Certificate verification uses the
    // actual Worker hostname, never the loopback adapter or Vercel.
    const agent = new https.Agent();
    agent.createConnection = () => tls.connect({ socket: stream, servername: worker,
      rejectUnauthorized: true, minVersion: "TLSv1.2" });
    const headers = {};
    for (const name of ["content-type", "content-length", "x-telegram-proxy-secret"]) {
      if (req.headers[name]) headers[name] = req.headers[name];
    }
    const upstream = https.request({ hostname: worker, path: req.url,
      method: req.method, headers, agent, signal: AbortSignal.timeout(65000) }, reply => {
      res.writeHead(reply.statusCode, { "content-type": reply.headers["content-type"] || "application/json",
        "cache-control": "no-store" });
      reply.on("error", () => res.destroy());
      reply.pipe(res);
    });
    res.on("close", () => { upstream.destroy(); agent.destroy(); stream.destroy(); });
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  } catch {
    stream?.destroy();
    res.writeHead(502).end();
  }
});
server.on("upgrade", (req, socket, head) => {
  const accept = waiting.get(req.headers["x-connection-ticket"]);
  if (req.url !== "/api/telegram-egress/socket" || !accept) { socket.destroy(); return; }
  sockets.handleUpgrade(req, socket, head, accept);
});
server.listen(19472, "127.0.0.1");
