import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { WebSocket, WebSocketServer } from "ws";

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 3000);
const PAGE_PATH = new URL("./main.html", import.meta.url);

// The game client already speaks its own session/matchmaking protocol.
// We forward its text and binary WebSocket messages unchanged to the game's
// existing relay instead of trying to reimplement that private protocol.
const UPSTREAM_RELAY = "wss://skate.aaddpp.lol/net";
const MAX_PAYLOAD = 4 * 1024 * 1024;
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;

const httpServer = createServer(async (request, response) => {
  const pathname = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`).pathname;

  if (request.method === "GET" && pathname === "/health") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ ok: true, relay: UPSTREAM_RELAY }));
    return;
  }

  if ((request.method === "GET" || request.method === "HEAD") &&
      (pathname === "/" || pathname === "/index.html")) {
    try {
      const html = await readFile(PAGE_PATH);
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store"
      });
      response.end(request.method === "HEAD" ? undefined : html);
    } catch (error) {
      console.error("Could not read main.html:", error);
      response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end("Could not load main.html. Make sure the repository files are present.");
    }
    return;
  }

  response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  response.end("Not found");
});

const clients = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_PAYLOAD
});

httpServer.on("upgrade", (request, clientSocket, head) => {
  let pathname;
  try {
    pathname = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`).pathname;
  } catch {
    clientSocket.destroy();
    return;
  }

  if (pathname !== "/net") {
    clientSocket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    clientSocket.destroy();
    return;
  }

  // Preserve the browser's real Origin. The upstream relay may reject a
  // Codespaces origin; this proxy deliberately does not impersonate another site.
  const upstream = new WebSocket(UPSTREAM_RELAY, {
    handshakeTimeout: 12_000,
    maxPayload: MAX_PAYLOAD,
    ...(request.headers.origin ? { headers: { Origin: request.headers.origin } } : {})
  });

  let upgraded = false;
  let client = null;

  const rejectUpgrade = (status, message) => {
    if (upgraded || clientSocket.destroyed) return;
    const body = String(message || "Upstream relay unavailable").replace(/[\r\n]/g, " ");
    clientSocket.end(
      `HTTP/1.1 ${status} Bad Gateway\r\n` +
      "Connection: close\r\n" +
      "Content-Type: text/plain; charset=utf-8\r\n" +
      `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
      body
    );
  };

  upstream.once("open", () => {
    if (clientSocket.destroyed) {
      upstream.close();
      return;
    }

    clients.handleUpgrade(request, clientSocket, head, (browserSocket) => {
      client = browserSocket;
      upgraded = true;

      console.log("Game client connected to the upstream relay.");

      browserSocket.on("message", (data, isBinary) => {
        if (upstream.readyState !== WebSocket.OPEN) return;
        if (upstream.bufferedAmount > MAX_BUFFERED_BYTES) {
          browserSocket.close(1013, "Relay is busy; reconnect in a moment.");
          upstream.close();
          return;
        }
        upstream.send(data, { binary: isBinary });
      });

      upstream.on("message", (data, isBinary) => {
        if (browserSocket.readyState !== WebSocket.OPEN) return;
        if (browserSocket.bufferedAmount > MAX_BUFFERED_BYTES) {
          browserSocket.close(1013, "Relay is busy; reconnect in a moment.");
          upstream.close();
          return;
        }
        browserSocket.send(data, { binary: isBinary });
      });

      browserSocket.on("close", () => {
        if (upstream.readyState === WebSocket.OPEN ||
            upstream.readyState === WebSocket.CONNECTING) {
          upstream.close();
        }
      });

      browserSocket.on("error", (error) => {
        console.error("Browser WebSocket error:", error.message);
        upstream.close();
      });

      upstream.on("close", (code) => {
        if (browserSocket.readyState === WebSocket.OPEN) {
          browserSocket.close(1012, `Upstream relay closed (${code}).`);
        }
      });
    });
  });

  upstream.on("unexpected-response", (_request, response) => {
    const reason = `Upstream relay rejected the connection (HTTP ${response.statusCode}).`;
    console.error(reason);
    response.resume();
    rejectUpgrade(502, reason);
  });

  upstream.on("error", (error) => {
    console.error("Could not connect to the upstream game relay:", error.message);
    rejectUpgrade(502, "Could not connect to the upstream game relay.");
    if (client && client.readyState === WebSocket.OPEN) {
      client.close(1011, "Upstream relay unavailable.");
    }
  });
});

httpServer.listen(PORT, HOST, () => {
  console.log(`SKATE-3 server listening on http://${HOST}:${PORT}`);
  console.log(`WebSocket relay: ${UPSTREAM_RELAY}`);
});
