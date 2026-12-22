import { createServer } from "node:http";

/** A stand-in AI API. `routes` maps a path to { type, chunks, headers, status }. */
export async function fakeUpstream(t, routes) {
  const seen = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    seen.push({ method: request.method, url: request.url, headers: request.headers, body });
    const route = routes[request.url.split("?")[0]] ?? { status: 404, type: "application/json", chunks: ["{}"] };
    response.writeHead(route.status ?? 200, { "content-type": route.type, ...route.headers });
    for (const chunk of route.chunks) {
      response.write(chunk);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    if (route.hang) return;
    response.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { host: `127.0.0.1:${server.address().port}`, seen };
}
