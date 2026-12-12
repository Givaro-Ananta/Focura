import { createServer } from "node:http";
import next from "next";
import { clientConnection } from "../src/server/rate-limit.js";

const dev = process.argv.includes("--dev");
process.env.NODE_ENV ??= dev ? "development" : "production";
const hostname = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 3000);
const app = next({ dev, hostname, port });
await app.prepare();
const handle = app.getRequestHandler();

createServer((request, response) => {
  clientConnection.run(request.socket.remoteAddress, () => handle(request, response));
}).listen(port, hostname, () => console.log(`Focura siap di http://${hostname}:${port}`));
