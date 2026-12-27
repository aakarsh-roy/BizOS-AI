# Final report, 27 December 2026

## 1. Needs your action, most urgent first

1. **Put in an AI key and test with it.** Set `LLM_API_KEY` in `.env`. Without it the chat only quotes passages. Then run the answer-quality suite once on a development machine: `make eval`.
2. **Edit pull request 1 by hand.** The GitHub integration appended its own attribution footer to the description. Trying to remove it added a second one. Everything after that was merged with git, without pull requests.
3. **Decide about the public repository.** It is public, including `docs/internal` with the audit of the old version.
4. **Publish the tag and tidy branches** (the integration may only push branches):
   `git checkout master && git pull && git tag -a v1.0.0 -m "Release 1.0.0" && git push origin v1.0.0`
5. **Choose a licence.** The old README said MIT without a licence file. The line is gone.
6. **Legal review** of the privacy and terms pages. They are marked as templates.
7. Accounts when you need them: SMTP, Stripe or Razorpay in test mode.
8. **If the beta was ever online:** its uploaded files are at public Cloudinary addresses. Delete them there. Rotate its `JWT_SECRET_KEY` if the default was used. No secret was found in the repository or its history.

## 2. What was built

See `CHANGELOG.md`. Merge commits on `master`:

- [`dec9e65`](https://github.com/aakarsh-roy/BizOS-AI/commit/dec9e65c7222ba911b676d3c29d30bea8a5467d5) merge: safer answers, tested on a second business
- [`b61bfaf`](https://github.com/aakarsh-roy/BizOS-AI/commit/b61bfaffe9f74ea0e7af7e498bb1f5e2a6710908) merge: weekly summary email
- [`41b899d`](https://github.com/aakarsh-roy/BizOS-AI/commit/41b899deec5a53c4b55d6484e08b3c97ec05b8e3) merge: hours past midnight, ended payments, unsaved answers
- [`2818d73`](https://github.com/aakarsh-roy/BizOS-AI/commit/2818d73148a79f61e51523a78ccd6621d3e1e462) merge: no unrequested tickets or handoffs
- [`955876c`](https://github.com/aakarsh-roy/BizOS-AI/commit/955876c6b2e8a0248d2baf2c19eb45ede8b61c38) merge: product review fixes and waiting chats first
- [`520208c`](https://github.com/aakarsh-roy/BizOS-AI/commit/520208c0c1b9175098471bd00a79c08e6d1f3a86) merge: live takeover, more browsers, plan downgrade
- [`d305c1f`](https://github.com/aakarsh-roy/BizOS-AI/commit/d305c1f40a1037d60055829b3b442a2c35bf555f) merge: release 1.0.0
- [`c8390b9`](https://github.com/aakarsh-roy/BizOS-AI/commit/c8390b9b458dd3368d06701d524d8aa1af97fa1e) merge: independent backend review fixes
- [`d2ccde0`](https://github.com/aakarsh-roy/BizOS-AI/commit/d2ccde0673f55c899a9f924c11e708f12efe354d) merge: knowledge, chatbot, install, settings and operator panel
- [`f224342`](https://github.com/aakarsh-roy/BizOS-AI/commit/f224342c54c437dec15a5dae53c3eacfbfb7933e) merge: inbox, leads, tickets, overview and analytics
- [`6f2eed6`](https://github.com/aakarsh-roy/BizOS-AI/commit/6f2eed6912f96de73fb583213b4c0c1f1bdc3ea4) merge: design system, public site and onboarding
- [`913b9c4`](https://github.com/aakarsh-roy/BizOS-AI/commit/913b9c41458305788f302695778535687869fa47) merge: chat widget
- [`51af467`](https://github.com/aakarsh-roy/BizOS-AI/commit/51af4674769a576be2bff81bfd50ba20652e4551) merge: backend platform

## 3. Definition of done

| Item | Result | Evidence |
|---|---|---|
| Fresh clone to running, seeded app in under 10 minutes | Done: about 95 seconds with base images present | Clone, `init-env.sh`, `docker compose up --build`, seed, 6 pages answered 200 |
| Lint, types, unit, integration, E2E, build, locally and in CI | Done | 431 backend, 70 frontend, 38 widget, 14 E2E (38 with all browsers in CI) |
| E2E of the full journey | Done | `e2e/tests/journey.spec.mjs`, 16 seconds |
| Isolation tests on every endpoint | Done | `backend/tests/test_isolation.py`. A route without an entry fails. Removing the filter on purpose failed 36 tests |
| No high or critical vulnerabilities, no secrets | Done, one accepted | npm: 0. Python: 1 without a fix, in an unused module. gitleaks: none |
| Evals | Done with the default model run locally | Final code: 93.2% answered with the right source, 100% declined, 0 leaks, 0 unauthorized actions. See `backend/evals/README.md` |
| Lighthouse 90+ | Done | Desktop 100 in all. Mobile performance 95 to 98 in five runs, others 100 |
| No serious accessibility violation in the dashboard | Done | axe on 23 pages, light and dark, 360 and 1440 px |
| Load test at 50 conversations | Done | 0 failures of 250, `docs/LOAD_TEST.md` |
| Logs, health, error tracking, graceful shutdown | Done | Tested, and seen in container logs |
| Containers, environment file, validation, CI | Done | CI starts the containers on every push |
| No dead links, placeholders, console errors | Done | 32 pages crawled: 0 dead, 0 errors |
| No AI attribution | Done for commits and files. **Not for pull request 1** | See 1.2 |
| All P0 and P1 | Done, with the limits in 4 | |

## 4. Not done, or weak

- **Not tested against live services:** hosted Groq and Gemini, Stripe, Razorpay, Atlas Vector Search, a real SMTP provider, real phones, a real screen reader.
- The model can misapply a rule or leave out a detail. On a business it was not tuned on it answered 12 of 13 questions right.
- The fact check compares prices, numbers of two or more digits, times and contact details. A wrong sentence without them can pass.
- P2 not built: WhatsApp bot (only a link), dashboard in other languages, greeting rules beyond a delay.
- No two-factor sign-in or single sign-on.
- Opening hours: one span a day.
- Text typed in a form is lost if the session ends before saving.
- Install steps for WordPress, Shopify, Wix and Webflow were written from memory and not tried.
- Prices on the public page are proposals.

## 5. Run the demo

```bash
./scripts/init-env.sh && docker compose up -d --build
docker compose exec api python -m app.demo.seed --reset --password demo-password-1
```

Sign in at http://localhost:3000/login with `demo@example.com`. The shop is at http://localhost:3000/demo-store. Follow `docs/DEMO_SCRIPT.md`.

## 6. The next five

1. **WhatsApp channel.** Indian shops live there, and the inbox and engine are ready for a second channel.
2. **Two-factor sign-in.** The first question of any larger client.
3. **Suggested answers for agents** in the inbox, from the same knowledge. Cheap to add, saves time daily.
4. **Split opening hours and holidays**, for clinics and shops that close at midday.
5. **Dashboard in Hindi**, then other languages. The widget already has the pattern.
