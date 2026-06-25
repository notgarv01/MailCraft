import React, { useState, useEffect, useRef } from 'react';

// Canvas Chart Component for zero-overhead performance
const ThroughputChart = ({ data }) => {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    
    // Set buffer size to match screen resolution (retina display support)
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    
    const width = rect.width;
    const height = rect.height;
    
    ctx.clearRect(0, 0, width, height);

    // Draw background grid lines
    ctx.strokeStyle = '#151525';
    ctx.lineWidth = 1;
    for (let i = 0; i < width; i += 30) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, height);
      ctx.stroke();
    }
    for (let j = 0; j < height; j += 25) {
      ctx.beginPath();
      ctx.moveTo(0, j);
      ctx.lineTo(width, j);
      ctx.stroke();
    }

    if (data.length < 2) {
      // Draw idle indicator text
      ctx.fillStyle = '#4A4A6A';
      ctx.font = '12px "JetBrains Mono", monospace';
      ctx.fillText('NO DATA INFLOW - STANDBY', 15, 25);
      return;
    }

    const maxVal = Math.max(...data, 20);
    const stepX = width / (data.length - 1);

    // Gradient fill below the line
    ctx.beginPath();
    ctx.moveTo(0, height);
    data.forEach((val, idx) => {
      const x = idx * stepX;
      const y = height - (val / maxVal) * (height - 30) - 10;
      ctx.lineTo(x, y);
    });
    ctx.lineTo(width, height);
    ctx.closePath();
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(0, 229, 255, 0.25)');
    gradient.addColorStop(1, 'rgba(0, 229, 255, 0.00)');
    ctx.fillStyle = gradient;
    ctx.fill();

    // Draw line
    ctx.beginPath();
    ctx.strokeStyle = '#00E5FF';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(0, 229, 255, 0.7)';
    ctx.shadowBlur = 6;
    
    data.forEach((val, idx) => {
      const x = idx * stepX;
      const y = height - (val / maxVal) * (height - 30) - 10;
      if (idx === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();
    
    // Draw dots on peaks
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#00E5FF';
    const lastIdx = data.length - 1;
    const lastX = lastIdx * stepX;
    const lastY = height - (data[lastIdx] / maxVal) * (height - 30) - 10;
    ctx.beginPath();
    ctx.arc(lastX, lastY, 4, 0, 2 * Math.PI);
    ctx.fill();
  }, [data]);

  return (
    <div className="relative w-full">
      <canvas ref={canvasRef} className="w-full h-36 bg-[#0B0B0F] border border-[#1E1E2F] rounded-lg shadow-inner" />
      <div className="absolute top-2 right-3 text-[10px] font-mono text-[#00E5FF] bg-black/60 px-2 py-0.5 rounded border border-[#00E5FF]/20">
        LIVE ENGINE TELEMETRY
      </div>
    </div>
  );
};

