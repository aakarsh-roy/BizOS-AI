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
| Publish the release tag: `git tag -a v1.0.0 -m "Release 1.0.0" && git push origin v1.0.0` on the latest `master` | The integration used for this work may only push branches | Yes |
| Delete merged branches on GitHub: `feat/backend-platform`, `feat/widget`, `chore/audit-and-plan`, `release/v1`, and every `feat/...` and `fix/...` branch | Same reason | Yes |
| Run the answer-quality suite once with your own AI key | The baseline used the same open model, run locally and compressed | Yes |
| Decide whether the repository stays public | It is public now, including `docs/internal` with the audit of the old version | Yes |
| Try the chat on a real iPhone and Android phone | Only engines and emulation were available | Yes |
| Choose a licence | The old README said MIT but there was no licence file. The line was removed. MIT would let anyone resell the code; without a licence nobody may reuse it | Yes |
