import { useState, useEffect, useCallback } from 'react';

const API_BASE = import.meta.env.VITE_API_URL || '';
const API = `${API_BASE}/api/jobs`;

// ── API helper ──────────────────────────
const api = {
  async get(url) {
    const res = await fetch(url);
    return res.json();
  },
  async post(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.json();
  },
  async del(url) {
    const res = await fetch(url, { method: 'DELETE' });
    return res.json();
  },
};

// ── Format time ─────────────────────────
const formatTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString('en-IN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + ' ' + formatTime(iso);
};

const timeAgo = (iso) => {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
};

// ── Stats Component ─────────────────────
function Stats({ stats }) {
  if (!stats) return null;
  const { byStatus } = stats;
  const items = [
    { label: 'Total', value: stats.total },
    { label: 'Waiting', value: byStatus.waiting },
    { label: 'Active', value: byStatus.active },
    { label: 'Completed', value: byStatus.completed },
    { label: 'Dead', value: byStatus.dead },
  ];

  return (
    <div className="stats">
      {items.map((s) => (
        <div className="stat" key={s.label}>
          <div className="stat-value">{s.value}</div>
          <div className="stat-label">{s.label}</div>
        </div>
      ))}
    </div>
  );
}

// ── Create Job Form ─────────────────────
function CreateJob({ onCreated, onCancel }) {
  const [name, setName] = useState('email');
  const [priority, setPriority] = useState(3);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [payload, setPayload] = useState('');
  const [loading, setLoading] = useState(false);

  const defaults = {
    email: '{\n  "to": "user@example.com",\n  "subject": "Welcome!",\n  "body": "Hello from TaskForge"\n}',
    webhook: '{\n  "url": "https://webhook.site/your-id",\n  "payload": { "event": "order.completed", "orderId": 123 }\n}',
    'image-resize': '{\n  "width": 300,\n  "height": 300,\n  "format": "webp"\n}',
  };

  useEffect(() => {
    setPayload(defaults[name]);
  }, [name]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const parsed = JSON.parse(payload);
      const res = await api.post(API, { name, payload: parsed, priority: Number(priority), simulateFailure });
      if (res.error) {
        alert(`Error: ${res.error}`);
      } else {
        onCreated();
      }
    } catch (err) {
      if (err instanceof SyntaxError) {
        alert('Invalid JSON payload');
      } else {
        alert(`Request failed: ${err.message}`);
      }
    }
    setLoading(false);
  };

  return (
    <form className="form" onSubmit={handleSubmit}>
      <div className="form-row">
        <label className="form-label">Job Type</label>
        <select className="form-select" value={name} onChange={(e) => setName(e.target.value)}>
          <option value="email">email</option>
          <option value="webhook">webhook</option>
          <option value="image-resize">image-resize</option>
        </select>
      </div>

      <div className="form-row">
        <label className="form-label">Priority (1=highest, 5=lowest)</label>
        <select className="form-select" value={priority} onChange={(e) => setPriority(e.target.value)}>
          {[1, 2, 3, 4, 5].map((p) => (
            <option key={p} value={p}>{p}{p === 1 ? ' — high' : p === 3 ? ' — normal' : p === 5 ? ' — low' : ''}</option>
          ))}
        </select>
      </div>

      <div className="form-row">
        <label className="form-label">Payload (JSON)</label>
        <textarea className="form-textarea" rows={5} value={payload} onChange={(e) => setPayload(e.target.value)} />
      </div>

      <div className="form-check">
        <input type="checkbox" id="fail" checked={simulateFailure} onChange={(e) => setSimulateFailure(e.target.checked)} />
        <label htmlFor="fail">Simulate failure (job will fail and retry)</label>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? 'Creating...' : 'Create Job'}
        </button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// ── Job Detail Modal ────────────────────
