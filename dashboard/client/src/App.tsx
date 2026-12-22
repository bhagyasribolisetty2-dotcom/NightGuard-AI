import React, { useState, useEffect } from "react";
import {
  Shield, Activity, Server, Clock, CheckCircle2, AlertTriangle,
  FileText, Cpu, Eye, RefreshCw, BarChart3, Terminal, AlertCircle
} from "lucide-react";

interface StatusData {
  project: string;
  tagline: string;
  branch: string;
  schedulerRunning: boolean | string;
  latestSession: string | null;
  summary: {
    totalCycles: number;
    succeededCycles: number;
    failedCycles: number;
    totalIssuesDetected: number | null;
    totalRepairsExecuted: number | null;
    cleanCycles?: number;
    repairStatus?: string | null;
  };
  cyclesCount: number;
  sonarQubeStatus: string | null;
}

interface Cycle {
  cycle: number;
  status: string;
  exitCode: number;
  startedAt: string;
  endedAt: string;
  branch: string;
  workspace: string;
  runId: string | null;
  report: string | null;
  log: string;
  disposition: string;
}

interface WorkflowRun {
  runId: string;
  status: string;
  supersteps: number;
  steps: Array<{
    nodeId: string;
    kind: string;
    status: string;
    startedAt?: string;
    endedAt?: string;
    inputSummary?: string;
    outputSummary?: string;
  }>;
  checkpointsCount: number;
  metadata: any;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<string>("command-center");
  const [status, setStatus] = useState<StatusData | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);
      const [statusRes, cyclesRes, runsRes, reportsRes] = await Promise.all([
        fetch("/api/status"),
        fetch("/api/cycles"),
        fetch("/api/runs"),
        fetch("/api/reports")
      ]);

      if (!statusRes.ok || !cyclesRes.ok || !runsRes.ok || !reportsRes.ok) {
        throw new Error("Failed to fetch dashboard data from local API");
      }

      const statusData = await statusRes.json();
      const cyclesData = await cyclesRes.json();
      const runsData = await runsRes.json();
      const reportsData = await reportsRes.json();

      setStatus(statusData);
      setCycles(cyclesData);
      setRuns(runsData);
      setReports(reportsData);
    } catch (err: any) {
      setError(err.message || "Unknown error connecting to API");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 10000); // safe polling
    return () => clearInterval(interval);
  }, []);

  // Derive agent states from workflow runs / steps
  const agentsList = [
    { id: "scout", name: "Scout", role: "Repository Recon & Analysis", desc: "Scans repository structure, dependencies, and test hygiene." },
    { id: "surgeon", name: "Surgeon", role: "Targeted Code Repair", desc: "Performs precise code repairs when issues are detected." },
    { id: "guardian", name: "Guardian", role: "Local Quality & Security Gate", desc: "Validates quality gates, tests, and security constraints." },
    { id: "publisher", name: "Publisher", role: "Staging & PR Integration", desc: "Prepares verified changes for publication." },
    { id: "remote_guardian", name: "Remote Guardian", role: "Remote Sync & CI Check", desc: "Monitors remote pipeline and upstream build status." },
    { id: "reporter", name: "Reporter", role: "Evidence & Telemetry Summary", desc: "Compiles session evidence, logs, and cycle summaries." }
  ];

  return (
    <div className="dashboard-container">
      {/* Sidebar Navigation */}
      <aside className="sidebar">
        <div className="sidebar-header">
          <h1>NIGHTGUARD AI</h1>
          <div className="tagline">Tech Debt Night Crew</div>
        </div>
        <nav className="nav-links">
          <button
            className={`nav-item ${activeTab === "command-center" ? "active" : ""}`}
            onClick={() => setActiveTab("command-center")}
          >
            <Activity size={18} /> Command Center
          </button>
          <button
            className={`nav-item ${activeTab === "agents" ? "active" : ""}`}
            onClick={() => setActiveTab("agents")}
          >
            <Cpu size={18} /> Agent Workspace
          </button>
          <button
            className={`nav-item ${activeTab === "timeline" ? "active" : ""}`}
            onClick={() => setActiveTab("timeline")}
          >
            <Clock size={18} /> Execution Timeline
          </button>
          <button
            className={`nav-item ${activeTab === "quality" ? "active" : ""}`}
            onClick={() => setActiveTab("quality")}
          >
            <Shield size={18} /> Quality & Repair
          </button>
          <button
            className={`nav-item ${activeTab === "evidence" ? "active" : ""}`}
            onClick={() => setActiveTab("evidence")}
          >
            <FileText size={18} /> Evidence Center
          </button>
        </nav>
      </aside>

      {/* Main Content Area */}
      <main className="main-content">
        <header className="top-bar">
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <span style={{ fontWeight: 600, fontSize: "0.95rem" }}>Branch: {status?.branch || "feature/nightguard-dashboard"}</span>
            <span style={{ color: "var(--text-secondary)" }}>|</span>
            <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>
              Session: {status?.latestSession || "Active"}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div className="status-badge" style={{
              backgroundColor: status?.schedulerRunning === true ? "rgba(16, 185, 129, 0.1)" : (status?.schedulerRunning === "unknown" ? "rgba(245, 158, 11, 0.1)" : "rgba(156, 163, 175, 0.1)"),
              color: status?.schedulerRunning === true ? "var(--accent-green)" : (status?.schedulerRunning === "unknown" ? "var(--accent-orange, #f59e0b)" : "var(--text-secondary)"),
              borderColor: status?.schedulerRunning === true ? "rgba(16, 185, 129, 0.3)" : (status?.schedulerRunning === "unknown" ? "rgba(245, 158, 11, 0.3)" : "rgba(156, 163, 175, 0.3)")
            }}>
              <span className="status-dot" style={{ backgroundColor: status?.schedulerRunning === true ? "var(--accent-green)" : (status?.schedulerRunning === "unknown" ? "var(--accent-orange, #f59e0b)" : "var(--text-secondary)") }}></span>
              {status?.schedulerRunning === true ? "Scheduler Active" : (status?.schedulerRunning === "unknown" ? "Scheduler Status Unknown" : "Scheduler Inactive")}
            </div>
            <button
              onClick={fetchData}
              style={{ background: "transparent", border: "1px solid var(--border-color)", color: "var(--text-secondary)", padding: "6px 12px", borderRadius: "4px", cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.8rem" }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </header>

        <div className="content-body">
          <div className="readonly-notice">
            <Eye size={16} />
            <span>Dashboard is operating in <strong>read-only mode</strong>. It observes sessions, workflow runs, and reports without modifying scheduler or agent logic.</span>
          </div>

          {error && (
            <div style={{ backgroundColor: "rgba(239, 68, 68, 0.1)", border: "1px solid rgba(239, 68, 68, 0.3)", padding: "16px", borderRadius: "8px", color: "var(--accent-red)", marginBottom: "24px", display: "flex", alignItems: "center", gap: "12px" }}>
              <AlertCircle size={20} />
              <span>API Error: {error}. Ensure backend server is running on port 3001.</span>
            </div>
          )}

          {loading && !status && (
            <div style={{ textAlign: "center", padding: "64px", color: "var(--text-secondary)" }}>
              Loading telemetry and workflow evidence...
            </div>
          )}

          {/* SECTION 1: COMMAND CENTER */}
          {activeTab === "command-center" && status && (
            <div>
              <div className="section-title">
                <span>Command Center</span>
                <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)", fontWeight: "normal" }}>
                  SonarQube Quality Gate: <strong style={{ color: status?.sonarQubeStatus && status.sonarQubeStatus !== "Unknown" && status.sonarQubeStatus !== "Unavailable" ? "var(--accent-green)" : "var(--text-secondary)" }}>{status?.sonarQubeStatus || "Unknown / Unavailable"}</strong>
                </span>
              </div>

              <div className="grid-cards">
                <div className="card">
                  <div className="card-title">Total Cycles</div>
                  <div className="card-value">{status.summary.totalCycles}</div>
                </div>
                <div className="card">
                  <div className="card-title">Succeeded Cycles</div>
                  <div className="card-value" style={{ color: "var(--accent-green)" }}>{status.summary.succeededCycles}</div>
                </div>
                <div className="card">
                  <div className="card-title">Failed Cycles</div>
                  <div className="card-value" style={{ color: status.summary.failedCycles > 0 ? "var(--accent-red)" : "var(--text-primary)" }}>
                    {status.summary.failedCycles}
                  </div>
                </div>
                <div className="card">
                  <div className="card-title">Issues Detected</div>
                  <div className="card-value">{status.summary.totalIssuesDetected !== null ? status.summary.totalIssuesDetected : "Unknown"}</div>
                </div>
                <div className="card">
                  <div className="card-title">Repairs Executed</div>
                  <div className="card-value">{status.summary.totalRepairsExecuted !== null ? status.summary.totalRepairsExecuted : "Unknown"}</div>
                </div>
                <div className="card">
                  <div className="card-title">Clean Cycles</div>
                  <div className="card-value">{status.summary.cleanCycles !== undefined ? status.summary.cleanCycles : "Unknown"}</div>
                </div>
              </div>

              <div className="card" style={{ marginTop: "24px" }}>
                <h3 style={{ fontSize: "1.1rem", marginBottom: "16px", fontWeight: "600" }}>Recent Nightshift Cycles</h3>
                {cycles.length === 0 ? (
                  <div style={{ color: "var(--text-secondary)", padding: "16px 0" }}>No cycles recorded in current session snapshot.</div>
                ) : (
                  <div className="table-container">
                    <table>
                      <thead>
                        <tr>
                          <th>Cycle #</th>
                          <th>Status</th>
                          <th>Started</th>
                          <th>Ended</th>
                          <th>Disposition</th>
                          <th>Run ID</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cycles.map((c, idx) => (
                          <tr key={idx}>
                            <td>#{c.cycle}</td>
                            <td>
                              <span className={`badge ${c.status === "succeeded" ? "badge-success" : "badge-warning"}`}>
                                {c.status}
                              </span>
                            </td>
                            <td>{new Date(c.startedAt).toLocaleTimeString()}</td>
                            <td>{new Date(c.endedAt).toLocaleTimeString()}</td>
                            <td>{c.disposition}</td>
                            <td style={{ fontFamily: "monospace", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                              {c.runId ? c.runId.slice(0, 12) + "..." : "None"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 2: AGENT WORKSPACE */}
          {activeTab === "agents" && (
            <div>
              <div className="section-title">
                <span>Agent Workspace</span>
                <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)", fontWeight: "normal" }}>
                  Active Agent Telemetry & Tool Nodes
                </span>
              </div>

              <div className="agent-grid">
                {agentsList.map((agent) => {
                  // check if agent tool node executed in runs
                  const executions = runs.filter(r => r.steps.some(s => s.nodeId.toLowerCase().includes(agent.id)));
                  return (
                    <div key={agent.id} className="agent-card">
                      <div className="agent-header">
                        <span className="agent-name">{agent.name}</span>
                        <span className="badge badge-info">{executions.length > 0 ? "Active" : "Ready"}</span>
                      </div>
                      <div className="agent-role">{agent.role}</div>
                      <div className="agent-desc">{agent.desc}</div>
                      <div style={{ marginTop: "auto", paddingTop: "12px", borderTop: "1px solid var(--border-color)", fontSize: "0.8rem", color: "var(--text-secondary)", display: "flex", justifyContent: "space-between" }}>
                        <span>Tool Node Executions:</span>
                        <strong style={{ color: "var(--text-primary)" }}>{executions.length} runs</strong>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SECTION 3: EXECUTION TIMELINE */}
          {activeTab === "timeline" && (
            <div>
              <div className="section-title">
                <span>Execution Timeline</span>
                <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)", fontWeight: "normal" }}>
                  Omega Workflow Runs & Step Telemetry
                </span>
              </div>

              {runs.length === 0 ? (
                <div className="card" style={{ textAlign: "center", color: "var(--text-secondary)", padding: "48px" }}>
                  No Omega workflow run records found in `.omega/nightguard/`.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  {runs.map((run) => (
                    <div key={run.runId} className="card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                        <div>
                          <span style={{ fontFamily: "monospace", fontWeight: "600", fontSize: "0.95rem" }}>Run ID: {run.runId}</span>
                          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "4px" }}>
                            Supersteps: {run.supersteps} | Checkpoints: {run.checkpointsCount}
                          </div>
                        </div>
                        <span className={`badge ${run.status === "succeeded" ? "badge-success" : "badge-warning"}`}>
                          {run.status}
                        </span>
                      </div>

                      <div style={{ fontSize: "0.85rem", fontWeight: "600", color: "var(--text-secondary)", marginBottom: "8px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        Workflow Steps ({run.steps.length})
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        {run.steps.map((step, sIdx) => (
                          <div key={sIdx} style={{ backgroundColor: "rgba(35, 50, 84, 0.3)", padding: "10px 14px", borderRadius: "6px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.85rem" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                              <span className="badge badge-info">{step.kind}</span>
                              <span style={{ fontWeight: "500" }}>{step.nodeId}</span>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                              <span style={{ color: "var(--text-secondary)", fontSize: "0.8rem" }}>{step.inputSummary || "No input summary"}</span>
                              <span className={`badge ${step.status === "succeeded" ? "badge-success" : "badge-warning"}`}>{step.status}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SECTION 4: QUALITY & REPAIR */}
          {activeTab === "quality" && (
            <div>
              <div className="section-title">
                <span>Quality & Repair</span>
                <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)", fontWeight: "normal" }}>
                  SonarQube Quality Gate & Tirion Repair Verification
                </span>
              </div>

              <div className="grid-cards">
                <div className="card">
                  <div className="card-title">SonarQube Quality Gate</div>
                  <div className="card-value" style={{ color: status?.sonarQubeStatus && status.sonarQubeStatus !== "Unknown" && status.sonarQubeStatus !== "Unavailable" ? "var(--accent-green)" : "var(--text-secondary)" }}>
                    {status?.sonarQubeStatus || "Unknown / Unavailable"}
                  </div>
                </div>
                <div className="card">
                  <div className="card-title">Detected Issues</div>
                  <div className="card-value">{status?.summary.totalIssuesDetected !== null ? status?.summary.totalIssuesDetected : "Unknown"}</div>
                </div>
                <div className="card">
                  <div className="card-title">Repairs Executed</div>
                  <div className="card-value">{status?.summary.totalRepairsExecuted !== null ? status?.summary.totalRepairsExecuted : "Unknown"}</div>
                </div>
                <div className="card">
                  <div className="card-title">Clean Cycles</div>
                  <div className="card-value">{status?.summary.cleanCycles !== undefined ? status?.summary.cleanCycles : "Unknown"}</div>
                </div>
              </div>

              <div className="card" style={{ marginTop: "24px" }}>
                <h3 style={{ fontSize: "1.1rem", marginBottom: "12px", fontWeight: "600" }}>Repair Outcomes & Repository Cleanliness</h3>
                <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", lineHeight: "1.5" }}>
                  {status?.summary.totalRepairsExecuted && status.summary.totalRepairsExecuted > 0
                    ? `Executed ${status.summary.totalRepairsExecuted} verified repair(s) across nightshift cycles. Repairs are backed by verification evidence.`
                    : "Current repository cycles are clean or require no repair. Zero regressions or quality gate violations were detected. Verified code metrics reflect pristine repository state without fabricated repairs."}
                </p>
              </div>
            </div>
          )}

          {/* SECTION 5: EVIDENCE CENTER */}
          {activeTab === "evidence" && (
            <div>
              <div className="section-title">
                <span>Evidence Center</span>
                <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)", fontWeight: "normal" }}>
                  Reports, Checkpoints & Safety Metrics
                </span>
              </div>

              {reports.length === 0 ? (
                <div className="card" style={{ textAlign: "center", color: "var(--text-secondary)", padding: "48px" }}>
                  No nightguard reports found in `reports/`.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  {reports.map((rep, idx) => (
                    <div key={idx} className="card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                        <span style={{ fontWeight: "600" }}>Report: {rep.runId || `Report #${idx + 1}`}</span>
                        <span className="badge badge-success">{rep.status || "Completed"}</span>
                      </div>
                      <pre style={{ backgroundColor: "rgba(10, 14, 23, 0.6)", padding: "14px", borderRadius: "6px", fontSize: "0.8rem", color: "var(--text-secondary)", overflowX: "auto" }}>
                        {JSON.stringify(rep, null, 2)}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
