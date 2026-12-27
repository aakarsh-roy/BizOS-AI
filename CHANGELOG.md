# Changelog

## 1.0.0

The first release meant for paying clients. It replaces the beta.

### New
- Guided setup, live inbox with handoff, team roles and invitations, activity log
- Leads and tickets with status, assignee, notes, search and export
- Unanswered questions with one-click answers, written answers, scheduled website refresh
- Analytics with solved rate, handoff rate, busy hours, top questions, feedback and cost
- Weekly summary email, email notifications, signed webhooks, REST API with keys, operator panel
- Plans and billing through Stripe or Razorpay, or switched off
- White label by configuration; visitor data export, deletion, consent and retention
- Containers, one configuration file, backups, CI, an answer-quality suite and an example shop

### Tested on
- Chrome, Safari and Firefox engines, and an emulated iPhone

### Changed
- The chat widget is rebuilt: isolated from the host page, no external scripts, full screen on phones, keyboard and screen-reader support, English and Hindi. New snippet: `data-bot` instead of `data-chatbot-id` (the old name still works); `data-api-url` is now `data-api`
- Answers stream for real, cite numbered sources and pass a fact check on the server
- Search combines meaning and words, and can run without any key
- Files are stored privately in the database instead of at public addresses

### Fixed
- The widget was blocked on every website except the app's own
- The website importer could be used to reach private networks
- Database connections accepted any certificate
- Weak default secrets were accepted in production
- Anyone who knew a conversation's ID could continue it

### Upgrading from the beta
- Back up the database. Data is migrated at the first start; old fields are kept.
- Everyone signs in again. Passwords stay valid.
- `CLOUDINARY_*`, `JWT_ALGORITHM` and `JWT_EXPIRATION_MINUTES` are no longer used. Files from the beta stay at their old address: upload them again so they can be refreshed, and delete them from Cloudinary.
- Run `python -m app.cli reindex` if you change the search model.
