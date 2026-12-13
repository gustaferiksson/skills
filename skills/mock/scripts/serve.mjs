#!/usr/bin/env node
import { execFile } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { readdir, readFile, stat } from "node:fs/promises"
import { createServer } from "node:http"
import { basename, extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

const USAGE = "usage: serve.mjs <page.html | directory> [--timeout 2h] [--no-open] | serve.mjs --listen [--port 49290] [--timeout 2h]"
const MAX_BODY_BYTES = 64 * 1024
const UNIT_MS = { s: 1000, m: 60_000, h: 3_600_000 }
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" }

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    timeout: { type: "string", default: "2h" },
    "no-open": { type: "boolean", default: false },
    listen: { type: "boolean", default: false },
    port: { type: "string", default: "49290" },
  },
})

const timeoutMatch = /^(\d+)([smh])$/.exec(values.timeout)
const expectedPositionals = values.listen ? 0 : 1
if (positionals.length !== expectedPositionals || timeoutMatch == null || !/^\d+$/.test(values.port)) {
  console.error(USAGE)
  process.exit(64)
}

const file = values.listen ? undefined : resolve(positionals[0])
const info = file && await stat(file).catch(() => {
  console.error(`Cannot read ${file}`)
  process.exit(66)
})
const isDirectory = info ? info.isDirectory() : false

const token = randomBytes(32).toString("hex")
const pagePath = `/${token}/`
const submitPath = values.listen ? "/submit" : `/${token}/submit`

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

const handleSubmit = async (req, res) => {
  if (values.listen && (req.headers.origin != null || !String(req.headers["content-type"]).startsWith("application/json"))) {
    res.writeHead(403).end("Only same-machine JSON posts are accepted")
    return
  }

  if (Number(req.headers["content-length"] ?? 0) > MAX_BODY_BYTES) {
    res.writeHead(413).end("Too large")
    return
  }

  const body = await readBody(req)
  if (body == null) {
    res.writeHead(413, { connection: "close" }).end("Too large")
    return
  }

  const parsed = (() => {
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body))
    } catch {
      return null
    }
  })()
  if (typeof parsed?.text !== "string" || parsed.text.trim() === "") {
    res.writeHead(400).end("Expected JSON with a non-empty text field")
    return
  }

  clearTimeout(timer)
  process.stdout.write(`=== ANSWERS BEGIN ===\n${parsed.text.trim()}\n=== ANSWERS END ===\n`)
  res.writeHead(200, { "content-type": "text/plain", connection: "close" }).end("OK", () => {
    server.close()
    server.closeAllConnections()
  })
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://127.0.0.1")

  if (values.listen && !(req.method === "POST" && pathname === submitPath)) {
    res.writeHead(404).end()
    return
  }

  if (req.method === "GET" && pathname === `/${token}`) {
    res.writeHead(302, { location: pagePath }).end()
    return
  }

  if (req.method === "GET" && isDirectory && pathname === pagePath) {
    const pages = (await readdir(file)).filter((name) => name.endsWith(".html")).sort()
    const links = pages.map((name) => `<li><a href="${encodeURIComponent(name)}">${name}</a></li>`).join("")
    res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" }).end(`<!doctype html><ul style="font:16px system-ui;line-height:2">${links}</ul>`)
    return
  }

  const assetName = decodeURIComponent(pathname.slice(pagePath.length))
  if (req.method === "GET" && isDirectory && pathname.startsWith(pagePath) && assetName === basename(assetName) && TYPES[extname(assetName)] != null) {
    const assetPath = join(file, assetName)
    const asset = await readFile(assetPath).catch(() => null)
    if (asset == null) {
      res.writeHead(404).end()
      return
    }
    const { mtime } = await stat(assetPath)
    res.writeHead(200, { "content-type": TYPES[extname(assetName)], "cache-control": "no-store", "last-modified": mtime.toUTCString() }).end(asset)
    return
  }

  if (req.method === "GET" && pathname === pagePath) {
    const html = await readFile(file).catch(() => null)
    if (html == null) {
      res.writeHead(500).end(`Cannot read ${file}`)
      return
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(html)
    return
  }

  if (req.method === "POST" && pathname === submitPath) {
    await handleSubmit(req, res)
    return
  }

  res.writeHead(404).end()
})

const listen = (port) => new Promise((done, fail) => {
  server.once("error", fail)
  server.listen(port, "127.0.0.1", () => {
    server.off("error", fail)
    done()
  })
})

const timer = setTimeout(() => {
  console.error(`No answers within ${values.timeout}; stopped serving ${file ?? "the listener"}`)
  process.exit(2)
}, Number(timeoutMatch[1]) * UNIT_MS[timeoutMatch[2]])

const stablePort = file == null ? 0 : 40000 + (createHash("sha256").update(file).digest().readUInt16BE(0) % 10000)
if (values.listen) {
  await listen(Number(values.port)).catch((error) => {
    console.error(`Cannot listen on 127.0.0.1:${values.port}: ${error.message}`)
    process.exit(1)
  })
  console.log(`Listening for comments on http://127.0.0.1:${values.port}${submitPath}`)
} else {
  await listen(stablePort).catch(() => listen(0))
}

const url = `http://127.0.0.1:${server.address().port}${pagePath}`

if (!values.listen) console.log(`Waiting for answers at ${url}`)
if (!values.listen && !values["no-open"]) {
  execFile("open", [url], (error) => {
    if (error != null) console.error(`Could not open a browser; visit ${url}`)
  })
}
