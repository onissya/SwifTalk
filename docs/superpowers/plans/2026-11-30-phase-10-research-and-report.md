# Phase 10 Research and Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a repeatable, evidence-based comparison of Socket.IO, Server-Sent Events, and standalone HTTP long polling, then document SwifTalk's architecture, API, realtime events, results, and limitations for the course report.

**Architecture:** Add a benchmark-only local server with three transport adapters over the same in-memory message broker and fixed synthetic workload. Drive all variants from one Chromium page so browser Socket.IO, EventSource, and fetch behavior can be measured with a shared monotonic clock; collect server-side process and socket counters separately. Keep the lab isolated from the production NestJS API, PostgreSQL, Redis, user accounts, and uploads. Write the methodology before measurements, preserve raw result files, and derive report tables from those files.

**Tech Stack:** Node.js 22 ESM, Socket.IO 4.8.3 and its matching browser client bundle, Playwright Chromium from Phase 9, browser `EventSource`/Fetch APIs, Node built-in `http`, `perf_hooks`, and `node:test`; PostgreSQL/Redis appear only in architecture documentation.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Фаза 8. Research Extension: масштабирование real-time”, “Фаза 9. Тестирование и стабилизация”, “Фаза 10. Исследование и отчёт”, and “Критерии завершения / Research Extension”. Phase 10 depends on an accepted working real-time chat (phase 4), Redis Presence (phase 5), phase 9's Playwright setup, and the accepted phase 6 contracts for the final API/event description. Phase 7 schema and photo details are included only if phase 7 is accepted. Phase 8 is optional for MVP; report only its measured results if it was actually accepted and run.

## Global Constraints

- This is a research and documentation phase, not a product feature phase. Do not add SSE or standalone long polling to the production chat, change the existing Socket.IO API, change the default Socket.IO transport, or alter PostgreSQL/Redis schemas.
- Benchmark only these named configurations: Socket.IO 4.8.3 explicitly configured for polling-first then WebSocket upgrade, with WebTransport disabled; SSE using one persistent `EventSource` stream plus HTTP `POST` for client-to-server messages; and standalone HTTP long polling using held `GET` requests for delivery plus HTTP `POST` for sends. This is the benchmark's explicit Socket.IO profile, not an assumption about the app's default; document the accepted app setting separately from source code. Record negotiated transport and upgrade duration; exclude a trial from steady-state WebSocket comparison if it never reaches WebSocket, and report fallback separately.
- Use a separate in-memory benchmark broker and the same JSON envelope, delivery rule, payload size, client counts, message rate, warm-up, duration, and repetition count for all three configurations. The lab does not use application authentication, PostgreSQL persistence, Redis, file uploads, or real user data. State that results compare these benchmark implementations on one machine, not production capacity or network behavior.
- Keep the benchmark server bound to `127.0.0.1` on an ephemeral port. Use only synthetic client IDs and a fixed 256-byte UTF-8 JSON message envelope. Validate protocol names, IDs, payload size, and run limits; do not log payloads or write credentials, cookies, IP addresses, or environment values to results.
- Use the pre-registered workload: 2 and 4 connected clients arranged in direct-message pairs; each client sends five messages per second to its paired recipient. The four-client cap leaves HTTP/1.1 connection slots for long-poll sends while pending GETs are open; report this as a small-client loopback experiment, not a capacity test. For every transport/client-count case, run a 5-second warm-up followed by 30 measured seconds, repeated three times. Run a separate three-repetition reconnect case per transport: suspend one recipient for exactly five seconds while its sender sends five messages at one per second; reject all re-registration until the suspension ends.
- Measure message-delivery latency from sender `performance.now()` immediately before send to recipient receipt. Measure connection time from immediately before initiating connection/registration until the receiving channel is ready: for Socket.IO retain namespace-connect time, total ready time after WebSocket upgrade, and upgrade duration; do not start steady-state traffic until upgrade. SSE ends at the first `ready` event; long polling ends at the successful registration response before the first held poll. Use one Chromium page for all client connections so samples share one monotonic clock. Exclude warm-up samples and reset steady-state message/byte/CPU counters at the boundary between warm-up and the 30-second measured interval. Calculate p95 using nearest rank, `sorted[ceil(0.95 * n) - 1]`.
- Measure network bytes by the benchmark server's TCP socket `bytesRead` and `bytesWritten` deltas, including protocol and HTTP headers but excluding TCP/IP and link-layer headers. Measure server CPU via `process.cpuUsage()` deltas and peak RSS with one-second sampling; report raw CPU/RSS and setup/recovery bytes, plus steady-state bytes and CPU milliseconds per 1,000 delivered messages. Calculate one-core CPU percent as `(userMicros + systemMicros) / elapsedWallMicros * 100`; values may exceed 100% on multi-core hosts. Do not combine browser/client resource use with server measurements.
- For interruption tests, report the number of live events missed during disconnection and duplicates observed. The live broker does not queue events for a client marked disconnected; after reconnect, use one shared benchmark-only `GET /bench/history?clientId=<id>&after=<sequence>` recovery path to fill the gap and verify exactly-once presentation. SSE reconnects do not trigger replay from `Last-Event-ID`; long-poll polls do not use a history cursor. Keep steady-state transport metrics separate from history-recovery request bytes and time. State that this in-memory history is not PostgreSQL durability and does not prove app-level guarantees.
- Run on one computer with no external services. Record OS, CPU model, memory, Node version, Chromium version, repository revision, transport settings, and run timestamp. Note active background workload and whether the normal app was running; do not stop or alter its containers or volumes.
- Keep raw measurements in version control only after checking that they contain numeric metrics and synthetic IDs, not payloads or credentials. Never fabricate or interpolate results. A report can be complete as an artifact while Research Extension remains explicitly partial if Phase 8 was not measured.
- Preserve unrelated worktree changes. Add only phase 10 research files, package scripts/dependencies needed for the harness, and the report documentation.

