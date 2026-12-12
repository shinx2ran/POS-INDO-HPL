# Why subagents hit their turn limit, and what to change in claude-kit

For: the Claude session that maintains claude-kit (2.0). From: the orchestrator of one long build session that used the kit
(12 Dec 2026). Everything under "Measured" comes from that session's own subagent records; "Proposed" is opinion.

## 1. Short answer

- The limit that is hit is `maxTurns` in the agent files (`reviewer` 30, `Explore` 30). One turn is **one model response**, not
  one tool call: all 28 stopped runs were cut after exactly 30 responses, holding 30 to 74 tool calls.
- It is almost only the **reviewer on Opus that is asked to reproduce problems with a throwaway test**: 25 of 89 runs (28%).
  That job needs about 40 to 60 responses the way the agent works today; the kit sized the reviewer for a read-only review
  (Sonnet reviewers here: median 12 responses, none stopped).
- Three habits fill the 30 responses: reading first and testing last (82% of responses go to reading and to finding out how
  tests are run), one tool call per response (91%), and briefs that are too wide for one run.
- Telling the agent a budget in the brief did **not** help (28% stopped with a budget, 28% without): the agent cannot see a
  counter, and several budgets were in the wrong unit.
- No report was lost. Every stopped agent delivered after one "report now" message, usually in 2 more responses. The cost is
  an extra round trip for the orchestrator and, worse, shallow coverage: the testing happens in the last few responses.

## 2. Measured

Source: 266 subagent runs of one session. Turn counts were computed from the records; 28 runs were then read turn by turn.

### 2.1 Who is stopped

| Agent (model) | Runs | Stopped at limit | Share | Median responses | Limit in agent file |
|---|---|---|---|---|---|
| reviewer (Opus, asked to reproduce) | 89 | 25 | 28% | 25 | 30 |
| reviewer (Sonnet, read-only) | 9 | 0 | 0% | 12 | 30 |
| Explore (Haiku) | 23 | 3 | 13% | 24 | 30 |
| test-runner (Haiku) | 55 | 0 | 0% | 7 (highest 17) | 20 |
| worker (Sonnet and Opus) | 86 | 0 | 0% | 46 (highest 550) | none |

Another 11 Opus reviewers finished at 27 to 31 responses, so "not stopped" overstates the margin: about 4 in 10 Opus
reviewer runs end at or next to the limit.

### 2.2 Where a stopped reviewer's 30 responses went (25 runs)

| Use | Mean of 30 | Share |
|---|---|---|
| Reading code, spec and diffs | 20.7 | 69% |
| Finding out how to write and run a throwaway test (helpers, fixtures, command, how to see output) | 3.8 | 13% |
| Writing the test | 1.4 | 5% |
| Running it | 1.4 | 5% |
| Repairing its own test | 1.2 | 4% |
| Other | 1.6 | 5% |

- First reproduction: never before the limit in 5 runs, at response 25 to 30 in 12 more. So 17 of 25 (68%) had no test
  running until the last sixth of the budget.
- 27.3 of 30 responses (91%) carried a single tool call. About 10 of 30 were avoidable: independent reads and greps sent one
  per response, a diff too large to show that was saved to a file and then read (2 to 3 responses per diff), the same file
  read in several slices, a grep repeated.
- The runs that finished comfortably (11 to 12 responses) had one commit range, a closed checklist, the first test by
  response 6 to 8, and several commands chained in one shell call.

### 2.3 Budgets written in the brief

| Brief | Opus reviewer runs | Stopped |
|---|---|---|
| States a budget | 32 | 9 (28%) |
| No budget | 57 | 16 (28%) |

Some budgets were in tool calls and above the real cap ("about 45 tool calls" against 30 responses). A budget in a *resume*
message worked ("about 20 more": the agent used 11), probably because the agent then knows it is already at the end.

### 2.4 After the stop

All 28 delivered a report after one message from the orchestrator. Median 2 further responses (range 1 to 14). 3 of the 25
reviewers had stopped with no report at all. No run was cut a second time.

### 2.5 Explore (3 stopped runs)

These did batch calls (52 to 74 calls in 30 responses). The cause was scope: 6 to 8 numbered questions in one brief, one of
them marked "very thorough", and no "partial is fine" rule. Turns were also lost on greps whose output was too large and was
saved to a file (the agent re-ran narrower greps instead of reading the file).

