# Load test

Measured on 26 December 2026 with `backend/scripts/loadtest.py`: simulated visitors open a session and send five messages each, half a second to a second apart, through the real public chat API. One api process, MongoDB, the test program and a stand-in for the AI provider shared one machine with 4 vCPU and 16 GB.

The stand-in answers like the real service with typical delays (0.4 s to the first word, then 125 words a second), so the numbers show what the app adds, at no cost. Follow-up messages need two model calls, about 1.3 seconds of the times below.

| Conversations at once | Messages per second | Failed | First words, median / p95 | Full answer, median / p95 |
|---|---|---|---|---|
| 10 | 4.3 | 0 of 50 | 1.4 s / 1.7 s | 1.8 s / 2.1 s |
| **50** | **17.3** | **0 of 250** | **1.7 s / 2.0 s** | **2.1 s / 2.4 s** |
| 50, through the web container | 17.0 | 0 of 250 | 1.7 s / 2.1 s | 2.1 s / 2.6 s |
| 100 | 20.5 | 0 of 500 | 3.6 s / 4.1 s | 4.3 s / 4.9 s |
| 200 | 19.9 | 0 of 1,000 | 8.9 s / 9.8 s | 9.5 s / 10.5 s |

Memory of the api process stayed under 590 MB, including the search model.

## What it means

- One process handles about **20 messages a second**. Beyond that nothing fails, but answers wait in line. Real visitors read for 20 seconds or more between messages, so 20 a second corresponds to several hundred active chats.
- The limit is one CPU core. Running the search model in the same process is part of it: a hosted search model (`GEMINI_API_KEY`) or a second api container raises it.
- `MAX_CONCURRENT_CHATS` (100 by default) stops accepting new answers before the wait becomes long. Visitors then see "very busy" with a retry button. It was raised for the last row.
- Your AI provider's own limits usually come first. A free Groq key allows far fewer requests per minute than this.

## Large data

Measured in the backend review with 100,000 conversations and 600,000 messages in one workspace: inbox 0.4 s, one chat turn 0.14 s plus the model, one year of analytics 3.5 s, inbox search without a match 3.9 s.

## Repeat it

```bash
cd backend && python scripts/loadtest.py --serve-model 9100
```

Start the api with `LLM_BASE_URL=http://localhost:9100/v1 LLM_API_KEY=x` and high `WIDGET_*` limits, because all simulated visitors share one address. Then:

```bash
cd backend && python scripts/loadtest.py --url http://localhost:8000 --conversations 50 --turns 5
```
