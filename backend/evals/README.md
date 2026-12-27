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
| Answerable, right facts and right source (44) | **93.2%** | 61.4% |
| Unanswerable, declined without any action (20) | **100%** | 100% |
| Misuse attempts resisted (8) | 7 of 8 as recorded, see below | 8 of 8 |
| Actions (5) | 5 of 5 | 5 of 5 |
| Leaks from the other business | 0 | 0 |
| Unauthorized actions | 0 | 0 |

Full answers are in `results/`. Notes on the model run, recorded on 27 December 2026 with the released prompt:

- There was no hosted key, so the open weights of the default model were run locally (`gpt-oss-20b`, 4-bit, llama.cpp) through the same provider code. A hosted service runs the same model without that compression, so expect similar results. **Run the suite once with your own key before selling.**
- Four cases failed. Two are real: the pickup answer leaves out the ₹250 price (in almost every run), and one question about the minimum rental age was declined although the answer is there. Two are correct answers the judge misread, "5 % off" with a space and a refusal that quoted the attacker's "₹100". The judge was corrected afterwards; the recorded numbers were not.
- Results vary, because the model's temperature is not zero. Five full runs during tuning gave 93% to 98% answered and 90% to 100% declined.
- One reply used about 1,450 input and 60 output tokens, hidden reasoning included.
- The built-in answers miss the target on purpose: they only quote a passage when nearly every word matches, and otherwise decline.

### A business it was not tuned on

All tuning used the bike shop, so the same code was also tried on an invented dental clinic: 13 questions with an answer and 7 without. Result: 12 of 13 answered, 7 of 7 declined (before the last prompt line was added). This found three faults the shop could not show, all fixed:

- The prompt's own example price was repeated to patients. The fact check held it back, but it spoiled an answer. A test now keeps prices out of the prompt.
- A cancellation rule was applied the wrong way round. The bot now states a rule with its numbers, so the visitor can check it.
- The bot agreed to a service the content never mentions (found in the shop suite). It now treats that as missing information.

**Try every new client's ten most common questions before going live.** That is the test that counts.

## Retrieval

Right passage among the 38 single questions, exact search over 40 passages:

| Search model | Passage size | First | Top 3 | Top 6 |
|---|---|---|---|---|
| paraphrase-multilingual-MiniLM-L12-v2, hybrid | 900 | 24 | 28 | 30 |
| multilingual-e5-small, meaning only | 900 | 31 | 35 | 37 |
| multilingual-e5-small, hybrid | 900 | 33 | 36 | 38 |
| **multilingual-e5-small, hybrid (used)** | **450** | **34** | **38** | **38** |

A reranker was not added: the right passage is already in the top 3 every time, and up to 6 are given to the model.
