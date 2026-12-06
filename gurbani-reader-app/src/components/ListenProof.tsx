// Stage 0 listening test. A plain screen with one Listen button and a written report.
// It is a proof for the owner's phone, not part of the redesign.

import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { corpusGateway } from "../lib/gateway";
import { defaultSearchFilters } from "../lib/filters";
import { heardConfidence, identifyHeard, type HeardCandidate } from "../lib/heard-match";
import {
  BEEP_LABELS,
  PROOF_CAP_MS,
  PROOF_FIRST_MS,
  PROOF_RECHECK_MS,
  RIGHT_LABELS,
  TRIED_LABELS,
  formatProofReport,
  keepListening,
  segmentsSoFar,
  summariseAndroidEvents,
  type IosListen,
  type ProofCandidate,
  type ProofCheck,
  type ProofEvent,
  type ProofReport,
  type ProofVerdict,
} from "../lib/listen-proof";
import { formatListenTrace, transcriptsFromSegments } from "../lib/voice-routing";
import {
  activeVoiceRoute,
  androidListenWithLog,
  lastListenSteps,
  listenForSearch,
  resetVoiceRoutes,
  stopVoiceSearch,
} from "../lib/voice-search";
import type { CorpusSearchResult } from "../types";
import "./listen-proof.css";

const BUILD = "stage 0 test build 2";
const STORE_KEY = "shabad-sojhi:stage0-listening-reports:v1";
const KEEP = 30;

interface Matched {
  verdict: ProofVerdict;
  top: string;
  candidates: ProofCandidate[];
}

async function matchHeard(transcripts: string[]): Promise<Matched> {
  const heard = transcripts.filter(Boolean);
  if (!heard.length) return { verdict: "nothing", top: "", candidates: [] };
  const ranked: HeardCandidate<CorpusSearchResult>[] = await identifyHeard(
    heard,
    async (window) =>
      (await corpusGateway.searchCorpus(window, defaultSearchFilters, 20, "auto", { heard: true })).results,
    5,
  );
  const candidates = ranked.map((candidate, index) => ({
    textUnitId: candidate.textUnitId,
    lineId: candidate.best.lineId,
    gurmukhi: candidate.best.gurmukhi,
    subtitle: candidate.best.subtitle,
    verdict: heardConfidence(candidate, ranked[index === 0 ? 1 : 0]) as ProofVerdict,
    windows: candidate.windows,
    windowsSearched: candidate.windowsSearched,
  }));
  return {
    verdict: candidates[0]?.verdict ?? "nothing",
    top: candidates[0]?.gurmukhi ?? "",
    candidates,
  };
}