function JobDetail({ jobId, onClose }) {
  const [job, setJob] = useState(null);

  const load = useCallback(async () => {
    const data = await api.get(`${API}/${jobId}`);
    setJob(data);
  }, [jobId]);

  useEffect(() => {
    load();
    const interval = setInterval(load, 2000);
    return () => clearInterval(interval);
  }, [load]);

  const handleRetry = async () => {
    await api.post(`${API}/${jobId}/retry`, {});
    load();
  };

  if (!job) return null;

  const dotClass = (type) => {
    if (type === 'completed') return 'timeline-dot dot-completed';
    if (type === 'dead') return 'timeline-dot dot-dead';
    return 'timeline-dot';
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="modal-title">{job.name} job</div>
            <div className="modal-subtitle">{job._id}</div>
          </div>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>

        <div className="detail-grid">
          <div className="detail-item">
            <label>Status</label>
            <span className={`status status-${job.status}`}>{job.status}</span>
          </div>
          <div className="detail-item">
            <label>Priority</label>
            <span>{job.priority}</span>
          </div>
          <div className="detail-item">
            <label>Attempts</label>
            <span>{job.attempts} / {job.maxAttempts}</span>
          </div>
          <div className="detail-item">
            <label>Processing Time</label>
            <span>{job.processingTime ? `${job.processingTime}ms` : '—'}</span>
          </div>
          <div className="detail-item">
            <label>Created</label>
            <span>{formatDate(job.createdAt)}</span>
          </div>
          <div className="detail-item">
            <label>Completed</label>
            <span>{formatDate(job.completedAt)}</span>
          </div>
        </div>

        {job.error && (
          <div style={{ padding: '12px', background: 'var(--grey-800)', borderRadius: '6px', marginBottom: '20px', fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--grey-300)' }}>
            {job.error}
          </div>
        )}

        {['failed', 'dead'].includes(job.status) && (
          <button className="btn" onClick={handleRetry} style={{ marginBottom: '20px' }}>
            ↻ Retry Job
          </button>
        )}

        <div className="timeline">
          <div className="timeline-title">Event Timeline</div>
          {job.events?.map((e, i) => (
            <div className="timeline-item" key={i}>
              <div className={dotClass(e.type)} />
              <div className="timeline-time">{formatTime(e.timestamp)}</div>
              <div>
                <div className="timeline-type">{e.type}</div>
                <div className="timeline-msg">{e.message}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main App ────────────────────────────
export default function App() {
  const [stats, setStats] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [filter, setFilter] = useState('');
  const [selectedJob, setSelectedJob] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  const loadData = useCallback(async () => {
    const [statsData, jobsData] = await Promise.all([
      api.get(`${API}/stats`),
      api.get(`${API}${filter ? `?status=${filter}` : ''}`),
    ]);
    setStats(statsData);
    setJobs(jobsData.jobs || []);
  }, [filter]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 3000);
    return () => clearInterval(interval);
  }, [loadData]);

  const handleCreated = () => {
    setShowCreate(false);
    loadData();
  };

  const filters = ['', 'waiting', 'active', 'completed', 'failed', 'dead'];

  return (
    <div className="app">
      <div className="header">
        <h1>TaskForge</h1>
        <span>async job processing</span>
      </div>

      <Stats stats={stats} />

      <div className="section">
        <div className="section-header">
          <div className="filters">
            {filters.map((f) => (
              <button
                key={f}
                className={`filter-btn ${filter === f ? 'active' : ''}`}
                onClick={() => setFilter(f)}
              >
                {f || 'all'}
              </button>
            ))}
          </div>
          <button className="btn btn-primary" onClick={() => setShowCreate(!showCreate)}>
            + New Job
          </button>
        </div>

        {showCreate && <CreateJob onCreated={handleCreated} onCancel={() => setShowCreate(false)} />}

        {jobs.length === 0 ? (
          <div className="empty">No jobs found. Create one to get started.</div>
        ) : (
          <div className="job-list">
            {jobs.map((job) => (
              <div className="job-row" key={job._id} onClick={() => setSelectedJob(job._id)}>
                <div className="job-id">{job._id.slice(-8)}</div>
                <div className="job-type">{job.name}</div>
                <span className={`status status-${job.status}`}>{job.status}</span>
                <div className="job-time">{timeAgo(job.createdAt)}</div>
                <div className="job-priority">P{job.priority}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selectedJob && <JobDetail jobId={selectedJob} onClose={() => setSelectedJob(null)} />}
    </div>
  );
}