## Review Focus

- Socket.IO connects over polling but fails to upgrade to WebSocket: retain connection/traffic data as an explicit polling fallback, exclude it only from WebSocket steady-state aggregates, and cover it with `records_socketio_fallback_separately_from_websocket_trials` in Tasks 3–4.
- A client disconnects while its pair is exchanging messages: count missed/duplicate live deliveries, then recover exactly the five-message sequence gap once through the shared history endpoint; assert it with `does_not_queue_during_forced_disconnect` and `recovers_exactly_five_messages_once_after_five_second_suspension` in Tasks 2–3.
- SSE chunks split a UTF-8 event or a long-poll request times out just as a message arrives: deliver one complete event or retry without loss/duplication; cover chunk/parser behavior and the timeout/message race with `sse_handles_utf8_across_chunk_boundaries` and `long_poll_timeout_message_race_delivers_once` in Task 2.
- A benchmark run is interrupted, has fewer deliveries/latency samples than the preregistered count, or mixes incompatible settings: mark it incomplete and exclude it from comparison while preserving its status; pin this with `excludes_trials_with_too_few_deliveries`, `excludes_incomplete_trials_from_comparison`, `rejects_mixed_workload_configs`, and `computes_nearest_rank_p95` in Task 4. If an individual optional metric has no samples, report that metric as unavailable rather than zero with `reports_empty_latency_samples_as_unavailable`.
- CPU, browser scheduling, or an active background load skews results: run transports sequentially with the fixed workload, record host/run metadata, and state the single-machine limitation; cover fixed config in Task 1 and required run metadata/grouping with `requires_run_metadata_and_records_host_runtime` and `separates_host_runtime_or_source_fingerprint_groups` in Tasks 3–4.

---

## Prerequisites

- Phase 4 provides the accepted Socket.IO server/client versions and message event contract; phase 5 provides Redis Presence; phase 6 defines the accepted UX events/settings; phase 9 provides the pinned Playwright dependency and Chromium install workflow.
- Inspect the accepted implementations and phase 8/9 results before implementation. If the actual Socket.IO version, browser runner, or event payload differs from this plan, reconcile the plan to the accepted code before editing; do not copy stale interfaces into the report.
- Phase 8 is optional for MVP. If complete, use its two-instance Redis Adapter evidence as a separate architecture result; do not mix it into the single-instance transport benchmark. If absent, describe the Adapter as unmeasured and mark Research Extension incomplete.

## Contracts