function loadReports(): ProofReport[] {
  try {
    const stored = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]") as ProofReport[];
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function saveReports(reports: ProofReport[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(reports.slice(0, KEEP)));
  } catch {
    // Storage full or unavailable: the report still shows on screen.
  }
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function ListenProof({
  close,
  openSabad,
}: {
  close: () => void;
  openSabad: (id: string, lineId?: string | null) => Promise<void>;
}) {
  const platform = Capacitor.getPlatform();
  const [tried, setTried] = useState<keyof typeof TRIED_LABELS>("keertan");
  const [listening, setListening] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState("");
  const [reports, setReports] = useState<ProofReport[]>(loadReports);
  const [typed, setTyped] = useState("");
  const [copied, setCopied] = useState("");
  const running = useRef(false);
  const stopAsked = useRef(false);

  useEffect(
    () => () => {
      void stopVoiceSearch();
    },
    [],
  );
  useEffect(() => {
    if (!listening) return;
    const startedAt = Date.now();
    const tick = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 250);
    return () => clearInterval(tick);
  }, [listening]);

  const keep = (report: ProofReport) =>
    setReports((current) => {
      const next = [report, ...current.filter((row) => row.id !== report.id)].slice(0, KEEP);
      saveReports(next);
      return next;
    });
  const answer = (id: string, change: Partial<ProofReport>) =>
    setReports((current) => {
      const next = current.map((row) => (row.id === id ? { ...row, ...change } : row));
      saveReports(next);
      return next;
    });

  const blank = (): ProofReport => ({
    id: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    build: BUILD,
    platform: platform === "android" ? "Android" : platform === "ios" ? "iPhone" : "Preview (no microphone)",
    device: navigator.userAgent.replace(/^Mozilla\/5\.0 \(([^)]*)\).*$/u, "$1"),
    tried,
    checks: [],
    heard: [],
    candidates: [],
    failure: "",
  });

  /** Android: one listen with the phone's own recogniser, watched as it happens. */
  const runAndroid = async (report: ProofReport) => {
    const events: ProofEvent[] = [];
    const startedAt = Date.now();
    let finished = false;
    // A second lock on the 30-second limit, in case the phone side does not stop by itself.
    const safety = setTimeout(() => void stopVoiceSearch(), PROOF_CAP_MS + 500);
    const session = androidListenWithLog(PROOF_CAP_MS, (event) => {
      if (event.type !== "level") events.push(event);
    }).finally(() => {
      finished = true;
    });
    const watcher = (async () => {
      for (let at = PROOF_FIRST_MS; at < PROOF_CAP_MS; at += PROOF_RECHECK_MS) {
        while (!finished && Date.now() - startedAt < at) await wait(100);
        if (finished || stopAsked.current) return;
        setStatus("Checking what has been heard so far…");
        const matched = await matchHeard(transcriptsFromSegments(segmentsSoFar(events)));
        if (finished) return;
        const atMs = Date.now() - startedAt;
        report.checks.push({ atMs, verdict: matched.verdict, top: matched.top });
        if (!keepListening(matched.verdict, atMs)) {
          await stopVoiceSearch();
          return;
        }
        setStatus("Not sure yet, so listening a little longer. It stops by itself at 30 seconds.");
      }
    })();
    const result = await session;
    clearTimeout(safety);
    await watcher;
    report.android = summariseAndroidEvents(events);
    report.failure = result.failure;
    const fromEvents = transcriptsFromSegments(segmentsSoFar(events));
    const fromResult = transcriptsFromSegments(result.segments);
    report.heard = fromResult.length ? fromResult : fromEvents;
  };

  /** iPhone: record, send and reply, each step named. A second listen only when unsure. */
  const runIos = async (report: ProofReport) => {
    report.ios = [];
    let used = 0;
    const heardParts: string[][] = [];
    while (used < PROOF_CAP_MS && !stopAsked.current) {
      const length = Math.min(PROOF_FIRST_MS, PROOF_CAP_MS - used);
      const listen: IosListen = { steps: [], stepsText: "", heard: [], error: "", route: "" };
      resetVoiceRoutes();
      try {
        listen.heard = await listenForSearch("pa-IN", { maxDurationMs: length, source: "nearby-audio" });
        listen.route = activeVoiceRoute();
      } catch (reason) {
        listen.error = reason instanceof Error ? reason.message : String(reason);
      }
      listen.steps = lastListenSteps();
      listen.stepsText = formatListenTrace(lastListenSteps());
      report.ios.push(listen);
      used += length;
      if (listen.heard.length) heardParts.push(listen.heard);
      // A step that failed outright is the finding: listening again would only repeat it.
      const brokenStep = listen.steps.some((step) => !step.ok && step.step !== "reply");
      if (brokenStep || (listen.error && !listen.steps.length)) {
        report.failure = listen.error;
        break;
      }
      setStatus("Checking what was heard…");
      report.heard = transcriptsFromSegments(heardParts);
      const matched = await matchHeard(report.heard);
      report.checks.push({ atMs: used, verdict: matched.verdict, top: matched.top } satisfies ProofCheck);
      if (!keepListening(matched.verdict, used)) break;
      setStatus("Not sure yet, so listening once more. It stops by itself.");
    }
  };

  const listen = async () => {
    if (running.current) {
      stopAsked.current = true;
      await stopVoiceSearch();
      return;
    }
    running.current = true;
    stopAsked.current = false;
    setListening(true);
    setElapsed(0);
    setStatus("Listening for 15 seconds. Hold the phone towards the sound.");
    const report = blank();
    try {
      if (platform === "android") await runAndroid(report);
      else if (platform === "ios") await runIos(report);
      else {
        report.heard = typed.trim() ? [typed.trim()] : [];
        report.failure = report.heard.length
          ? ""
          : "This preview has no microphone. Type some words above to try the matcher.";
      }
      setListening(false);
      setStatus("Matching what was heard…");
      const matched = await matchHeard(report.heard);
      report.candidates = matched.candidates;
    } catch (reason) {
      report.failure = reason instanceof Error ? reason.message : String(reason);
    } finally {
      await stopVoiceSearch().catch(() => undefined);
      running.current = false;
      setListening(false);
      setStatus("");
      keep(report);
    }
  };

  const latest = reports[0];
  const allText = reports.map(formatProofReport).join("\n\n────────────\n\n");
  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${label} copied.`);
    } catch {
      setCopied("Copying is not allowed here. Use Send instead.");
    }
  };
  const send = async (text: string) => {
    try {
      await Share.share({ title: "Shabad Sojhi listening test", text });
    } catch {
      await copy(text, "Report");
    }
  };

  return (
    <div className="listen-proof" role="dialog" aria-label="Listening test">
      <header>
        <b>Listening test</b>
        <button className="secondary" onClick={close} disabled={listening}>
          Close
        </button>
      </header>
      <p className="proof-note">
        One listen of 15 seconds. It carries on only if it is unsure, and always stops by
        itself at 30 seconds. No sound is kept. The written reports stay on this phone until
        you clear them.
      </p>
      <fieldset disabled={listening}>
        <legend>What are you trying?</legend>
        {(Object.keys(TRIED_LABELS) as Array<keyof typeof TRIED_LABELS>).map((key) => (
          <button
            key={key}
            className={tried === key ? "" : "secondary"}
            aria-pressed={tried === key}
            onClick={() => setTried(key)}
          >
            {TRIED_LABELS[key]}
          </button>
        ))}
      </fieldset>
      {platform === "web" && (
        <label className="proof-typed">
          Preview only: words to treat as heard
          <input value={typed} onChange={(event) => setTyped(event.target.value)} />
        </label>
      )}
      <button className="proof-listen" onClick={() => void listen()}>
        {listening ? `Listening… ${elapsed} s (tap to stop)` : "Listen"}
      </button>
      {status && (
        <p className="proof-status" role="status">
          {status}
        </p>
      )}

      {latest && !listening && (
        <section className="proof-report">
          <h2>Report</h2>
          <div className="proof-question">
            <span>Did the phone beep?</span>
            {(Object.keys(BEEP_LABELS) as Array<keyof typeof BEEP_LABELS>).map((key) => (
              <button
                key={key}
                className={latest.beep === key ? "" : "secondary"}
                aria-pressed={latest.beep === key}
                onClick={() => answer(latest.id, { beep: key })}
              >
                {BEEP_LABELS[key]}
              </button>
            ))}
          </div>
          <div className="proof-question">
            <span>Was the right Shabad shown?</span>
            {(Object.keys(RIGHT_LABELS) as Array<keyof typeof RIGHT_LABELS>).map((key) => (
              <button
                key={key}
                className={latest.right === key ? "" : "secondary"}
                aria-pressed={latest.right === key}
                onClick={() => answer(latest.id, { right: key })}
              >
                {RIGHT_LABELS[key]}
              </button>
            ))}
          </div>
          {latest.candidates.length > 0 && (
            <div className="saved-list">
              {latest.candidates.map((row) => (
                <button
                  key={row.textUnitId}
                  onClick={() => {
                    close();
                    void openSabad(row.textUnitId, row.lineId);
                  }}
                >
                  <span className="gurmukhi">{row.gurmukhi}</span>
                  <small>{row.subtitle}</small>
                </button>
              ))}
            </div>
          )}
          <pre>{formatProofReport(latest)}</pre>
          <div className="proof-actions">
            <button onClick={() => void send(formatProofReport(latest))}>Send this report</button>
            <button className="secondary" onClick={() => void copy(formatProofReport(latest), "Report")}>
              Copy
            </button>
          </div>
        </section>
      )}

      {reports.length > 0 && !listening && (
        <section className="proof-report">
          <h2>All reports on this phone ({reports.length})</h2>
          <div className="proof-actions">
            <button onClick={() => void send(allText)}>Send all</button>
            <button className="secondary" onClick={() => void copy(allText, "All reports")}>
              Copy all
            </button>
            <button
              className="secondary"
              onClick={() => {
                if (!window.confirm("Clear every listening report from this phone?")) return;
                saveReports([]);
                setReports([]);
              }}
            >
              Clear all
            </button>
          </div>
          {copied && <p className="proof-status">{copied}</p>}
          {reports.slice(1).map((row) => (
            <details key={row.id}>
              <summary>
                {new Date(row.startedAt).toLocaleTimeString("en-GB")} · {TRIED_LABELS[row.tried]}
              </summary>
              <pre>{formatProofReport(row)}</pre>
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
