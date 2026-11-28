import http from "node:http";
import handler from "../../api/[action].js";

const server = http.createServer(async (req, res) => {
  if (process.argv.includes("--rewrite")) {
    const action = req.url.split("/").pop();
    req.url = "/api/[action]?action=" + encodeURIComponent(action);
    if (req.method === "POST") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      req.body = JSON.parse(Buffer.concat(chunks).toString());
    }
  }
  await handler(req, res);
});
server.listen(0, "127.0.0.1", () => process.send(server.address().port));
