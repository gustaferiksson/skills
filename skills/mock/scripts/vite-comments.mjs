import { readFile } from "node:fs/promises"
import { request } from "node:http"

const MAX_BODY_BYTES = 64 * 1024
const commentsJs = new URL("./comments.js", import.meta.url)

const readBody = async (req) => {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

const forward = (body, port) =>
  new Promise((done) => {
    const upstream = request(
      { host: "127.0.0.1", port, path: "/submit", method: "POST", headers: { "content-type": "application/json", "content-length": body.length } },
      (res) => {
        const chunks = []
        res.on("data", (chunk) => chunks.push(chunk))
        res.on("end", () => done({ status: res.statusCode ?? 502, text: Buffer.concat(chunks).toString() }))
      },
    )
    upstream.on("error", () => done(null))
    upstream.end(body)
  })

export default function commentsPlugin() {
  const port = Number(process.env.DEV_COMMENTS_PORT ?? 49290)

  return {
    name: "dev-comments",
    apply: "serve",
    transformIndexHtml: () => [{ tag: "script", attrs: { src: "/__comments/comments.js", "data-app": true }, injectTo: "body" }],
    configureServer(server) {
      server.middlewares.use("/__comments", async (req, res, next) => {
        if (req.method === "GET" && req.url === "/comments.js") {
          const script = await readFile(commentsJs)
          res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(script)
          return
        }

        if (req.method !== "POST" || req.url !== "/submit") return next()

        const body = await readBody(req)
        if (body == null) {
          res.writeHead(413).end("Too large")
          return
        }

        const result = await forward(body, port)
        if (result == null) {
          res.writeHead(503, { "content-type": "text/plain" }).end(`No comment listener on port ${port}. Start it with: node scripts/serve.mjs --listen`)
          return
        }
        res.writeHead(result.status, { "content-type": "text/plain" }).end(result.text)
      })
    },
  }
}