### 2.6 Workers: no turn limit, a different problem

- 55 of 86 workers ran past 30 responses, so a 30 cap on `worker` would have stopped most of them. Leaving it uncapped is right.
- Context is the limit they meet instead: 40 of 86 peaked above 200,000 tokens, the largest at 367,000, with automatic
  compaction in the longest ones. The five largest made their first edit only at response 17 to 87, after reading whole files
  of 20 to 40 KB and the spec many times.
- One worker lived for 550 responses: it was kept alive with 26 follow-up messages and compacted three times. The kit's rule
  "for a follow-up, message the same agent" was followed too literally.

## 3. Causes, in order of weight

| # | Cause | Kind | Evidence |
|---|---|---|---|
| 1 | The reviewer is used for a job it was not sized for: review plus reproduction by test | Kit design meets project rule | 28% vs 0% in 2.1 |
| 2 | Read everything first, test last | Agent habit, nothing in the agent file says otherwise | 2.2 |
| 3 | One tool call per response | Agent habit; the agent is not told that responses are what is counted | 91% in 2.2 |
| 4 | The agent cannot see its turn count, and budgets were in the wrong unit | Harness limit plus brief wording | 2.3 |
| 5 | No ready recipe for a throwaway test, so every reviewer rediscovers it | Missing project doc, missing kit template slot | 3.8 responses per run, up to 9 |
| 6 | Briefs too wide: 4 to 8 attack areas, two changes in one brief, diffs of 17 to 60 KB | Orchestrator | per-run notes |
| 7 | Reviewing a moving tree: the orchestrator committed, or other agents edited, during the review | Orchestrator | several runs lost 3 to 6 responses |

The documentation of Claude Code does not say what a turn is, what the default is when `maxTurns` is absent, or whether the
count restarts on a resume. The first is measured above; the other two are still unknown.

## 4. Proposed changes to claude-kit

| # | Change | Where | Expected effect |
|---|---|---|---|
| 1 | Give the reproduce-by-test review its own size. Preferred: a second agent file (for example `breaker`: Opus, effort high, Bash allowed, `maxTurns` 60) and keep `reviewer` at 30 for read-only review. Simpler alternative: raise `reviewer` to 50. | `agents/` , `model-routing.md` agent table | Removes most stops; a stopped run today ends at 32 to 44 responses in total |
| 2 | Add working rules to the reviewer (and the new agent): "Your limit counts responses, not tool calls: send independent reads and searches together in one response." "Start with `git diff --stat`, then the files you need." "Write and run your first test within the first third of your run; read more only as the test results ask for it." "If the work is larger than your run, report what you have and name what is left." | `agents/reviewer.md` | Recovers about 10 of 30 responses; testing moves forward |
| 3 | Say the real number in the agent file ("you have 30 responses"), so no brief has to. Remove any advice to give budgets in tool calls. | agent files, "Writing a brief" | Ends wrong-unit budgets |
| 4 | Make "stopped at the limit" a normal event, not a failure: the orchestrator sends one message, "report now from what you have, and list what you did not reach". It does not count on the two-failures ladder. If the report shows the scope was too large, split the job; do not move it to a stronger model. | `model-routing.md` "When an agent fails" | Stops needless escalation |
| 5 | Reviewer brief template: a fixed commit range (never "the working tree"), one change per reviewer, at most 3 ranked attack areas, where throwaway tests go and how they are run. The orchestrator does not commit or start other agents on those files until the report is back. | `model-routing.md` "Writing a brief" | Narrower runs, no moving target |
| 6 | Explore brief: at most about 4 questions per brief; "partial is fine: mark what you did not find". Explore file: "if a search result was saved to a file, read that file; do not repeat the search". | "Writing a brief", `agents/explore.md` | Removes the Explore stops seen here |
| 7 | Project template: a section "Throwaway tests for reviewers" (where they go, a skeleton, the run command, how to see output, delete only files you created, by name). | `templates/project-CLAUDE.md` | Saves 2 to 9 responses per review |
| 8 | Refine the follow-up rule: message the same agent only for a follow-up on the same change; start a fresh agent for unrelated work or after about 3 follow-ups. Worker file: "read by line range", "run one test file and filter its output; the full suite belongs to test-runner". | `model-routing.md` "Spend carefully", `agents/worker.md` | Smaller contexts, fewer compactions |
| 9 | Worth testing, not yet proven: a hook in the agent file that tells the agent its response number near the end ("response 25 of 30: report now"). The agent-file field `hooks` exists; whether a hook can count responses and speak to the agent is not verified. | `agents/reviewer.md` | Would fix cause 4 directly |