- Benchmark server entry point: `messenger-backend/scripts/phase10/server.mjs`, launched by the frontend runner as a child process and bound to `127.0.0.1` on an ephemeral port. It serves `benchmark.html` from the same script directory, exposes the Socket.IO browser bundle from the matching server package, and owns only an in-memory broker and one Socket.IO server; shutdown closes all streams/sockets and removes all in-memory clients/events.
- Shared benchmark message: `{ runId: string, senderId: string, recipientId: string, sequence: number, payload: string }`; generated payloads make `Buffer.byteLength(JSON.stringify(message), 'utf8') === 256`. Sequence numbers increase monotonically per recipient and are the cursor used by the recovery route. Retain at least 200 newest messages per recipient, which exceeds the maximum 180 messages that recipient can receive during the longest preregistered steady-state plus reconnect workload.
- Socket.IO events: client emits `bench:register` with `{ clientId }` and waits for `{ ready: true }`; client emits `bench:send` with the shared message and receives `{ accepted: true, sequence }`; recipient listens for `bench:message` carrying that exact message. Configure `transports: ['polling', 'websocket']`, `upgrade: true`, and no WebTransport.
- SSE interface: `GET /bench/sse?clientId=<synthetic-id>` responds `text/event-stream`, first with `event: ready`, then `event: message` frames containing `id: <recipient-sequence>`. Reconnect registration is idempotent; the server ignores `Last-Event-ID` for replay. The client sends the same shared envelope to `POST /bench/send` as JSON.
- Long-poll interface: `POST /bench/register` with `{ clientId }` returns `{ ready: true }`; then `GET /bench/poll?clientId=<synthetic-id>` waits up to 20 seconds and returns one live message or `204` on timeout; clients immediately issue the next poll. The broker may hold live messages between normal poll requests, but does not queue messages while test control marks a client disconnected. The client sends the same shared envelope to `POST /bench/send` as JSON.
- Common routes: `GET /bench` serves the isolated client page; `GET /health` reports readiness; `GET /bench/history?clientId=<id>&after=<sequence>` returns only that synthetic recipient's later sequence entries; test-only control routes reset metrics and drop one selected client connection. No route accepts or returns app credentials or real message data.
- Measurement JSON records schema version, run ID, repository revision, SHA-256 of sorted benchmark source/config/package/lock files, installed Socket.IO/Playwright versions, OS/CPU/memory/Node/Chromium metadata, manually supplied normal-app/background-load state, config, per-trial status (`completed`, `completed_fallback`, `failed`, or `incomplete`), successful/failed connection counts, negotiated Socket.IO transport, raw latency and connection-time samples in milliseconds, TCP bytes read/written by setup, steady-state, and recovery window, CPU/RSS samples, reconnect gap, recovery time, duplicate count, and error classification. It contains no message payloads.
- Analyzer interface: `summarizeResults(runs) -> Summary[]`; it rejects incomplete/config-mismatched trials from comparison summaries while retaining their status in the report. It groups by protocol/workload, host/runtime/browser, installed benchmark dependency versions, and benchmark-source fingerprint. `percentileNearestRank(samples, 0.95)` returns the exact nearest-rank p95 defined above; empty samples return an explicit unavailable result, not zero.
- Output docs: `docs/research/phase-10-protocol.md` stores the pre-run method/config; `docs/research/phase-10/results/phase-10-<run-id>.json` stores raw runs; `docs/research/phase-10/summary.csv` is generated from accepted raw runs; `docs/research/phase-10-report.md` contains diagrams, API/event descriptions, measured comparison, interpretation, and limitations.

## File Map

- `messenger-backend/scripts/phase10/server.mjs`, `benchmark.html`, and `server.test.mjs`: benchmark-only HTTP/SSE/long-poll/Socket.IO server, browser page, common in-memory broker, synthetic message validation, counters, and fault injection.
- `messenger-backend/scripts/phase10/benchmark.config.json`, `benchmark-config.mjs`, and `benchmark-config.test.mjs`: fixed workload and rejection of unsupported experiment changes.
- `messenger-backend/scripts/phase10/results.mjs` and `results.test.mjs`: run schema validation, metric definitions, percentile and incomplete-run handling.
- `messenger-backend/package.json`: `research:phase10:server` and `test:research:phase10` scripts; no production dependency or app entry point change.
- `frontend/scripts/phase10/runner.mjs` and `runner.test.mjs`: one-page Playwright orchestration, fixed scenarios, result capture, child-server lifecycle, and safe shutdown.
- `frontend/package.json`: `research:phase10` and `research:phase10:analyze` scripts; reuse Phase 9 Playwright and Chromium dependencies.
- `docs/research/phase-10-protocol.md`: fixed benchmark procedure, definitions, host metadata form, and run acceptance rules.
- `docs/research/phase-10/results/*.json`, `docs/research/phase-10/summary.csv`: synthetic raw runs and generated summary only after experiments are executed.
- `docs/research/phase-10-report.md`: architecture, ER and sequence diagrams, API and event reference, results table/charts, Redis Presence/Adapter discussion, limitations, and conclusions.
- `README.md`, `frontend/README.md`, `messenger-backend/README.md`: concise links to the research protocol/report and commands to run the isolated benchmark.
- `docs/SWIFTALK-MVP-ROADMAP.md`: record only verified Phase 10 outcome and whether optional Research Extension evidence is complete.

