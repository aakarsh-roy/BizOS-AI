# Progress

## Done
- Phase 0 and 1: audit, research, plan, API contract.
- P0: tenant data layer with an isolation matrix over every route; rotating cookie sessions; durable import with retries; SSRF-safe importer; hybrid search; fact guard; evals; rebuilt widget; design system and every screen; onboarding; inbox, tickets, leads.
- P1: handoff, team, roles, invitations, activity log, email, signed webhooks, unanswered questions, feedback, analytics, written answers, scheduled refresh, billing adapters, white label, privacy tools.
- From P2: opening hours and away message, greeting delay, booking link, WhatsApp link, REST API with keys, operator panel.
- Weekly summary email on Monday morning, in the workspace's time zone.
- Containers, HTTPS proxy, backups, CI, E2E, accessibility tests, handover documents.
- Independent backend review: 1 critical, 5 high and 8 medium findings fixed with regression tests.

## Not done
- WhatsApp channel, dashboard localization, rule-based greetings beyond a delay (P2).
- Two-factor sign-in, single sign-on.

## Known issues
- Opening hours: one span a day.
- An AI answer stopped by the visitor is not counted in the cost estimate.
- Plan limits on knowledge items can be passed by a few items when many are added at the same moment.
- Atlas Vector Search, live Stripe and Razorpay, and real phones were not available for testing. Safari's and Firefox's engines and an emulated iPhone are tested in CI.

## Decisions
See PLAN.md. Added since: work is merged with git and not through pull requests (see NEEDS_OWNER.md); documents are read in a separate process with limits; the login page asks for a session only when this browser logged in before.