Not proposed: a turn limit on `worker` (2.6), a higher limit for `test-runner` (never above 17 of 20), or a general rise of all
limits (the limit also stops runaway runs; only one job is undersized).

## 5. What the project's orchestrator will change on its side

- Briefs: one change and at most 3 attack areas per reviewer, a commit range, no budgets in tool calls.
- No commits and no other agents on the same files while a review runs.
- A short harness note for throwaway tests in this repository (item 7), once the owner agrees.

## 6. What may be wrong here

- One project, one session, one orchestrator. The share of stops depends on how this orchestrator briefs; another project
  with read-only reviews may see none.
- The turn-by-turn classification of the 28 runs was done by Sonnet readers from one-line summaries of each tool call. The
  totals agree with the raw counts (responses, calls per response, stops), but single figures such as "10 avoidable" are
  judgments.
- A higher limit costs more per review and may only move the reading-first habit to 60 responses. Changes 2 and 5 should be
  tried together with change 1, and the stop rate measured again after about 20 reviews.
- "Budgets in the brief do not help" compares briefs that also differ in other ways; it is a correlation.

## 7. Follow-up: the first `breaker` runs (kit 2.1, 12 Dec 2026)

Four `breaker` runs (Opus, `maxTurns: 60`) tried to break phase L1 of the financial statements in the same session. They were
counted from their transcripts the same way as section 2: a response is one model reply, and a "test run" is a shell command
that runs vitest.

| Run | Responses | Tool calls | One call per response | First throwaway test written | First test run | Test runs | Stopped at the limit |
|---|---|---|---|---|---|---|---|
| L1 money rules | 27 | 28 | 26 | response 18 | response 19 | 2 | no |
| L1 access and store separation | 37 | 37 | 37 | response 21 | response 22 | 2 | no |
| Re-check of the fixes | 30 | 31 | 29 | response 21 | response 22 | 2 | no |
| L1 screens | 40 | 43 | 37 | response 26 | response 27 | 4 | no |

- **Stop rate: 0 of 4 (0%)**, against 25 of 89 (28%) for Opus reviewers under the old cap of 30. All four ended with a
  full report and every problem they claimed came with a failing test (13 reproduced problems in all: 6, 0, 4 and 3, plus several
  "tried and held" lists).
- **Most of the gain comes from the higher cap, not from new habits.** Two runs (37 and 40 responses) would have been cut
  under the old cap of 30, and a third used exactly 30. Under the old cap, 2 or 3 of 4 would have stopped.
- **Testing still starts late:** the first test ran at response 19 to 27 (median about 22), against 25 to 30 or never for the
  stopped reviewers in 2.2. It is earlier, but still after about two thirds of the old cap spent reading.
- **One call per response did not improve:** 129 of 134 responses (96%) carried a single tool call, against 91% in 2.2.
  Batching independent reads (proposal 2) is not happening yet.
- CLAUDE.md's "Throwaway tests for reviewers" section (commit bd49cef, 00:18 UTC) was in place about 8 hours before the
  first of these runs (08:21 UTC), so every run had the test location, a file to copy and the run command from the start.
  The result therefore measures the section, the briefs and the 60 cap together; it does not isolate any one of them. Even
  so, the first test came at response 19 to 27: the section saved the "how are tests run here" responses, not the reading.
- Briefs followed section 5: one change, at most 3 attack areas, a commit range, no budget. The runs that covered the
  narrowest change (money rules, 27 responses) were the shortest.

What this means: the 60 cap removed the stops for now, with room to spare (the longest run used 40 of 60). If briefs
grow, the reading-first and one-call habits will bring the stops back, so changes 2 and 5 still matter. Four runs is a
small sample: measure again after about 20 `breaker` runs.