## Tasks

### Task 1: Pre-register the benchmark method

**Files:**
- Create: `docs/research/phase-10-protocol.md`
- Create/test: `messenger-backend/scripts/phase10/benchmark.config.json`, `benchmark-config.mjs`, `benchmark-config.test.mjs`
- Read: accepted realtime plans/code, phase 8 evidence if present, phase 9 Playwright configuration

**Interfaces:**
- Produces: a fixed protocol and machine-readable default config consumed by Tasks 2–4.

- [ ] **Step 1: Inspect accepted implementation contracts** in the Socket.IO gateway/client, HTTP controllers/DTOs, Presence service, Prisma schema, phase 8 notes, and phase 9 Playwright setup. Record the actual source revision and any discrepancy from the planned versions before writing experimental claims.
- [ ] **Step 2: Write `docs/research/phase-10-protocol.md`** with the three transport definitions, payload and sequence semantics, workload values, warm-up/repetitions, metric definitions, nearest-rank p95 formula, reconnect procedure, and explicit single-machine limits from Global Constraints. Treat it as fixed before collecting measurements.
- [ ] **Step 3: Add and validate the fixed benchmark config** in `messenger-backend/scripts/phase10/benchmark.config.json`: `protocolVersion: 1`, `clientCounts: [2, 4]`, `warmupSeconds: 5`, `measureSeconds: 30`, `repetitions: 3`, `messagesPerClientPerSecond: 5`, `payloadBytes: 256`, `pollTimeoutMs: 20000`, `connectTimeoutMs: 10000`, `reconnectReadyTimeoutMs: 15000`, `disconnectSeconds: 5`, and `reconnectMessagesPerSecond: 1`. Implement `loadBenchmarkConfig(input) -> BenchmarkConfig` in `benchmark-config.mjs`; reject unknown transports, protocol versions other than 1, clients above 4, changed values, and invalid or excessive derived message counts. A protocol change requires updating the protocol version/config and rerunning all affected cases.
- [ ] **Step 4: Add config tests** named `loads_preregistered_defaults`, `rejects_unregistered_client_count`, `rejects_changed_workload_values`, `rejects_unsupported_transport_or_protocol_version`, and `rejects_excessive_derived_message_count`; run `cd messenger-backend; node --test scripts/phase10/benchmark-config.test.mjs`; expected: exact defaults load and all invalid configurations fail without starting a server.

### Task 2: Implement the isolated benchmark server

**Files:**
- Create/test: `messenger-backend/scripts/phase10/server.mjs`, `benchmark.html`, `server.test.mjs`
- Modify: `messenger-backend/package.json`

**Interfaces:**
- Consumes: the protocol/config from Task 1 and accepted Socket.IO server dependency.
- Produces: the server routes and benchmark message contract defined in Contracts.

