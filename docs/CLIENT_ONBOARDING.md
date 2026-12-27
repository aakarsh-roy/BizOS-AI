# Setting up a new client

For you, the seller. About 45 minutes for one client on their own server, of which 30 are waiting.

## Choose the shape

| | Own installation per client | One installation, many clients |
|---|---|---|
| Brand | Fully theirs, on their domain | Yours, their colours inside the chat |
| Good for | One-off sale, strict clients | Monthly subscriptions |
| Billing | `BILLING_PROVIDER=disabled`: everything included | Stripe or Razorpay |
| Sign-up page | Close it after creating the owner | Open |

## Ask the client for

- Domain for the dashboard, for example `chat.client.com`, and someone who can add an A record
- Logo (PNG or SVG address) and brand colour as a code such as `#1f4fa3`. Avoid orange and yellow: orange means "a person is waiting" in the dashboard
- Address of their website, plus files with prices and policies
- The ten questions customers ask most, with the right answers. This is your acceptance test
- Who answers when a visitor wants a person, opening hours, and a privacy policy link
- Who can edit their website

## Install and brand (own installation)

1. Follow [DEPLOYMENT.md](DEPLOYMENT.md) up to the health check.
2. Set the brand in `.env`, then run `docker compose --profile https up -d`:

```
BRAND_NAME=Client Name Chat
BRAND_LOGO_URL=https://client.com/logo.png
BRAND_COLOR=#1f4fa3
BRAND_SUPPORT_EMAIL=you@yourcompany.com
BRAND_POWERED_BY_TEXT=Powered by Your Company
BRAND_POWERED_BY_URL=https://yourcompany.com
SHOW_PRICING=false
```

3. Create the owner's account at `/register`, then close the page for strangers: `SIGNUP_ENABLED=false` and restart. People you invite can still join.
4. Replace the privacy and terms pages. They are marked as templates and need a lawyer: `frontend/app/(site)/privacy` and `terms`.

## Teach it (20 minutes, with the client watching)

1. Finish the guided setup with the client's website address.
2. Upload price lists and policies. Write answers for anything that is only in someone's head.
3. Under **Chatbot**: name, welcome message, four suggested questions, opening hours, who may see it (**Where it may appear**: the client's domain), and consent text if their lawyer wants it.
4. Ask the ten questions. For each wrong or missing answer, correct the source or write the answer. Do not go live below nine out of ten.
5. Ask three things it cannot know. It must say so.

## Go live

1. Put the one-line code from **Install** before `</body>` on every page, or use the platform steps shown there.
2. Check **Install**: it says *Your chatbot is live* once the chat was seen on the site.
3. On a phone, ask a question, then ask for a person. Answer from the inbox together with the client's team.
4. Invite the team, set the notification addresses, and turn on nightly backups.
5. Leave them [USER_GUIDE.md](USER_GUIDE.md).

## After one week

Open **Unanswered questions** together and add the top five answers. Show **Analytics**. This is the best moment to talk about a maintenance contract.

## Do not promise

- That it is never wrong. It checks prices and contact details against the client's content, but it can still misread a sentence.
- Security certificates, two-factor sign-in, or a WhatsApp bot. The chat can offer a WhatsApp *link*.
- Exact running costs before you have a month of real usage.
