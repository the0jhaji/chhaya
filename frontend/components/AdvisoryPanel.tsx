"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, askSimulationQuestion, generateBriefing } from "@/lib/api";
import type { Briefing, SimulationResult } from "@/lib/types";

type Message = { question: string; answer: string };
type Props = { result: SimulationResult | null };

const sections: [keyof Briefing, string][] = [
  ["key_observations", "Key observations"], ["patterns", "Patterns"],
  ["entity_observations", "Entities"], ["metric_interpretation", "Metric interpretation"],
  ["anomalies", "Anomalies"], ["limitations", "Limitations"],
  ["key_considerations", "Key considerations"], ["further_investigation", "Further investigation"],
];

export default function AdvisoryPanel({ result }: Props) {
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    requestId.current += 1;
    setBriefing(null);
    setMessages([]);
    setError("");
    setBusy(false);
  }, [result?.simulation_id]);

  async function generate() {
    if (!result) return;
    const activeRequest = ++requestId.current;
    setBusy(true); setError("");
    try {
      const response = await generateBriefing(result.simulation_id);
      if (activeRequest === requestId.current) setBriefing(response);
    } catch (cause) {
      if (activeRequest === requestId.current) setError(cause instanceof ApiError ? cause.message : "Could not generate briefing.");
    } finally { if (activeRequest === requestId.current) setBusy(false); }
  }

  async function ask(event: React.FormEvent) {
    event.preventDefault();
    if (!result || !question.trim()) return;
    const activeRequest = ++requestId.current;
    const asked = question.trim(); setQuestion(""); setBusy(true); setError("");
    try {
      const answer = await askSimulationQuestion(result.simulation_id, asked);
      if (activeRequest === requestId.current) setMessages((items) => [...items.slice(-29), { question: asked, answer: answer.answer }]);
    } catch (cause) {
      if (activeRequest === requestId.current) setError(cause instanceof ApiError ? cause.message : "Could not answer this question.");
    } finally { if (activeRequest === requestId.current) setBusy(false); }
  }

  return <section className="advisory-panel">
    <header className="advisory-head"><div><h2>AI simulation advisor</h2><p className="muted">Interpretation of fictional, synthetic simulation data</p></div>
      <button type="button" disabled={!result || busy} onClick={() => void generate()}>{busy ? "Working…" : briefing ? "Regenerate briefing" : "Generate briefing"}</button>
    </header>
    {!result ? <p className="muted">Run a simulation to request a grounded briefing or ask a question.</p> : null}
    {error ? <p className="advisory-error" role="alert">{error}</p> : null}
    {briefing ? <div className="advisory-content">
      <article><h3>Executive summary</h3><p>{briefing.executive_summary}</p><h3>Event summary</h3><p>{briefing.event_summary}</p><h3>Confidence and uncertainty</h3><p>{briefing.confidence_interpretation}</p></article>
      {sections.map(([key, label]) => <article key={key}><h3>{label}</h3>{(briefing[key] as string[]).length ? <ul>{(briefing[key] as string[]).map((item, i) => <li key={i}>{item}</li>)}</ul> : <p className="muted">No specific observation reported.</p>}</article>)}
      <p className="advisory-note">Backend metrics are calculated simulation results. This briefing is AI interpretation, not real-world observation.</p>
    </div> : null}
    <form className="advisory-question" onSubmit={(event) => void ask(event)}>
      <input aria-label="Ask about this simulation" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={1000} placeholder="Ask about these simulation results…" disabled={!result || busy} />
      <button type="submit" disabled={!result || busy || !question.trim()}>Ask</button>
    </form>
    {messages.map((item, index) => <article className="advisory-message" key={index}><strong>You</strong><p>{item.question}</p><strong>Advisor</strong><p>{item.answer}</p></article>)}
  </section>;
}