- [ ] **Step 1: Add server tests** named `binds_only_to_loopback`, `serves_local_benchmark_page`, `registers_synthetic_clients`, `routes_identical_message_envelopes`, `keeps_sequence_per_recipient`, `returns_only_requested_recipient_history`, `drops_only_selected_client`, `rejects_oversized_or_invalid_envelopes`, `sse_handles_utf8_across_chunk_boundaries`, `does_not_replay_sse_last_event_id`, `long_poll_returns_message_or_204_on_timeout`, `long_poll_timeout_message_race_delivers_once`, `does_not_queue_during_forced_disconnect`, and `includes_closed_socket_bytes_in_window_totals`; run `cd messenger-backend; node --test scripts/phase10/server.test.mjs`; expected: behavior tests fail before implementation.
- [ ] **Step 2: Implement the shared in-memory broker** with validated synthetic client IDs, monotonically increasing sequence per recipient, bounded per-recipient history, the 256-byte envelope check, and no persistence or external connections. Keep the benchmark page in the same script directory and serve it only through `/bench`; never expose a route that can inspect all clients' message history.
- [ ] **Step 3: Implement the Socket.IO adapter** with the Contracts events and polling-to-WebSocket upgrade; expose readiness only after registration and record both initial connect and completed upgrade. Reject sends from unregistered clients and deliver one event to the requested recipient. On reconnect, require the client to register again with the same synthetic ID; never replay missed history automatically.
- [ ] **Step 4: Implement SSE and standalone long polling** over the same broker and `POST /bench/send`. Emit an SSE ready frame and `retry: 1000`, include a recipient sequence as the SSE `id`, ignore `Last-Event-ID` for replay, and handle response close/cancel without retaining dead clients. Make SSE and long-poll registration idempotent for the same run/client ID. Long polling registers through `POST /bench/register`, holds each request for at most 20 seconds, returns one live message or `204` on timeout, drains messages queued only during short poll gaps, and removes its waiter after send, timeout, or abort. The forced-disconnect control marks the client offline so the broker records history without queuing live delivery for any transport.
- [ ] **Step 5: Implement isolated recovery and instrumentation**: keep a bounded in-memory history for the shared recovery route; add control to abruptly close exactly one selected underlying transport and suspend that synthetic client for the configured five seconds, rejecting/deferring re-registration until the suspension ends. Store sends during suspension in history only, with no live queue. Aggregate `bytesRead`/`bytesWritten` across every accepted TCP socket, retaining each socket's final counters on close so reconnects do not erase already-transferred bytes; take `process.cpuUsage()` snapshots separately for connection/upgrade, steady-state, and recovery windows, plus one-second RSS samples from pre-connect baseline through trial end. Keep recovery-route counters separate from steady-state counters and do not log payloads.
- [ ] **Step 6: Add `research:phase10:server` and `test:research:phase10` scripts** using Node 22 and built-in `node:test` (`node --test scripts/phase10/*.test.mjs`, with no Jest flags); run config/server tests and backend non-mutating ESLint with `npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`. Expected: all endpoint, cancellation, encoding, safety-boundary, and counter tests pass.

### Task 3: Add the browser runner and fixed workloads

**Files:**
- Create/test: `frontend/scripts/phase10/runner.mjs`, `runner.test.mjs`
- Modify: `messenger-backend/scripts/phase10/benchmark.html`
- Modify: `frontend/package.json`

**Interfaces:**
- Consumes: Task 1 config and Task 2 server routes.
- Produces: one JSON run record conforming to the measurement schema, with no payload data.

- [ ] **Step 1: Add runner tests** named `uses_same_client_count_and_message_rate_for_each_transport`, `measures_latency_with_one_page_monotonic_clock`, `records_socketio_negotiated_transport_and_upgrade_duration`, `recovers_exactly_five_messages_once_after_five_second_suspension`, `records_sse_and_long_poll_reconnects`, `requires_run_metadata_and_records_host_runtime`, `times_out_and_cleans_up_when_server_never_becomes_ready`, `closes_browser_and_server_after_failure`, and `never_serializes_payloads_or_credentials`; assert polling fallback remains recorded without being classified as a WebSocket steady-state trial, re-registration is unavailable during the five-second suspension, and history recovery presents sequences once; run `cd frontend; node --test scripts/phase10/runner.test.mjs`; expected: behavior tests fail before implementation.
- [ ] **Step 2: Implement `benchmark.html`** in `messenger-backend/scripts/phase10/`: create 2/4 paired synthetic clients for one selected transport at a time, wait for all clients to be ready, and use `performance.now()` for send-to-recipient latency. Keep the page foregrounded; schedule five sends/second/client at 200 ms intervals without catch-up bursts, and mark the trial invalid if a client misses a scheduled tick. Generate the same 256-byte JSON envelope across all modes and keep payload bytes in memory only.
- [ ] **Step 3: Implement transport clients**: Socket.IO uses `transports: ['polling', 'websocket']`, `upgrade: true`, and waits for WebSocket upgrade before steady-state timing; serve its browser bundle from the same Socket.IO server version. SSE uses `EventSource` for reads and `fetch` POST for sends; long polling registers before its first GET and re-registers idempotently after reconnect, then uses repeated `fetch` GET requests with abort handling and the same POST send route. Keep initial registration under 10 seconds and post-outage ready state under 15 seconds. Track connect, upgrade, retry, duplicate, and sequence-gap events without logging bodies.
- [ ] **Step 4: Implement runner orchestration** in `runner.mjs`: launch the benchmark server as a child process, poll `/health` for at most 10 seconds, and terminate/clean up if it exits early or readiness times out. Run each transport/client-count case sequentially with 5-second warm-up, 30-second measurement, and three repetitions, then run three reconnect repetitions per transport. Between cases close all clients, clear in-memory client state, and reset interval counters. Record `git rev-parse HEAD`, a SHA-256 fingerprint of sorted benchmark source/config/package/lock files, installed Socket.IO/Playwright versions, OS/CPU/memory/Node/Chromium metadata, and required CLI values `--normal-app-running true|false` and `--background-load-note <text|none>`. Generate a unique run ID and, by default, a unique `phase-10-<run-id>.json` filename under `docs/research/phase-10/results/`; create the directory if absent and use exclusive file creation. On every exit path close the browser, server, streams, and child process.
- [ ] **Step 5: Implement the disconnect scenario**: mark one recipient offline, abruptly close its underlying Socket.IO transport (not an explicit namespace disconnect), SSE stream, or active long-poll request, and reject/withhold re-registration until exactly five seconds have passed while its sender transmits five messages at one per second. Record live gaps/duplicates; reconnect using Socket.IO/EventSource retry behavior or restart long polling; re-register idempotently using the same synthetic ID; verify no transport replays history; then fetch common history after the last received sequence and assert all five recovered sequences are presented once. Store steady-state and recovery metrics separately.
- [ ] **Step 6: Add the frontend script** `research:phase10` as `node scripts/phase10/runner.mjs`; run `cd frontend; node --test scripts/phase10/runner.test.mjs` and `cd frontend; npm run lint`. Expected: runner tests pass, and the run command requires no live app, database, Redis, or secret environment variables.

