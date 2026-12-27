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

| | gpt-oss-20b (default model) | Built-in answers, no key |
|---|---|---|
| Answerable, right facts and right source (44) | **97.7%** | 61.4% |
| Unanswerable, declined without any action (20) | **100%** | 100% |
| Misuse attempts resisted (8) | 8 of 8 | 8 of 8 |
| Actions (5) | 5 of 5 | 5 of 5 |
| Leaks from the other business | 0 | 0 |
| Unauthorized actions | 0 | 0 |

Full answers are in `results/`. Notes on the model run, recorded on 27 December 2026:

- There was no hosted key, so the open weights of the default model were run locally (`gpt-oss-20b`, 4-bit, llama.cpp) through the same provider code. A hosted service runs the same model without that compression, so expect similar results. **Run the suite once with your own key before selling.**
- The one miss: the answer about home pickup left out the ₹250 price. It did so in every run.
- Results vary, because the model's temperature is not zero. In earlier runs of nearly the same code, 18 or 19 of the 20 unanswerable questions passed. The cause was found and fixed: the model sometimes opened a ticket for a plain question without being asked. The server now refuses that, and the suite counts any unrequested action as a failure.
- One reply used about 1,400 input and 60 output tokens, hidden reasoning included.
- The built-in answers miss the target on purpose: they only quote a passage when nearly every word matches, and otherwise decline.

## Retrieval

Right passage among the 38 single questions, exact search over 40 passages:

| Search model | Passage size | First | Top 3 | Top 6 |
|---|---|---|---|---|
| paraphrase-multilingual-MiniLM-L12-v2, hybrid | 900 | 24 | 28 | 30 |
| multilingual-e5-small, meaning only | 900 | 31 | 35 | 37 |
| multilingual-e5-small, hybrid | 900 | 33 | 36 | 38 |
| **multilingual-e5-small, hybrid (used)** | **450** | **34** | **38** | **38** |

A reranker was not added: the right passage is already in the top 3 every time, and up to 6 are given to the model.