function App() {
  const [currentView, setCurrentView] = useState('landing');
  const [campaigns, setCampaigns] = useState([]);
  const [activeCampaign, setActiveCampaign] = useState(null);
  
  // Real-time telemetry state
  const [metrics, setMetrics] = useState({
    sent: 0,
    bounced: 0,
    failed: 0,
    clicks: 0,
    throughput: 0,
    activeGateway: 'AWS_SES_PRIMARY'
  });
  
  const [throughputHistory, setThroughputHistory] = useState([0]);
  const [systemLogs, setSystemLogs] = useState([]);
  const [queueStatus, setQueueStatus] = useState({ status: 'Connecting...', isRedis: false });
  const [wsConnected, setWsConnected] = useState(false);
  
  // Form states
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [template, setTemplate] = useState('Hey {{name}},\n\nClick this check out link: http://example.com/special\n\nThanks,\nAdmin');
  const [scheduledAt, setScheduledAt] = useState('');
  const [errorRate, setErrorRate] = useState(0); // slider percent 0 to 100
  
  // File upload state
  const [parsedRecipients, setParsedRecipients] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const terminalEndRef = useRef(null);
  const backendUrl = import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000';
  const wsUrl = import.meta.env.VITE_WS_URL || 'ws://localhost:5000';

  // Fetch campaigns and core analytics initial state
  const refreshCampaigns = async () => {
    try {
      const res = await fetch(`${backendUrl}/api/campaigns`);
      if (!res.ok) {
        console.error('Campaigns fetch failed:', res.statusText);
        return;
      }
      const data = await res.json();
      if (Array.isArray(data)) {
        setCampaigns(data);
      } else {
        console.error('Expected campaigns array, got:', data);
      }
    } catch (err) {
      console.error('Error fetching campaigns:', err);
    }
  };

  const refreshAnalytics = async () => {
    try {
      const res = await fetch(`${backendUrl}/api/analytics`);
      if (!res.ok) {
        console.error('Analytics fetch failed:', res.statusText);
        return;
      }
      const data = await res.json();
      setMetrics(prev => ({
        ...prev,
        sent: data.totalSent || 0,
        bounced: data.totalBounced || 0,
        failed: data.totalFailed || 0,
        clicks: data.totalClicks || 0,
        throughput: data.currentThroughput || 0,
        activeGateway: data.activeGateway || 'AWS_SES_PRIMARY'
      }));
      setQueueStatus(data.queueStatus || { status: 'Offline', isRedis: false });
      
      // Update chart history
      setThroughputHistory(prev => {
        const next = [...prev, data.currentThroughput || 0];
        if (next.length > 20) next.shift();
        return next;
      });
    } catch (err) {
      console.error('Error fetching metrics:', err);
    }
  };

  // Socket Connection Effect
  useEffect(() => {
    let ws = null;
    let reconnectInterval = null;
    let isCurrent = true;

    const connectWS = () => {
      if (!isCurrent) return;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!isCurrent) return;
        console.log('[WS] Hooked successfully');
        setWsConnected(true);
        setSystemLogs(prev => [
          ...prev, 
          { message: '[System Dashboard] WebSocket connected to delivery channel.', level: 'info', timestamp: new Date() }
        ]);
      };

      ws.onmessage = (event) => {
        if (!isCurrent) return;
        const data = JSON.parse(event.data);
        if (data.type === 'sys_ack') {
          console.log('[WS] ACK received:', data.message);
        } else if (data.type === 'init_logs') {
          setSystemLogs(data.logs);
        } else if (data.type === 'log') {
          setSystemLogs(prev => {
            const next = [...prev, data.log];
            if (next.length > 100) next.shift(); // Max 100 logs in feed
            return next;
          });
        } else if (data.type === 'progress') {
          // Dynamic UI counters updates
          setMetrics(prev => ({
            ...prev,
            sent: prev.sent + 1, // increment overall sent or refresh metrics
            activeGateway: data.metrics.activeGateway
          }));
          refreshAnalytics();
        } else if (data.type === 'complete') {
          refreshCampaigns();
          refreshAnalytics();
          setSystemLogs(prev => [
            ...prev, 
            { message: `[System Dashboard] Campaign ID ${data.campaignId} completed.`, level: 'info', timestamp: new Date() }
          ]);
        }
      };

      ws.onclose = () => {
        if (!isCurrent) return;
        console.log('[WS] Closed');
        setWsConnected(false);
        setSystemLogs(prev => [
          ...prev, 
          { message: '[System Dashboard] WebSocket connection terminated. Reconnecting...', level: 'warn', timestamp: new Date() }
        ]);
        
        // Retry connection
        if (!reconnectInterval) {
          reconnectInterval = setTimeout(connectWS, 4000);
        }
      };

      ws.onerror = (err) => {
        console.error('[WS] Error:', err);
        ws.close();
      };
    };

    connectWS();

    // Initial loads
    refreshCampaigns();
    refreshAnalytics();

    // Short-polling interval to keep stats fresh even without active workers
    const poll = setInterval(() => {
      refreshAnalytics();
    }, 2000);

    return () => {
      isCurrent = false;
      if (ws) ws.close();
      clearInterval(poll);
      if (reconnectInterval) clearTimeout(reconnectInterval);
    };
  }, []);

  // Auto-scroll logs terminal
  useEffect(() => {
    if (terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [systemLogs]);

  // CSV/JSON File Parser
  const handleFile = (file) => {
    setUploadError('');
    if (!file) return;

    const reader = new FileReader();
    const fileType = file.name.split('.').pop().toLowerCase();

    reader.onload = (e) => {
      const text = e.target.result;
      try {
        let list = [];
        if (fileType === 'csv') {
          list = parseCSV(text);
        } else if (fileType === 'json') {
          list = parseJSON(text);
        } else {
          setUploadError('Unsupported file format. Please upload .csv or .json');
          return;
        }

        if (list.length === 0) {
          setUploadError('No valid recipient entries found.');
          return;
        }

        setParsedRecipients(list);
      } catch (err) {
        setUploadError(`Failed to parse file: ${err.message}`);
      }
    };

    reader.readAsText(file);
  };

  const parseCSV = (text) => {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return [];
    
    // Split headers handling potential quotes
    const headers = lines[0].split(',').map(h => h.trim().replace(/^["']|["']$/g, ''));
    
    const data = [];
    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',').map(v => v.trim().replace(/^["']|["']$/g, ''));
      if (values.length === headers.length) {
        const obj = {};
        headers.forEach((header, index) => {
          obj[header] = values[index];
        });

        const email = obj.email || obj.Email || obj.EMAIL || '';
        const name = obj.name || obj.Name || obj.NAME || '';
        
        // Add additional columns as variables
        const variables = {};
        Object.keys(obj).forEach(k => {
          if (!['email', 'name'].includes(k.toLowerCase())) {
            variables[k] = obj[k];
          }
        });

        if (email) {
          data.push({ email, name, variables });
        }
      }
    }
    return data;
  };

  const parseJSON = (text) => {
    const parsed = JSON.parse(text);
    const rawList = Array.isArray(parsed) ? parsed : [parsed];
    
    return rawList.map(item => {
      const email = item.email || item.Email || '';
      const name = item.name || item.Name || '';
      
      const variables = {};
      Object.keys(item).forEach(k => {
        if (!['email', 'name'].includes(k.toLowerCase())) {
          variables[k] = item[k];
        }
      });
      return { email, name, variables };
    }).filter(item => item.email);
  };

  // Drag and Drop handles
  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragOver(true);
    } else if (e.type === 'dragleave') {
      setDragOver(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  // Submit Create Campaign
  const handleCreateCampaign = async (e) => {
    e.preventDefault();
    if (!name || !subject || !template) {
      alert('Please fill out all campaign fields.');
      return;
    }

    try {
      // Create campaign
      const campaignRes = await fetch(`${backendUrl}/api/campaigns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          subject,
          template,
          scheduledAt: scheduledAt || null,
          simulatedErrorRate: errorRate / 100
        })
      });
      
      if (!campaignRes.ok) {
        const error = await campaignRes.json();
        throw new Error(error.error || 'Failed to create campaign');
      }

      const createdCampaign = await campaignRes.json();

      // If we have parsed recipients, upload them next
      if (parsedRecipients.length > 0) {
        const recRes = await fetch(`${backendUrl}/api/campaigns/${createdCampaign._id}/recipients`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recipients: parsedRecipients })
        });
        
        if (!recRes.ok) {
          const error = await recRes.json();
          throw new Error(error.error || 'Failed to import recipients');
        }
      }

      // Reset Form State
      setName('');
      setSubject('');
      setTemplate('Hey {{name}},\n\nClick this check out link: http://example.com/special\n\nThanks,\nAdmin');
      setScheduledAt('');
      setParsedRecipients([]);
      
      // Refresh Lists
      refreshCampaigns();
      refreshAnalytics();

      setSystemLogs(prev => [
        ...prev,
        { message: `[System Dashboard] Campaign "${createdCampaign.name}" configured and saved.`, level: 'info', timestamp: new Date() }
      ]);
    } catch (err) {
      alert(err.message);
    }
  };

  // Trigger dispatch instantly
  const handleStartCampaign = async (campaignId) => {
    try {
      const res = await fetch(`${backendUrl}/api/campaigns/${campaignId}/start`, {
        method: 'POST'
      });
      
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || 'Failed to start dispatch');
      }

      refreshCampaigns();
      refreshAnalytics();
    } catch (err) {
      alert(err.message);
    }
  };

  if (currentView === 'landing') {
    return (
      <div className="min-h-screen bg-background text-slate-200 flex flex-col antialiased">
        {/* Navbar */}
        <header className="border-b border-[#1E1E2F] bg-card/40 backdrop-blur-md sticky top-0 z-50 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded bg-gradient-to-tr from-accent to-[#00A8FF] flex items-center justify-center font-bold text-black text-lg">
              M
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
                MailCraft <span className="text-[10px] text-accent border border-accent/35 px-1.5 py-0.5 rounded neon-glow uppercase">Engine Core</span>
              </h1>
              <p className="text-[10px] text-slate-500">Bulk delivery automation framework</p>
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <span className="hidden sm:inline-block px-3 py-1.5 rounded-full border border-accent/25 bg-accent/5 text-accent text-[10px] font-mono tracking-wider uppercase">
              Architect: Garv Gupta
            </span>
            <button 
              onClick={() => setCurrentView('dashboard')} 
              className="bg-accent hover:bg-cyan-400 text-black font-bold text-xs px-4 py-2 rounded transition-all duration-200 hover:shadow-[0_0_12px_rgba(0,229,255,0.4)]"
            >
              Launch Console ➜
            </button>
          </div>
        </header>

        {/* Hero Section */}
        <section className="relative py-20 px-6 text-center max-w-4xl mx-auto flex flex-col items-center justify-center space-y-6">
          <div className="px-3 py-1 rounded-full border border-accent/30 bg-accent/5 text-accent text-[10px] font-mono tracking-widest uppercase neon-glow">
            ENGINE BLUEPRINT | v1.0.0 PRODUCTION-READY
          </div>
          <h1 className="text-4xl sm:text-6xl font-extrabold text-white tracking-tight leading-tight">
            A Hyper-Scalable Bulk <br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-accent to-[#00A8FF]">Email Delivery Engine</span>
          </h1>
          <p className="text-slate-400 text-sm sm:text-base max-w-2xl leading-relaxed">
            Deploy million-scale personalized email flows efficiently. MailCraft leverages concurrent worker allocations, smart domain-compliant warmups, and dynamic network failovers for robust deliverability.
          </p>
          
          <div className="flex flex-col sm:flex-row gap-4 pt-4">
            <button 
              onClick={() => setCurrentView('dashboard')} 
              className="bg-accent hover:bg-cyan-400 text-black font-bold px-6 py-3 rounded-lg text-sm transition-all duration-200 hover:shadow-[0_0_16px_rgba(0,229,255,0.5)]"
            >
              Launch Delivery Console
            </button>
            <a 
              href="#blueprint" 
              className="border border-[#1E1E2F] hover:border-slate-600 bg-card/45 px-6 py-3 rounded-lg text-sm text-slate-300 transition-colors duration-200"
            >
              How It Works
            </a>
          </div>
        </section>

        {/* Features Matrix Section */}
        <section className="max-w-6xl w-full mx-auto px-6 py-10">
          <div className="text-center mb-12">
            <h2 className="text-2xl font-bold text-white tracking-tight">System Specifications</h2>
            <p className="text-xs text-slate-500 mt-1">Core technical components driving the high-throughput delivery architecture</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-card border border-[#1E1E2F] p-6 rounded-xl hover:border-accent/40 transition-colors duration-300 space-y-2">
              <div className="w-8 h-8 rounded bg-accent/10 border border-accent/30 flex items-center justify-center text-accent text-sm font-mono">01</div>
              <h3 className="text-sm font-bold text-white">Dynamic Queue Fallback</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Connects to Redis clusters and schedules jobs via BullMQ for sandbox isolation. If Redis is down, the system automatically falls back to an in-memory/MongoDB task processor.
              </p>
            </div>

            <div className="bg-card border border-[#1E1E2F] p-6 rounded-xl hover:border-accent/40 transition-colors duration-300 space-y-2">
              <div className="w-8 h-8 rounded bg-accent/10 border border-accent/30 flex items-center justify-center text-accent text-sm font-mono">02</div>
              <h3 className="text-sm font-bold text-white">Intelligent Gateway Failovers</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Monitors error thresholds during delivery. If a primary gateway (e.g. AWS SES limits) saturates, failover routing dynamically diverts traffic to auxiliary SMTP or SendGrid backup routes.
              </p>
            </div>

            <div className="bg-card border border-[#1E1E2F] p-6 rounded-xl hover:border-accent/40 transition-colors duration-300 space-y-2">
              <div className="w-8 h-8 rounded bg-accent/10 border border-accent/30 flex items-center justify-center text-accent text-sm font-mono">03</div>
              <h3 className="text-sm font-bold text-white">IP Warmup & Throttling compliance</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Protects sender reputation by verifying domain-specific limits (e.g. strict limits for Yahoo/Gmail). Automatically queues and applies micro-delays between mail chunks.
              </p>
            </div>

            <div className="bg-card border border-[#1E1E2F] p-6 rounded-xl hover:border-accent/40 transition-colors duration-300 space-y-2">
              <div className="w-8 h-8 rounded bg-accent/10 border border-accent/30 flex items-center justify-center text-accent text-sm font-mono">04</div>
              <h3 className="text-sm font-bold text-white">Zero-Lag Canvas Telemetry</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Collects metrics over WebSockets and renders live throughput flows directly using the native HTML Canvas API. This prevents React framework lag during high-frequency telemetry streaming.
              </p>
            </div>
          </div>
        </section>

        {/* Pipeline / How It Works */}
        <section id="blueprint" className="bg-card/25 border-y border-[#1E1E2F] py-16 px-6">
          <div className="max-w-5xl mx-auto space-y-12">
            <div className="text-center">
              <h2 className="text-2xl font-bold text-white tracking-tight">Delivery Pipeline Architecture</h2>
              <p className="text-xs text-slate-500 mt-1">Under the hood of the MailCraft sequential dispatch flow</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 text-center">
              <div className="bg-[#12121A] border border-[#1E1E2F] p-4 rounded-lg space-y-2">
                <div className="text-accent font-bold text-xs font-mono">STEP 1</div>
                <h4 className="text-xs font-bold text-white">Upload & Parse</h4>
                <p className="text-[10px] text-slate-400">CSV/JSON files are parsed client-side to validate schema constraints.</p>
              </div>
              <div className="bg-[#12121A] border border-[#1E1E2F] p-4 rounded-lg space-y-2">
                <div className="text-accent font-bold text-xs font-mono">STEP 2</div>
                <h4 className="text-xs font-bold text-white">Queue Allocation</h4>
                <p className="text-[10px] text-slate-400">Jobs are pushed to BullMQ or the custom Mongo in-memory worker.</p>
              </div>
              <div className="bg-[#12121A] border border-[#1E1E2F] p-4 rounded-lg space-y-2">
                <div className="text-accent font-bold text-xs font-mono">STEP 3</div>
                <h4 className="text-xs font-bold text-white">Template Compile</h4>
                <p className="text-[10px] text-slate-400">HTML is compiled with recipient variables and click-tracking links.</p>
              </div>
              <div className="bg-[#12121A] border border-[#1E1E2F] p-4 rounded-lg space-y-2">
                <div className="text-accent font-bold text-xs font-mono">STEP 4</div>
                <h4 className="text-xs font-bold text-white">Warmup Dispatch</h4>
                <p className="text-[10px] text-slate-400">Emails are fired in throttled chunks using active gateway nodes.</p>
              </div>
              <div className="bg-[#12121A] border border-[#1E1E2F] p-4 rounded-lg space-y-2">
                <div className="text-accent font-bold text-xs font-mono">STEP 5</div>
                <h4 className="text-xs font-bold text-white">Realtime Broadcast</h4>
                <p className="text-[10px] text-slate-400">WebSocket listeners pipe worker logs and telemetry live to the UI.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Meet the Architect */}
        <section className="max-w-4xl mx-auto px-6 py-16 text-center space-y-6">
          <div className="inline-block p-2 bg-gradient-to-tr from-accent to-[#00A8FF] rounded-full shadow-[0_0_15px_rgba(0,229,255,0.25)]">
            <div className="w-16 h-16 rounded-full bg-[#0B0B0F] flex items-center justify-center text-accent text-2xl font-bold font-mono">
              GG
            </div>
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-white tracking-tight">Meet the Engineer</h2>
            <p className="text-xs font-mono text-accent">Garv Gupta — Full-Stack System Architect</p>
            <p className="text-slate-400 text-sm max-w-xl mx-auto leading-relaxed mt-4">
              MailCraft was architected by Garv Gupta to address Node.js event-loop throttling bottlenecks during mass dispatches. The system is designed to provide full visual telemetry, dual database/in-memory queueing fallbacks, and resilient delivery protocols.
            </p>
          </div>
          
          <button 
            onClick={() => setCurrentView('dashboard')} 
            className="inline-flex items-center space-x-2 bg-accent hover:bg-cyan-400 text-black font-bold text-sm px-6 py-3 rounded-lg transition-all duration-200 hover:shadow-[0_0_16px_rgba(0,229,255,0.4)]"
          >
            <span>Enter Delivery Console</span>
            <span>➜</span>
          </button>
        </section>

        {/* Footer */}
        <footer className="border-t border-[#1E1E2F] px-6 py-4 flex items-center justify-between text-[10px] text-slate-500 bg-[#0B0B0F] mt-auto">
          <p>MailCraft Engine Core v1.0.0 (Production-Ready)</p>
          <p>© 2026 Engine Architected and Made by Garv Gupta. All rights reserved.</p>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-slate-200 flex flex-col antialiased">
      <header className="border-b border-[#1E1E2F] bg-card/40 backdrop-blur-md sticky top-0 z-50 px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3 self-center md:self-auto cursor-pointer" onClick={() => setCurrentView('landing')}>
          <div className="w-8 h-8 rounded bg-gradient-to-tr from-accent to-[#00A8FF] flex items-center justify-center font-bold text-black text-lg">
            M
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              MailCraft <span className="text-[10px] text-accent border border-accent/35 px-1.5 py-0.5 rounded neon-glow uppercase">Engine Core</span>
            </h1>
            <p className="text-[10px] text-slate-500">Bulk delivery automation framework</p>
          </div>
        </div>

        {/* Live Cluster Connection Status Trackers */}
        <div className="flex flex-wrap justify-center md:justify-end gap-2 md:gap-4 text-xs font-mono w-full md:w-auto">
          <div className="flex items-center space-x-2 bg-[#12121A] px-3 py-1.5 rounded border border-[#1E1E2F] min-w-[125px] sm:min-w-0 justify-center">
            <span className="text-slate-500">WebSockets:</span>
            <span className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-accent shadow-[0_0_8px_#00E5FF]' : 'bg-critical'}`}></span>
            <span className={wsConnected ? 'text-accent' : 'text-critical'}>{wsConnected ? 'HOOKED' : 'OFFLINE'}</span>
          </div>
          <div className="flex items-center space-x-2 bg-[#12121A] px-3 py-1.5 rounded border border-[#1E1E2F] min-w-[125px] sm:min-w-0 justify-center">
            <span className="text-slate-500">Queue State:</span>
            <span className="text-[#A5A5C7]">{queueStatus.status}</span>
          </div>
          <div className="flex items-center space-x-2 bg-[#12121A] px-3 py-1.5 rounded border border-[#1E1E2F] min-w-[125px] sm:min-w-0 justify-center">
            <span className="text-slate-500">API Gateway:</span>
            <span className="text-accent">{metrics.activeGateway}</span>
          </div>
        </div>
      </header>

      {/* Main Workspace Layout Grid */}
      <main className="flex-1 p-6 grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-7xl w-full mx-auto">
        
        {/* Left column: Telemetry Dashboard & Live Feed */}
        <div className="lg:col-span-2 space-y-6 flex flex-col">
          
          {/* Top Telemetry Grid Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-card border border-[#1E1E2F] p-4 rounded-xl shadow-lg relative overflow-hidden group">
              <p className="text-xs font-mono text-slate-500">TOTAL DELIVERED</p>
              <h3 className="text-2xl font-bold font-sans text-white mt-1 group-hover:text-accent transition-colors duration-300">
                {metrics.sent.toLocaleString()}
              </h3>
              <div className="absolute right-0 bottom-0 w-8 h-8 opacity-5 text-accent font-bold text-4xl">✓</div>
            </div>
            
            <div className="bg-card border border-[#1E1E2F] p-4 rounded-xl shadow-lg relative overflow-hidden group">
              <p className="text-xs font-mono text-slate-500">HARD BOUNCES</p>
              <h3 className="text-2xl font-bold font-sans text-critical mt-1">
                {metrics.bounced.toLocaleString()}
              </h3>
              <div className="absolute right-0 bottom-0 w-8 h-8 opacity-5 text-critical font-bold text-4xl">!</div>
            </div>

            <div className="bg-card border border-[#1E1E2F] p-4 rounded-xl shadow-lg relative overflow-hidden group">
              <p className="text-xs font-mono text-slate-500">SEND FAILURES</p>
              <h3 className="text-2xl font-bold font-sans text-orange-500 mt-1">
                {metrics.failed.toLocaleString()}
              </h3>
              <div className="absolute right-0 bottom-0 w-8 h-8 opacity-5 text-orange-500 font-bold text-4xl">✗</div>
            </div>

            <div className="bg-card border border-[#1E1E2F] p-4 rounded-xl shadow-lg relative overflow-hidden group">
              <p className="text-xs font-mono text-slate-500">CLICKS TRACKED</p>
              <h3 className="text-2xl font-bold font-sans text-accent mt-1">
                {metrics.clicks.toLocaleString()}
              </h3>
              <div className="absolute right-0 bottom-0 w-8 h-8 opacity-5 text-accent font-bold text-4xl">☉</div>
            </div>
          </div>

          {/* Real-time Throughput Pulse Card */}
          <div className="bg-card border border-[#1E1E2F] p-5 rounded-xl shadow-lg space-y-4">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-base font-bold text-white">Monolithic Analytics Pulse</h2>
                <p className="text-xs text-slate-500">Aggregated realtime data flow rate without framework overhead</p>
              </div>
              <div className="text-right">
                <span className="text-xs font-mono text-slate-500">Current Flow:</span>
                <p className="text-lg font-bold text-accent font-mono">{metrics.throughput} emails/sec</p>
              </div>
            </div>
            {/* Live Canvas Chart */}
            <ThroughputChart data={throughputHistory} />
          </div>

          {/* Live Job Tracking Activity Log Feed (Terminal view) */}
          <div className="bg-card border border-[#1E1E2F] rounded-xl shadow-lg flex-1 flex flex-col overflow-hidden min-h-[300px]">
            <div className="bg-[#12121F] border-b border-[#1E1E2F] px-5 py-3 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-accent animate-ping"></span>
                <span className="text-xs font-bold text-white tracking-wider">LIVE WORKER ACTIVITY FEED</span>
              </div>
              <button 
                onClick={() => setSystemLogs([])} 
                className="text-[10px] font-mono text-slate-500 hover:text-accent border border-[#1E1E2F] hover:border-accent/40 px-2 py-1 rounded transition-colors duration-200"
              >
                CLEAR LOGS
              </button>
            </div>
            
            {/* Terminal lines feed */}
            <div className="p-4 flex-1 overflow-y-auto bg-black/60 font-mono text-xs text-slate-400 space-y-2 select-text h-[350px]">
              {systemLogs.length === 0 ? (
                <div className="text-slate-600 text-center py-10 italic">
                  Waiting for task execution... No activity registered.
                </div>
              ) : (
                systemLogs.map((log, idx) => {
                  let textClass = 'text-slate-400';
                  if (log.level === 'warn' || log.message.includes('Throttling') || log.message.includes('failover')) {
                    textClass = 'text-yellow-500 font-medium';
                  } else if (log.level === 'error' || log.message.includes('failed') || log.message.includes('Bounced')) {
                    textClass = 'text-critical font-medium';
                  } else if (log.message.includes('successful') || log.message.includes('completed')) {
                    textClass = 'text-[#00FF88]';
                  }
                  
                  return (
                    <div key={idx} className="flex space-x-2 leading-relaxed hover:bg-white/5 px-1 py-0.5 rounded transition-colors duration-150">
                      <span className="text-slate-600 select-none text-[10px] self-start mt-0.5">
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </span>
                      <span className={`${textClass} terminal-line break-all flex-1`}>{log.message}</span>
                    </div>
                  );
                })
              )}
              <div ref={terminalEndRef} />
            </div>
          </div>

        </div>

        {/* Right column: Campaign Configurator & Campaign Queue list */}
        <div className="space-y-6">
          
          {/* Campaign Configurator Card */}
          <div className="bg-card border border-[#1E1E2F] p-5 rounded-xl shadow-lg space-y-4">
            <div>
              <h2 className="text-base font-bold text-white">Create New Campaign</h2>
              <p className="text-xs text-slate-500">Configure parameters, templates, and load files</p>
            </div>

            <form onSubmit={handleCreateCampaign} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="text-slate-400 font-medium block">Campaign Name</label>
                <input 
                  type="text" 
                  value={name} 
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. June Product Newsletter"
                  className="w-full bg-[#12121A] border border-[#1E1E2F] rounded p-2.5 focus:outline-none focus:border-accent text-white" 
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-400 font-medium block">Subject Line</label>
                <input 
                  type="text" 
                  value={subject} 
                  onChange={e => setSubject(e.target.value)}
                  placeholder="e.g. Exclusive Product Update - 50% Off!"
                  className="w-full bg-[#12121A] border border-[#1E1E2F] rounded p-2.5 focus:outline-none focus:border-accent text-white" 
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-400 font-medium block">Email HTML Template</label>
                <textarea 
                  value={template} 
                  onChange={e => setTemplate(e.target.value)}
                  rows="4" 
                  placeholder="Supports placeholders: {{name}}, {{email}}, custom variables"
                  className="w-full bg-[#12121A] border border-[#1E1E2F] rounded p-2.5 focus:outline-none focus:border-accent text-white font-mono text-[11px]" 
                />
              </div>

              {/* Recipient File Upload Zone */}
              <div className="space-y-1">
                <label className="text-slate-400 font-medium block">Recipient List (.csv, .json)</label>
                <div 
                  onDragEnter={handleDrag}
                  onDragLeave={handleDrag}
                  onDragOver={handleDrag}
                  onDrop={handleDrop}
                  className={`border border-dashed rounded p-4 text-center cursor-pointer transition-colors duration-200 ${
                    dragOver ? 'border-accent bg-accent/5' : 'border-[#1E1E2F] hover:border-accent/40 bg-[#12121A]/50'
                  }`}
                  onClick={() => document.getElementById('file-upload-input').click()}
                >
                  <div className="text-slate-400 text-[11px]">
                    {parsedRecipients.length > 0 ? (
                      <span className="text-accent font-semibold">✓ {parsedRecipients.length} Recipient profiles parsed</span>
                    ) : (
                      'Drag & drop list file here, or click to browse'
                    )}
                  </div>
                  <p className="text-[9px] text-slate-500 mt-1">Requires an "email" column or key.</p>
                </div>
                <input 
                  type="file" 
                  id="file-upload-input" 
                  accept=".csv,.json" 
                  className="hidden" 
                  onChange={e => handleFile(e.target.files[0])} 
                />
                {uploadError && <p className="text-critical text-[10px] mt-1 font-mono">{uploadError}</p>}

                {/* Recipient Preview Mini table */}
                {parsedRecipients.length > 0 && (
                  <div className="mt-2 border border-[#1E1E2F] rounded bg-[#0D0D15] p-2 max-h-24 overflow-y-auto">
                    <p className="text-[10px] font-bold text-slate-400 mb-1 border-b border-[#1E1E2F] pb-1">SCHEMA PREVIEW</p>
                    <table className="w-full text-[9px] text-left text-slate-400">
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>Email</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedRecipients.slice(0, 3).map((rec, idx) => (
                          <tr key={idx} className="border-b border-[#1E1E2F]/50">
                            <td>{rec.name || '-'}</td>
                            <td className="truncate max-w-[120px]">{rec.email}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {parsedRecipients.length > 3 && (
                      <p className="text-[8px] text-slate-500 text-center mt-1">And {parsedRecipients.length - 3} more rows...</p>
                    )}
                  </div>
                )}
              </div>

              {/* Error and Throttling Simulation parameters */}
              <div className="space-y-2 border-t border-[#1E1E2F] pt-3">
                <div className="flex justify-between text-slate-400 font-medium">
                  <label>Simulated Gateway Error Rate</label>
                  <span className="text-accent font-mono">{errorRate}%</span>
                </div>
                <input 
                  type="range" 
                  min="0" 
                  max="100" 
                  value={errorRate} 
                  onChange={e => setErrorRate(Number(e.target.value))}
                  className="w-full accent-accent bg-[#12121A] h-1.5 rounded-lg appearance-none cursor-pointer" 
                />
                <p className="text-[9px] text-slate-500 leading-normal">
                  Higher rates trigger simulated failure responses from the mail nodes, forcing failover protocols from primary networks.
                </p>
              </div>

              {/* Schedule time inputs */}
              <div className="space-y-1 pt-1">
                <label className="text-slate-400 font-medium block">Schedule Dispatch Time (Optional)</label>
                <input 
                  type="datetime-local" 
                  value={scheduledAt} 
                  onChange={e => setScheduledAt(e.target.value)}
                  className="w-full bg-[#12121A] border border-[#1E1E2F] rounded p-2.5 focus:outline-none focus:border-accent text-white" 
                />
              </div>

              <button 
                type="submit" 
                className="w-full bg-accent hover:bg-cyan-400 text-black font-bold p-2.5 rounded transition-all duration-200 hover:shadow-[0_0_12px_rgba(0,229,255,0.4)] mt-2"
              >
                CREATE & PREPARE CAMPAIGN
              </button>
            </form>
          </div>

          {/* Active/Past Campaigns Queue */}
          <div className="bg-card border border-[#1E1E2F] p-5 rounded-xl shadow-lg space-y-4">
            <h2 className="text-base font-bold text-white">Campaign Control Manager</h2>
            
            <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
              {campaigns.length === 0 ? (
                <p className="text-xs text-slate-500 italic text-center py-6">No campaigns created yet.</p>
              ) : (
                campaigns.map(c => {
                  let statusColor = 'text-slate-400 bg-slate-500/10 border border-slate-500/20';
                  if (c.status === 'processing') statusColor = 'text-accent bg-accent/10 border border-accent/20 animate-pulse';
                  if (c.status === 'completed') statusColor = 'text-[#00FF88] bg-[#00FF88]/10 border border-[#00FF88]/20';
                  if (c.status === 'scheduled') statusColor = 'text-yellow-500 bg-yellow-500/10 border border-yellow-500/20';
                  
                  return (
                    <div key={c._id} className="bg-[#12121A] border border-[#1E1E2F] rounded-lg p-3 space-y-2.5">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="text-xs font-bold text-white leading-tight">{c.name}</h4>
                          <p className="text-[10px] text-slate-500 mt-0.5 truncate max-w-[150px]">{c.subject}</p>
                        </div>
                        <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${statusColor}`}>
                          {c.status.toUpperCase()}
                        </span>
                      </div>
                      
                      <div className="grid grid-cols-3 gap-2 text-[10px] border-t border-b border-[#1E1E2F]/50 py-1.5">
                        <div>
                          <span className="text-slate-500 block text-[9px] font-mono">RECIPIENTS</span>
                          <span className="text-white font-medium">{c.totalRecipients}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[9px] font-mono">SENT</span>
                          <span className="text-white font-medium">{c.sentCount}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[9px] font-mono">BOUNCED</span>
                          <span className="text-critical font-medium">{c.bounceCount}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-mono text-slate-500">
                          {c.scheduledAt ? `Sched: ${new Date(c.scheduledAt).toLocaleDateString()}` : 'Instant Dispatch'}
                        </span>
                        
                        {c.status === 'draft' && c.totalRecipients > 0 && (
                          <button 
                            onClick={() => handleStartCampaign(c._id)}
                            className="bg-accent/15 hover:bg-accent text-accent hover:text-black text-[10px] font-bold px-2.5 py-1 rounded transition-colors duration-200 border border-accent/25 hover:border-accent"
                          >
                            DISPATCH NOW
                          </button>
                        )}
                        {c.status === 'draft' && c.totalRecipients === 0 && (
                          <span className="text-[9px] text-yellow-500/80 italic font-medium">Needs recipient list</span>
                        )}
                        {c.status === 'processing' && (
                          <span className="text-[9px] text-accent animate-pulse font-medium">Processing Queue...</span>
                        )}
                        {c.status === 'completed' && (
                          <span className="text-[9px] text-[#00FF88] font-medium">✓ Done</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

        </div>
        
      </main>

      {/* Footer System Meta */}
      <footer className="border-t border-[#1E1E2F] px-6 py-4 flex items-center justify-between text-[10px] text-slate-500 bg-[#0B0B0F]">
        <p>MailCraft Engine v1.0.0 (Production-Ready)</p>
        <p>© 2026 Enterprise Bulk Engine Systems Inc. All rights reserved.</p>
      </footer>
    </div>
  );
}

export default App;
