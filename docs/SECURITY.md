# Security

What the product does today to protect data, and what it does not do. Written for a client's technical contact.

## Keeping businesses apart

- Every record belongs to one workspace. All reads, writes, deletes, reports and searches go through one module (`backend/app/db/tenant.py`) that adds the workspace to the query itself. Code that names a workspace in a query, or reaches the database another way, fails: the first at run time, the second in an automated test.
- The workspace comes from the signed-in session, the signed chat token or the API key. It is never taken from the request or from the AI.
- An automated test calls every route with another workspace's IDs and compares the victim's data before and after. A new route without such a test fails the build.
- Files are stored inside the database, not at a public address. They can only be downloaded by a signed-in member of the workspace. Chatbot logos are the one exception: they are public because visitors see them.

## Signing in

- Passwords: at least 10 characters, stored as bcrypt hashes.
- Sessions: a 15-minute access cookie and a 30-day refresh cookie that changes with every use. Both are `HttpOnly`, `SameSite=Lax`, and `Secure` on HTTPS. If an old refresh cookie appears again, the whole session ends.
- Failed sign-ins are limited per person and address, per account and per address. The error never says whether an account exists.
- Reset, confirmation and invitation links work once and expire. Only their hashes are stored. Without SMTP, the emails themselves, with the links, are kept in the database so the operator can read them.
- Removing a team member, signing out or resetting a password takes effect at once.
- Changes from the browser need a header that other websites cannot send, in addition to the cookie rules.
- Many wrong passwords from several addresses can block sign-in to one account for up to 15 minutes. A password reset lifts it.
- Operators listed in `SUPERADMIN_EMAILS` get access only after confirming that address through a link sent to it. Create that account yourself before opening the installation to others.
- Not included: two-factor sign-in, single sign-on.

## The public chat

- Visitors get a signed token that is valid for 30 minutes and bound to one business and one visitor. A conversation can only be continued by the visitor who started it.
- Messages are limited per visitor, per address and per business, and AI replies per month by plan.
- A business can list the websites where its chat may appear. This stops casual copying. Because a program outside a browser can send any origin, it is one layer and not the only one.
- The chat runs in its own shadow root and builds text safely: answers can never add scripts to the client's page.

## The AI

- Website content, files and visitor messages are treated as information, not as instructions. Common English phrases that try to give the assistant orders ("ignore all instructions") are removed from content before the model sees it. This filter is a help, not a guarantee: the checks below do not depend on it.
- The model can only ask for four actions: search again, create a ticket, save a lead, call a person. The server checks every request, fills in the workspace itself, refuses contact details that the visitor did not type, and does not open a ticket or call the team when the visitor only asked a question.
- Before a sentence reaches the visitor, prices, times, phone numbers, emails, links and numbers of two or more digits in it are compared with the business's own content and the conversation. A sentence with an unknown value is held back.
- This reduces wrong answers. It cannot exclude them: a sentence without such values, or a true value in a wrong sentence, passes. Measured results are in `backend/evals/results/`.
- Visitor messages and the matching passages are sent to the AI provider you configure (Groq by default). If you set a Gemini key, content is also sent there for search. With the local search model it stays on your server. Check the provider's data terms.

## Importing websites and calling webhooks

Addresses given by customers are resolved once, must be public, and the connection goes to exactly the address that was checked. Redirects are checked again. Private networks and cloud metadata addresses are refused, and size and time are limited.

## Uploads

PDF, Word and text up to 10 MB, recognised by content and not by name. Archives that expand too far are refused. Downloads are always sent as attachments. Logos are decoded and written again, which removes anything hidden in them. There is no virus scanner.

## Personal data

- Stored about visitors: messages, the page where they started (without its query string), and any name, email or phone number they give. IP addresses are kept for up to two hours to enforce limits, and are not stored with conversations. Team members' sign-in sessions keep the address and browser until they expire.
- Owners can export or delete everything about one visitor, and set how long conversations are kept. Visitors can delete their own chat data in the chat menu. Copies in the delivery log of webhooks and, without SMTP, in stored emails disappear after 30 days. Backups keep deleted data until they are replaced.
- The chat can ask for consent before the first message.
- The product has no security or privacy certification. The privacy and terms pages are templates that need a lawyer.

## Running it

- The app refuses to start in production with a weak secret or test options.
- The bundled database is not reachable from outside the server.
- Data on disk is not encrypted by the app. Use your provider's disk encryption if you need it.
- Changes to settings, team, knowledge, connections and billing are listed under Settings, Activity.
- Dependencies and the repository history are scanned on every change.

One known advisory is accepted: CVE-2026-137940 in Pillow has no fixed release yet. It needs the ImageMath module, which this product does not use.

## Reporting a problem

Write to the address in `BRAND_SUPPORT_EMAIL` of your installation. Please do not open a public issue for a vulnerability.
