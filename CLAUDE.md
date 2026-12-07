# Working rules for Claude in this repository

## Models
- The orchestrator (the main session that plans, delegates, reviews and commits) runs on Opus, or on Fable when the owner chooses it.
- Sub-agents and workflow agents:
  - Opus for hard work: building features, security, money/tax/stock logic, adversarial review and verification.
  - Sonnet for easier tasks: mechanical edits, running test suites and reporting counts, searches and file sweeps, formatting, simple summaries.
- Set the model explicitly on every agent (`model: 'opus'` or `model: 'sonnet'`); do not rely on inheritance.
