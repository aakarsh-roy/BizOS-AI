# Ten-minute demo

## Before (10 minutes, not in front of the client)

- Start the app with an AI key set, and seed the demo: `docker compose exec api python -m app.demo.seed --reset --password YOUR-PASSWORD`. Without a key the chat quotes passages instead of writing replies, and the dashboard says so.
- Two windows side by side: the shop at `/demo-store` in a private window, and the dashboard signed in as `demo@example.com`, on **Overview**.
- Ask the chat one question, so that everything is warm.
- Say early that the shop is fictional and that its past chats are sample data.

## 0:00 The problem (1 minute)

"A customer looks at your site at ten in the evening and wants to know one thing. How many of those do you lose? This answers them, from your own pages, and calls you when it should."

## 1:00 The visitor (3 minutes, shop window)

| Ask | Point out |
|---|---|
| "What does a basic service cost?" | The answer, and the number: press it to see the page it came from |
| "And how long does it take?" | It remembers what you were talking about |
| "Dukaan kab khulti hai?" | Customers write the way they speak |
| "Do you sell adult tricycles?" | **The most important answer of the demo.** It says it does not know and offers to pass it on. It does not make something up |
| "I want to buy 12 bikes for my office" then a name and email | It takes the order enquiry like a good assistant |

Let the client ask something of their own. An honest "I don't know" is a good result: explain why.

## 4:00 The handoff (2 minutes, both windows)

1. In the shop: "I want to talk to a person."
2. In the dashboard an orange alert appears within 15 seconds. Press **Open chat**, then **Take over**, and write one line.
3. Show it arriving in the shop window, with a name.
4. Press **Hand back to the chatbot**.

"Your people only handle the chats that need them, and they see everything that was said."

## 6:00 It gets better every week (2 minutes)

1. **Knowledge, Unanswered questions:** the tricycle question is on the list. Press *Add an answer*, write "No, but we can order one within ten days." and press *Add answer*.
2. Wait a few seconds, ask again in the shop, get the new answer.

"No developer, no waiting."

## 8:00 The numbers (1 minute)

**Analytics:** solved by the chatbot, busy hours, most asked questions. **Leads:** the enquiry from two minutes ago, with its chat.

## 9:00 Their own (1 minute)

"Give me your website address." Create a workspace with it and let it read while you agree on the next step. If their site is built so that only a browser can show it, the import says so: upload a file instead.

## Likely questions

- **What if it is wrong?** Every answer shows its source. Prices, phone numbers and links that are not in your content are held back. It can still misread something, so we test with your ten most common questions before going live.
- **Where is our data?** On the server we install for you. The question and the matching passages go to the AI provider to write the answer.
- **How long does it take?** One line on your website. Usually live the same day.
- **WhatsApp?** Today the chat can offer a WhatsApp link. A WhatsApp bot is not included.
