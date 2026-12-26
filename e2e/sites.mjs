// Stands in for the outside world: a customer's website to import, and pages that embed the widget.
import { createServer } from "node:http";
import { buildSync } from "esbuild";

const APP = process.env.APP_URL ?? "http://localhost:3200";
const PORT = Number(process.env.SITES_PORT ?? 8300);

const reactApp = buildSync({
  bundle: true, write: false, minify: true, define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    resolveDir: import.meta.dirname, loader: "jsx", contents: `
      import * as React from "react"; import { createRoot } from "react-dom/client";
      const q = new URLSearchParams(location.search);
      function Chat() { React.useEffect(() => { const s = document.createElement("script"); s.src = "${APP}/widget.js"; s.async = true; s.dataset.bot = q.get("bot"); document.body.append(s); }, []); return null; }
      function App() { const [n, setN] = React.useState(0); return <main><h1>React shop</h1><button onClick={() => setN(n + 1)}>Cart {n}</button><Chat /></main>; }
      createRoot(document.getElementById("root")).render(<React.StrictMode><App /></React.StrictMode>);`,
  },
}).outputFiles[0].text;

const page = (title, body, head = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>${head}</head><body>${body}</body></html>`;
const snippet = (bot) => `<script src="${APP}/widget.js" data-bot="${bot}" async></script>`;

const HOSTILE = `<style>html{font-size:40px!important}*{all:unset!important}*{color:red!important;text-transform:uppercase!important;letter-spacing:6px!important}
head,style,script,title{display:none!important}html,body,h1,p{display:block!important}button,svg,textarea,input,form{display:none!important}
div{opacity:.3!important;transform:rotate(3deg)!important;z-index:-1!important}div:empty{display:none!important}body>div{visibility:hidden!important;width:10px!important}</style>`;

const routes = {
  "/shop": () => page("Neel Pottery", `<main><h1>Neel Pottery</h1><p>Blue pottery made by hand in Jaipur.</p><a href="/shop/classes">Classes</a> <a href="/shop/shipping">Shipping</a></main>`),
  "/shop/classes": () => page("Classes", `<main><h1>Classes</h1><h2>Wheel throwing</h2><p>A wheel throwing class costs ₹1,450 and lasts three hours. Clay and glaze are included.</p></main>`),
  "/shop/shipping": () => page("Shipping", `<main><h1>Shipping</h1><p>We ship pottery across India within 6 working days. Shipping is free above ₹2,500.</p></main>`),
  "/robots.txt": () => "User-agent: *\nAllow: /\n",
  "/plain": (bot) => page("Plain page", `<h1>Plain page</h1><p id="copy">Welcome</p><button id="own">Own button</button>${snippet(bot)}`, "<style>body{font:18px Georgia;margin:40px}</style>"),
  "/hostile": (bot) => page("Hostile styles", `<h1>Hostile styles</h1><p>Text</p>${snippet(bot)}`, HOSTILE),
  "/react": () => page("React app", `<div id="root"></div><script src="/react-app.js"></script>`),
};

createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/react-app.js") return res.writeHead(200, { "Content-Type": "text/javascript" }).end(reactApp);
  const route = routes[url.pathname];
  if (!route) return res.writeHead(404).end("Not found");
  res.writeHead(200, { "Content-Type": url.pathname.endsWith(".txt") ? "text/plain" : "text/html; charset=utf-8" }).end(route(url.searchParams.get("bot") ?? ""));
}).listen(PORT, () => console.log(`sites on ${PORT}`));