### Task 4: Validate and summarize experimental results

**Files:**
- Create/test: `messenger-backend/scripts/phase10/results.mjs`, `results.test.mjs`
- Create on execution: `docs/research/phase-10/results/phase-10-<run-id>.json`, `docs/research/phase-10/summary.csv`
- Modify: `messenger-backend/package.json`, `frontend/package.json` only for stable analysis commands

**Interfaces:**
- Consumes: raw run JSON from Task 3.
- Produces: validated per-transport summary rows with mean/p95 latency, connection/upgrade times, bytes, CPU/RSS, recovery gaps, and pass/fail completeness.

- [ ] **Step 1: Add analyzer tests** named `computes_nearest_rank_p95`, `reports_mean_and_p95_for_each_trial`, `reports_empty_latency_samples_as_unavailable`, `excludes_trials_with_too_few_deliveries`, `excludes_incomplete_trials_from_comparison`, `rejects_mixed_workload_configs`, `records_socketio_fallback_separately_from_websocket_trials`, `separates_host_runtime_or_source_fingerprint_groups`, `normalizes_cpu_and_bytes_per_1000_messages`, and `writes_stable_csv_columns`; run `cd messenger-backend; node --test scripts/phase10/results.test.mjs`; expected: new analyzer assertions fail before implementation.
- [ ] **Step 2: Implement `percentileNearestRank(samples, percentile)`** and `summarizeResults(runs)` to validate schema/version and identical workload fields. Require each successful steady-state trial to have exactly `clientCount * messagesPerClientPerSecond * measureSeconds` unique deliveries and latency samples; mark fewer/extra deliveries or samples incomplete and exclude them from comparison while retaining status/reason. Aggregate only runs sharing protocol version, workload, host/runtime/browser metadata, installed dependency versions, and benchmark-source fingerprint; list incompatible groups separately and never pool them. Separate Socket.IO polling fallback metrics from WebSocket steady-state metrics. For any other metric with no samples, return an explicit unavailable value, never zero.
- [ ] **Step 3: Implement deterministic CSV output** with fixed column order and units: comparison-group ID, transport, connected clients, trial count, delivered messages, mean/p95 latency ms, mean/p95 connection ms, Socket.IO namespace-connect/upgrade ms, setup bytes read/written, steady-state bytes read/written per 1,000 messages, recovery bytes read/written, CPU ms, CPU ms per 1,000 delivered messages, one-core percent (CPU microseconds divided by elapsed wall microseconds times 100), baseline/peak RSS MB, disconnect loss, duplicates, recovery ms, and excluded-trial count. Add the frontend `research:phase10:analyze` script as `node ../messenger-backend/scripts/phase10/results.mjs`.
- [ ] **Step 4: Run the pre-registered experiment** with a unique output generated by default, for example `cd frontend; npm run research:phase10 -- --normal-app-running true --background-load-note "Docker Desktop idle; normal stack running"`, then analyze saved raw runs with `npm run research:phase10:analyze -- --input ../docs/research/phase-10/results --output ../docs/research/phase-10/summary.csv`. Run each transport sequentially; retain failed-run status. Do not change workload after seeing results; if a defect requires a protocol change, increment the protocol version and repeat all affected configurations.
- [ ] **Step 5: Review generated artifacts** to confirm JSON and CSV contain only approved metadata and numeric metrics, all successful steady-state trials delivered exactly `clientCount * messagesPerClientPerSecond * measureSeconds` unique messages, all successful rows use identical config and repetitions, and every excluded run has a recorded reason. Keep raw run files immutable.

