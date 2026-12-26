# Needs the owner

| Item | Why | Works without it? |
|---|---|---|
| Groq (or other OpenAI-compatible) API key | Natural-language answers | Yes, with the built-in basic answers |
| Gemini API key (optional) | Hosted embeddings | Yes, with the local embedding model |
| SMTP account | Real emails | Yes, emails are stored in the outbox |
| Stripe and Razorpay test keys | Real test-mode checkout | Yes, with the built-in test checkout |
| Lawyer review of privacy and terms templates | Legal text | Pages are marked as templates |
| Edit the description of pull request 1 on GitHub | The GitHub integration used for this work appends its own attribution footer to every pull request description, and editing it through the same integration adds it again. Delete the last lines by hand | Yes. No further pull requests were opened for this reason; branches were reviewed and merged with git |
| Rename the default branch to `main` (optional) | The repository uses `master`; the brief says `main` | Yes |
