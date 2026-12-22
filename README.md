# NightGuard AI — Tech Debt Night Crew

**You sleep. We debug.**

NightGuard AI is an autonomous, safety-first repository maintenance system that continuously monitors software quality, identifies technical debt, plans targeted repairs, verifies changes, and produces evidence-backed reports.

Built with **Omega orchestration**, **Tirion**, and **SonarQube Cloud**, NightGuard coordinates specialized agents through a durable workflow designed for unattended operation and recovery.

[GitHub Repository](https://github.com/bhagyasribolisetty2-dotcom/NightGuard-AI)

---

## The Problem

Technical debt accumulates while development teams are busy building features. Quality issues can remain unnoticed, maintenance work gets postponed, and developers spend valuable time repeatedly inspecting repositories.

NightGuard AI addresses this problem by running a coordinated maintenance crew that can:

- Detect code-quality issues using SonarQube Cloud.
- Analyze findings and prepare targeted repair tasks.
- Execute approved repair workflows through Tirion.
- Verify changes locally and against remote quality evidence.
- Preserve execution history and recovery information.
- Generate reports that make maintenance activity auditable.

## Architecture

NightGuard uses Omega to coordinate its workflow and specialized agents.

### The agent crew

| Agent | Responsibility |
|---|---|
| Scout | Scans SonarQube findings and identifies potential issues. |
| Surgeon | Plans and performs targeted code repairs through the configured repair integration. |
| Guardian | Performs local verification and evaluates repair safety. |
| Publisher | Handles the restricted publishing stage. Publishing remains disabled by default. |
| Remote Guardian | Checks remote verification evidence, including trusted GitHub CI and SonarQube information. |
| Reporter | Produces reports and summarizes execution evidence. |
| Supervisor | Coordinates the workflow, enforces safety policies, and determines cycle disposition. |

**Architecture note:** The Supervisor is the workflow orchestrator, not a separately recorded worker node. The other agents are represented by workflow steps when executed.

### Execution flow

```text
                NIGHTGUARD SUPERVISOR
                         |
                         v
                       SCOUT
                         |
                         v
                      SURGEON
                         |
                         v
                      GUARDIAN
                         |
                         v
                     PUBLISHER
                  (DISABLED BY DEFAULT)
                         |
                         v
                  REMOTE GUARDIAN
                         |
                         v
                      REPORTER
                         |
                         v
                  EXECUTION EVIDENCE
```

The extended workflow includes Publisher and Remote Guardian. The system retains explicit safety restrictions around publishing and repository changes.

## Technology Stack

| Component | Technology |
|---|---|
| Orchestration | Omega |
| Repair integration | Tirion |
| Code quality | SonarQube Cloud |
| Backend | Node.js, TypeScript, Express |
| Dashboard | React 18, TypeScript, Vite |
| Styling | Tailwind CSS |
| Data visualization | Recharts |
| API data fetching | SWR |
| Workflow persistence | Omega durable workflow stores |
| Testing | Node.js test runner, TypeScript |

## Dashboard

The NightGuard dashboard provides visibility into system activity and evidence.

### Dashboard sections

1. **Command Center** — Overall system status, scheduler health, and execution metrics.
2. **Agent Workspace** — Agent responsibilities, execution status, and recent activity.
3. **Execution Timeline** — Workflow runs, cycles, and execution history.
4. **Quality & Repair** — Quality-gate information, analysis results, repair status, verification, and safety metrics.
5. **Evidence Center** — Reports, logs, and unattended execution evidence.

The dashboard reads the actual workflow and report data rather than inventing execution results.

## Getting Started

### Prerequisites

- Node.js 24 or a compatible supported version.
- npm.
- Git.
- Omega CLI and the project's pinned Omega dependencies.
- Tirion CLI for repair operations.
- A SonarQube Cloud project and appropriate access token.
- GitHub CLI authentication if using GitHub-related integrations.
- WSL/Linux environment for the scheduler scripts.

### 1. Clone the repository

```bash
git clone https://github.com/bhagyasribolisetty2-dotcom/NightGuard-AI.git
cd NightGuard-AI
```

### 2. Install dependencies

```bash
npm install
npm --prefix dashboard install
```

### 3. Configure environment variables

Create your local environment file:

```bash
cp .env.example .env
```

Configure the required credentials and settings in `.env`.

Important variables include:

| Variable | Purpose |
|---|---|
| `OMEGA_MODEL_API_KEY` | API credential for the configured model provider. |
| `OMEGA_MODEL_BASE_URL` | Model provider endpoint. |
| `OMEGA_MODEL` | Selected model identifier. |
| `SONAR_HOST_URL` | SonarQube Cloud endpoint. |
| `SONAR_TOKEN` | SonarQube authentication token. |
| `SONAR_PROJECT_KEY` | SonarQube project identifier. |
| `SONAR_ORGANIZATION` | SonarQube organization identifier. |

Tool integration variables and approval settings are documented in `.env.example`.

Never commit `.env`, API keys, or access tokens.

### 4. Run project checks

```bash
npm run typecheck
npm test
npm --prefix dashboard run build
npm --prefix dashboard run client:build
```

### 5. Run NightGuard

The repository provides the following scripts:

| Command | Purpose |
|---|---|
| `npm run nightshift` | Run the NightGuard maintenance workflow. |
| `npm run nightshift:schedule` | Start the unattended scheduler. |
| `npm run scout` | Run the Scout integration. |
| `npm run surgeon` | Run the Surgeon integration. |
| `npm run guardian` | Run local verification. |
| `npm run reporter` | Generate reporting output. |
| `npm run crash:test` | Run the crash-recovery test. |
| `npm run remote-guardian:inspect` | Inspect remote verification evidence. |

The scheduler interval can be configured using:

```bash
NIGHTGUARD_SCHEDULER_INTERVAL_SECONDS=300
```

The default interval is 300 seconds.

### 6. Start the dashboard

Start the backend in one terminal:

```bash
npm --prefix dashboard run dev
```

Start the frontend in another terminal:

```bash
npm --prefix dashboard run client:dev
```

Open:

```text
http://localhost:3000
```

The dashboard development server proxies API requests to the backend.

## Unattended Execution Evidence

NightGuard completed a six-hour unattended scheduler session.

**Session:** `20261221T142104Z`

**Evidence directory:**

```text
reports/nightshift-sessions/20261221T142104Z/
```

### Recorded results

| Metric | Result |
|---|---:|
| Scheduled duration | 6 hours |
| Scheduler interval | 15 minutes |
| Total cycles | 21 |
| Successful cycles | 19 |
| Failed cycles | 2 |
| Successful-cycle rate | 90.48% |
| Issues detected | 0 |
| Repairs executed | 0 |
| Publishing | Disabled |

The two failed cycles were associated with transient SonarCloud fetch errors. Subsequent cycles completed successfully.

No issues or repairs were recorded in this session evidence. This does not imply that the repository is free of technical debt.

The session includes timestamped cycle records, execution logs, and a final summary for review.

The completed session used a 15-minute interval. The current scheduler default of five minutes applies to future sessions.

## Crash Recovery and Durability

NightGuard uses Omega workflow persistence and durable execution mechanisms to support recovery.

The project includes a crash-recovery test:

```bash
npm run crash:test
```

Recovery execution is distinguished from a new workflow execution. The Supervisor supports resuming a run using `NIGHTGUARD_RESUME_ID`.

Recovery evidence and test logs are maintained under the project's reports directory.

## Safety and Human Oversight

NightGuard is designed with explicit restrictions around potentially destructive actions.

- Publishing is disabled by default.
- A successful Publisher workflow step does not mean a pull request was published.
- Tool permissions use configured approval policies.
- Repair execution and verification are treated as separate stages.
- Merge permission remains restricted.
- Execution reports preserve evidence of decisions and outcomes.

The system should never be configured to publish or merge changes merely to make a dashboard status appear successful.

## Repository Structure

```text
NightGuard-AI/
├── dashboard/
│   ├── client/
│   │   └── src/
│   └── server/
├── reports/
│   └── nightshift-sessions/
├── scripts/
│   ├── nightshift.sh
│   └── nightshift-scheduler.sh
├── src/
│   ├── agents/
│   ├── integrations/
│   ├── supervisor.ts
│   ├── supervisor-tools.ts
│   └── crash-recovery-test.ts
├── tests/
├── omega.agent.json
├── omega.workflow.json
├── omega.capabilities.json
├── package.json
├── .env.example
├── LICENSE
└── README.md
```

## Future Improvements

- More extensive repair execution and verification benchmarks.
- Broader failure-injection and recovery testing.
- Additional repository integrations.
- Improved maintenance analytics and historical reporting.
- Expanded unattended operation evidence.

## License

This project is distributed under the [MIT License](LICENSE).

## Acknowledgements

Built using Omega orchestration, Tirion, and SonarQube Cloud as part of the NightGuard AI project.