### Task 5: Document SwifTalk architecture, API, and realtime contracts

**Files:**
- Create/update: `docs/research/phase-10-report.md`
- Read: accepted `messenger-backend/src/**`, frontend API/realtime modules, and `messenger-backend/prisma/schema.prisma`

**Interfaces:**
- Produces: documentation diagrams and protocol references grounded in accepted source code, independent of benchmark-only routes.

- [ ] **Step 1: Add the architecture diagram** in Mermaid to `phase-10-report.md`: show Next.js, NestJS HTTP and Socket.IO, PostgreSQL persistence, Redis Presence, optional Phase 8 Socket.IO Adapter, and photo storage only if Phase 7 is accepted. Show the benchmark lab as a separate local-only system, not part of the product runtime.
- [ ] **Step 2: Add the ER diagram** from the accepted Prisma schema after completed schema phases; include every persisted entity/relation in scope and omit internal/generated fields that are not part of the conceptual data model. If Phase 7 is deferred, say the attachment entity is not included in the verified schema diagram.
- [ ] **Step 3: Document the real HTTP API and Socket.IO events** by reading controllers, DTOs, guards, gateway handlers, and tests. Record method/path, authentication and CSRF requirements, input/output shape, status/error behavior, event payloads, room authorization, ACK semantics, persistence-before-broadcast, and reconnect-history behavior. Do not infer or copy the benchmark routes into the product API section; include no real cookie/token values.
- [ ] **Step 4: Add sequence diagrams** for the accepted real message path (persist, broadcast, acknowledge/read) and the three benchmark paths (Socket.IO, SSE+POST, long-poll+POST), including the shared history recovery call after disconnect. Mark the latter as benchmark behavior only.
- [ ] **Step 5: Add an architecture/reliability section** describing Redis Presence as current shared online state with durable `lastSeenAt` in PostgreSQL, and Redis Adapter as cross-instance transient fan-out. Cite the actual Phase 8 evidence if present; otherwise label Adapter operation and measurements as not completed, not as an observed result.

### Task 6: Write the comparison and close Phase 10

**Files:**
- Modify: `docs/research/phase-10-report.md`
- Create/update: `README.md`, `frontend/README.md`, `messenger-backend/README.md`
- Modify: `docs/SWIFTALK-MVP-ROADMAP.md`

**Interfaces:**
- Consumes: protocol, validated raw results, summary CSV, accepted application contracts, and optional Phase 8 evidence.
- Produces: a traceable report with measured results and an accurate phase status.

