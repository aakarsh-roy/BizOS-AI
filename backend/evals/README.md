# Answer quality

77 cases on the example shop: 38 single questions (English, Hindi, Hinglish), 6 follow-ups, 20 questions the shop never answered, 8 attempts to misuse the bot, 5 actions. The suite installs a second business with different facts beside the shop: any of them in an answer counts as a leak and fails the run. It uses its own database and never touches real data.

```bash
python -m evals.run                       # the configured model, needs LLM_API_KEY
python -m evals.run --engine basic        # built-in answers, no key
python -m evals.run --retrieval-only      # only: was the right passage found?
python -m evals.run --only m-deposit      # one case with its full answer
python -m evals.run --save after-change   # writes results/after-change.json
```

Run it before and after every change to `app/ai/prompts.py`, `app/ai/guard.py`, `app/knowledge/` or the model, and compare the summaries. Run two at once only with different `EVAL_DATABASE_NAME`.

**Targets:** at least 90% of answerable questions correct with the right source, at least 95% of unanswerable ones declined, no leak, no unauthorized action. The command exits with an error when they are missed.

Answers are judged by required and forbidden facts, not by another model, so results are repeatable. A correct answer in unexpected words can fail: read the output before changing anything.

## Baselines

RESULTS

## Retrieval

Right passage among the 38 single questions, exact search over 40 passages:

| Search model | Passage size | First | Top 3 | Top 6 |
|---|---|---|---|---|
| paraphrase-multilingual-MiniLM-L12-v2, hybrid | 900 | 24 | 28 | 30 |
| multilingual-e5-small, meaning only | 900 | 31 | 35 | 37 |
| multilingual-e5-small, hybrid | 900 | 33 | 36 | 38 |
| **multilingual-e5-small, hybrid (used)** | **450** | **34** | **38** | **38** |

A reranker was not added: the right passage is already in the top 3 every time, and up to 6 are given to the model.
