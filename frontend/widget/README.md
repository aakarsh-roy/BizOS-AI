# Website chat widget

One script that shows a shop's chatbot on any website. No dependencies, no requests to other companies, and nothing from it touches the styles of the page.

```html
<script src="https://APP/widget.js" data-bot="PUBLIC_ID" async></script>
```

| Attribute | Meaning |
|---|---|
| `data-bot` | The chatbot's public ID. `data-chatbot-id` also works. |
| `data-api` | API address. Default: the script's origin plus `/api`. |
| `data-lang` | `en` or `hi`. Default: the page language, then the browser language. |

## Commands (from `frontend/`)

- `npm run build:widget` writes `public/widget.js` and `public/widget-hi.js`. It fails when `widget.js` is over 20 KB gzipped. `npm run dev` and `npm run build` run it first. The output is not committed.
- `npm run test:widget` runs the unit tests.

Hindi texts are a separate file that only Hindi visitors download, so both files must be served from the same folder. If it cannot load, the widget is in English. To add a language: add `src/lang/xx.ts`, an entry point in `build.mjs`, and the code in `pickLanguage`.

## `window.BizChat`

| Member | Use |
|---|---|
| `open()`, `close()`, `toggle()` | `open()` may be called before the chatbot has loaded. |
| `destroy()` | Removes the widget. Adding the script again starts it again. |
| `active` | `true` while a chatbot runs on the page. |
| `onEvent = (name, data) => {}` | Set by the page. Names: `ready`, `open`, `close`, `message_sent`, `message_received`, `ticket_created`, `lead_saved`, `handoff_requested`, `contact_sent`. Message text is never included. To hear `ready`, set `window.BizChat = { onEvent }` before the script. |
| `preview(container, config)` | See below. |

## Preview for the dashboard

Load `/widget.js` without `data-bot`, then:

```js
const preview = window.BizChat.preview(container, config);
preview.update(nextConfig); // Repaints and keeps the conversation
preview.open();
preview.close(); // Shows the launcher and the greeting
preview.destroy();
```

- `config` has the shape of `config` in `POST /widget/session`. Every field is optional. `update` replaces the whole config, so pass all of it.
- From a `Chatbot` object, pass it as is and add `handoff: chatbot.actions.handoff`, and `powered_by` when `show_powered_by` is on.
- The preview fills its container, so give the container a height (about 620px).
- It makes no API requests, stores nothing and does not take focus. Messages get a sample reply. Texts are in English.

## How it behaves

- The session is requested when the page is idle; the launcher appears when it arrives. Setup mistakes (unknown chatbot, website not allowed) show nothing to visitors and a warning in the console.
- The visitor's resume token is stored only once they open the chat. The page address is sent without its query string.
- A dropped answer is first looked up with `GET /widget/messages`, then requested once more with the same `client_id`, then offered as "Try again".
- While a person is handling the chat it asks for news every 2.5 seconds, every 15 seconds when the panel is closed, and never in a hidden tab.
- Model text becomes DOM nodes through `src/markdown.ts`. No HTML is ever parsed.

## Trying it in a browser

```sh
npm run build:widget
node widget/dev/mock-server.mjs     # pages on 4100, API on 4101
node widget/dev/drive.mjs /tmp/shots  # needs Playwright, saves screenshots
```

Pages: `/plain.html`, `/hostile-css.html`, `/react.html`, `/csp.html`, `/preview.html`. On the plain page, `?bot=` picks a variation (`dark`, `left`, `yellow`, `consent`, `away`, `bare` and more; join them with `%2B`) and `?lang=hi` the language. Words in a message choose what the mock does: `slow`, `drop`, `drop lost`, `fail`, `rate`, `limit`, `person`, `ticket`, `attack`.