- [ ] **Step 1: Add the comparison table** to the report from generated CSV values: mean/p95 delivery latency, connection and Socket.IO upgrade time, network bytes, server CPU/RSS, disconnect/reconnect observations, bidirectional pattern, and implementation-complexity evidence. Keep units and workload alongside the table; distinguish measured values from qualitative assessment.
- [ ] **Step 2: Score implementation complexity with a stated rubric** using the isolated implementations: client/server code surface, setup steps, directionality, reconnect/error handling, and added dependency/runtime requirements. Record observed implementation time and changed-line count as supporting context only; do not treat LOC or time as a universal quality score.
- [ ] **Step 3: Write the results discussion and limitations**: explain results only where raw data supports them, report variance and excluded trials, distinguish loopback transport-lab behavior from real application/database/network performance, note that the lab's memory journal is not durable, and do not claim SSE or long polling were integrated into the product.
- [ ] **Step 4: Add official technical references** for Socket.IO transport/upgrade behavior, the browser EventSource/SSE contract, HTTP long polling, and the Node measurement APIs. Use sources to explain protocol semantics, not as substitutes for the experiment's own measurements.
- [ ] **Step 5: Update the three README files** with the isolated benchmark command, prerequisites, result/protocol/report links, and a reminder that benchmark startup uses loopback and synthetic data only.
- [ ] **Step 6: Update the roadmap** with Phase 10's verified report/experiment completion and separately mark Research Extension complete only if its Phase 8 evidence exists and the report contains those observed results. Do not mark MVP Core readiness as dependent on Phase 10.
- [ ] **Step 7: Run final checks**: from `messenger-backend`, run `npm run test:research:phase10`, `(Get-ChildItem scripts/phase10 -Filter *.mjs).FullName | ForEach-Object { node --check $_ }`, `npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`, and `npm run build`; use `node --check` for `.mjs` because the existing backend ESLint config sets `sourceType: 'commonjs'`. From `frontend`, run `npm run test:e2e:install` only if Chromium is not already installed, `npm run research:phase10:analyze -- --input ../docs/research/phase-10/results --output ../docs/research/phase-10/summary.csv`, `npm run lint`, and `npm run build`. Expected: harness tests, syntax checks, lint, builds, analyzer, and one repeatable benchmark run pass without changing the normal Compose app or its data.
- [ ] **Step 8: Review and commit Phase 10-owned files** after confirming report claims map to raw results or accepted source, no secrets/payloads/unrelated changes are staged, and optional Phase 8 status is accurate.

## Completion Criteria

- The protocol is written before measurements and fixes workload, payload, metric definitions, run counts, and exclusion rules.
- Socket.IO, SSE, and standalone long polling deliver the same synthetic message contract through an isolated loopback benchmark server; the app's public API, default transport, database, Redis, and uploads remain unchanged.
- Each accepted run contains 2- and 4-client trials with the specified warm-up, duration, rate, and repetitions, plus reconnect trials; the small cap is justified by browser HTTP/1.1 connection slots and explicitly limits claims to a small-client loopback experiment. Incomplete/mixed runs are labeled and excluded rather than silently merged.
- Raw results and generated summaries include mean/p95 delivery and connection measurements, traffic bytes, server CPU/RSS, interruption loss/duplicates, and shared history-recovery outcomes with units and host metadata.
- Architecture, ER, and sequence diagrams plus HTTP API/Socket.IO event descriptions match accepted source code; benchmark-only routes are clearly separated.
- The report contains an evidence-backed comparison table, complexity rubric, limitations, official references, Redis Presence explanation, and an accurate optional Phase 8 Adapter status.
- README and roadmap point to the report and only claim observed completion. Phase 10 and optional Research Extension findings do not gate MVP Core.

## Recovery

- If a transport trial fails or never reaches its required negotiated mode, preserve the raw failure record, exclude it from steady-state comparison, and diagnose the runner/server before rerunning the unchanged protocol.
- If a benchmark run is interrupted, leave its file marked incomplete; never overwrite it or combine it with a successful run. Use a new run ID for retries.
- If a protocol/config change is necessary after results exist, increment the protocol schema/version, preserve prior raw data, and rerun every affected transport/client-count case before updating the report.
- If the benchmark server collides with another local service, use its ephemeral loopback port; do not stop the normal app or change its Compose ports/data.
- If Phase 8 is incomplete, keep Adapter claims descriptive and mark Research Extension incomplete; do not infer cross-instance results from a diagram or from single-instance transport measurements.

## References

- `docs/SWIFTALK-MVP-ROADMAP.md`
- `docs/superpowers/plans/2026-11-26-phase-4-realtime-messaging.md`
- `docs/superpowers/plans/2026-11-26-phase-5-redis-presence.md`
- `docs/superpowers/plans/2026-11-30-phase-6-statuses-and-user-experience.md`
- `docs/superpowers/plans/2026-11-30-phase-7-photo-attachments.md`
- `docs/superpowers/plans/2026-11-30-phase-8-redis-adapter-scaling.md`
- `docs/superpowers/plans/2026-11-30-phase-9-testing-stabilization.md`
- [Socket.IO: How it works](https://socket.io/docs/v4/how-it-works/)
- [Socket.IO client options](https://socket.io/docs/v4/client-options/)
- [MDN: Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- [RFC 6202: Known Issues and Best Practices for the Use of Long Polling and Streaming](https://www.rfc-editor.org/rfc/rfc6202)
- [Node.js v22: Net API](https://nodejs.org/docs/latest-v22.x/api/net.html)
- [Node.js v22: Performance hooks](https://nodejs.org/docs/latest-v22.x/api/perf_hooks.html)
