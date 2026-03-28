const STATUS_FILE = '../agents/status.json';
const EVENTS_FILE = '../agents/events.json';
const POLL_INTERVAL_MS = 5000;

let currentModel = null;
let selectedAgentId = null;
let hoveredAgentId = null;
let knownAgentIds = new Set();
let officeBootstrapped = false;
const interactionState = new Map();
const interactionTimers = new Map();

async function loadJson(path) {
  const response = await fetch(`${path}?t=${Date.now()}`);
  if (!response.ok) {
    throw new Error(`Falha ao carregar ${path}`);
  }
  return response.json();
}

function renderSummary(model) {
  const cards = [
    ['Total', model.counts.total, 'neutral'],
    ['Running', model.counts.running, 'running'],
    ['Blocked', model.counts.blocked, 'blocked'],
    ['Waiting review', model.counts.waiting_review, 'waiting_review'],
    ['Dependências', model.counts.waitingOnDependency, 'dependency'],
    ['People Ops', model.counts.peopleOps, 'people-ops'],
  ];

  document.getElementById('summary').innerHTML = cards.map(([label, value, tone]) => `
    <article class="summary-card ${escapeHtml(tone)}">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </article>
  `).join('');
}

function buildZoneScene(zone) {
  return `
    <div class="zone-scene" aria-hidden="true">
      <span class="zone-scene__bench"></span>
      <span class="zone-scene__screen"></span>
      <span class="zone-scene__label">${escapeHtml(zone.sceneLabel)}</span>
    </div>
  `;
}

function bootstrapOffice(model) {
  if (officeBootstrapped) return;

  const office = document.getElementById('office');
  office.innerHTML = `
    <div class="office-layout">
      ${model.zones.map(zone => `
        <section class="zone zone-${escapeHtml(zone.id)}" data-zone-id="${escapeHtml(zone.id)}">
          <header class="zone-header">
            <div>
              <div class="zone-kicker">${escapeHtml(zone.ambiance)}</div>
              <h3>${escapeHtml(zone.label)}</h3>
              <p>${escapeHtml(zone.description)}</p>
            </div>
            <div class="zone-stats">
              <span class="zone-count" data-zone-count="${escapeHtml(zone.id)}">0 agente(s)</span>
              <span class="zone-alert" data-zone-alert="${escapeHtml(zone.id)}" hidden></span>
            </div>
          </header>
          ${buildZoneScene(zone)}
          <div class="zone-presence-hint" data-zone-presence="${escapeHtml(zone.id)}">Zona vazia no snapshot atual.</div>
          <div class="zone-agents" data-zone-agents="${escapeHtml(zone.id)}"></div>
        </section>
      `).join('')}
    </div>
    <svg id="dependencyLayer" class="dependency-layer" aria-hidden="true"></svg>
  `;

  officeBootstrapped = true;
}

function updateZoneChrome(model) {
  model.zones.forEach(zone => {
    const zoneNode = document.querySelector(`[data-zone-id="${zone.id}"]`);
    if (!zoneNode) return;

    zoneNode.classList.toggle('is-hot', zone.hasCritical);

    const countNode = document.querySelector(`[data-zone-count="${zone.id}"]`);
    if (countNode) {
      countNode.textContent = `${zone.agents.length} agente(s)`;
    }

    const alertNode = document.querySelector(`[data-zone-alert="${zone.id}"]`);
    if (alertNode) {
      if (zone.criticalCount) {
        alertNode.hidden = false;
        alertNode.textContent = `${zone.criticalCount} crítico(s)`;
      } else {
        alertNode.hidden = true;
        alertNode.textContent = '';
      }
    }

    const hintNode = document.querySelector(`[data-zone-presence="${zone.id}"]`);
    if (hintNode) {
      hintNode.textContent = zone.agents.length
        ? `${zone.agents.length} presente(s) · ${zone.agents.map(agent => agent.shortName).join(', ')}`
        : 'Zona vazia no snapshot atual.';
      hintNode.classList.toggle('is-empty', zone.agents.length === 0);
    }
  });
}

function getDetailAgent(model) {
  return model?.agents.find(item => item.id === (selectedAgentId || hoveredAgentId)) || null;
}

function renderDetail(model) {
  const detail = document.getElementById('detail');
  const agent = getDetailAgent(model);

  if (!agent) {
    detail.className = 'detail-empty';
    detail.innerHTML = 'Passe o mouse ou clique em um agente.';
    return;
  }

  detail.className = 'detail-card';
  detail.innerHTML = `
    <div class="detail-title-row">
      <div>
        <h3>${escapeHtml(agent.avatar)} ${escapeHtml(agent.name)}</h3>
        <p>${escapeHtml(agent.role)}</p>
      </div>
      <span class="mini-badge ${escapeHtml(agent.status)}">${escapeHtml(agent.status)}</span>
    </div>
    <dl class="detail-list">
      <div><dt>ID</dt><dd>${escapeHtml(agent.id)}</dd></div>
      <div><dt>Zona atual</dt><dd>${escapeHtml(agent.zoneLabel)} · ${escapeHtml(agent.zoneReason)}</dd></div>
      <div><dt>Tarefa</dt><dd>${escapeHtml(agent.taskTitle)}</dd></div>
      <div><dt>Resumo</dt><dd>${escapeHtml(agent.summary)}</dd></div>
      <div><dt>Projeto</dt><dd>${escapeHtml(agent.project)}</dd></div>
      <div><dt>Vínculo</dt><dd>${escapeHtml(agent.employmentLabel)}</dd></div>
      <div><dt>Dependência atual</dt><dd>${escapeHtml(agent.dependency?.label || 'Sem dependência operacional ativa')}</dd></div>
      <div><dt>sessionKey</dt><dd>${escapeHtml(agent.sessionKey)}</dd></div>
    </dl>
  `;
}

function updateKnownAgents(model) {
  knownAgentIds = new Set(model.agents.map(agent => agent.id));
}

function ensureSelectionStillExists(model) {
  if (selectedAgentId && !model.agents.some(agent => agent.id === selectedAgentId)) {
    selectedAgentId = null;
  }
  if (hoveredAgentId && !model.agents.some(agent => agent.id === hoveredAgentId)) {
    hoveredAgentId = null;
  }
}

function getAgentPriority(agent) {
  return { blocked: 0, waiting_review: 1, running: 2, idle: 3, done: 4 }[agent.status] ?? 99;
}

function slotToOfficeCoords(slot, zoneAnchor) {
  const officeX = zoneAnchor.x + (slot.col - 2.5) * (100 / 12 / 4) * 0.95;
  const officeY = zoneAnchor.y + (slot.row - 1.5) * (100 / 4 / 2) * 0.88;
  return { x: officeX, y: officeY };
}

function buildBaseLayout(model) {
  const layout = new Map();

  model.zones.forEach(zone => {
    zone.agents
      .slice()
      .sort((a, b) => getAgentPriority(a) - getAgentPriority(b) || a.name.localeCompare(b.name))
      .forEach((agent, index) => {
        const slot = zone.slots[index % zone.slots.length];
        const spill = Math.floor(index / zone.slots.length);
        const localSlot = { col: slot.col + spill, row: slot.row + spill };
        const officeCoords = slotToOfficeCoords(localSlot, zone.anchor);
        layout.set(agent.id, {
          col: localSlot.col,
          row: localSlot.row,
          x: officeCoords.x,
          y: officeCoords.y,
          zoneId: zone.id,
          slotIndex: index,
        });
      });
  });

  return layout;
}

function getZoneAnchor(zoneId) {
  return ZONE_BY_ID[zoneId]?.anchor || { x: 50, y: 50 };
}

function getMeetingPoints(source, target) {
  const sourceAnchor = getZoneAnchor(source.zoneId);
  const targetAnchor = getZoneAnchor(target.zoneId);
  const mid = {
    x: (sourceAnchor.x + targetAnchor.x) / 2,
    y: (sourceAnchor.y + targetAnchor.y) / 2,
  };

  return {
    source: {
      x: source.x + (mid.x - source.x) * 0.62,
      y: source.y + (mid.y - source.y) * 0.62,
    },
    target: {
      x: target.x + (mid.x - target.x) * 0.42,
      y: target.y + (mid.y - target.y) * 0.42,
    },
    mid,
  };
}

function scheduleInteractionCycle(key) {
  if (interactionTimers.has(key)) return;

  const timers = [
    window.setTimeout(() => {
      const state = interactionState.get(key);
      if (state) {
        state.phase = 'hold';
        renderPresence(currentModel);
      }
    }, 1200),
    window.setTimeout(() => {
      const state = interactionState.get(key);
      if (state) {
        state.phase = 'separate';
        renderPresence(currentModel);
      }
    }, 3200),
    window.setTimeout(() => {
      const state = interactionState.get(key);
      if (state) {
        state.phase = 'settled';
        renderPresence(currentModel);
      }
      interactionTimers.delete(key);
    }, 4700),
  ];

  interactionTimers.set(key, timers);
}

function updateInteractionState(model) {
  const activeKeys = new Set();

  model.dependencies.forEach(dependency => {
    const key = `${dependency.sourceId}->${dependency.targetId}`;
    activeKeys.add(key);
    const current = interactionState.get(key);
    if (!current) {
      interactionState.set(key, { ...dependency, phase: 'approach' });
      scheduleInteractionCycle(key);
      return;
    }

    current.sourceZoneId = dependency.sourceZoneId;
    current.targetZoneId = dependency.targetZoneId;
    current.label = dependency.label;
  });

  Array.from(interactionState.keys()).forEach(key => {
    if (!activeKeys.has(key)) {
      interactionState.delete(key);
      const timers = interactionTimers.get(key) || [];
      timers.forEach(timer => window.clearTimeout(timer));
      interactionTimers.delete(key);
    }
  });
}

function buildSceneLayout(model) {
  const baseLayout = buildBaseLayout(model);
  updateInteractionState(model);

  const dependencyLines = [];
  const highlightedAgents = new Map();

  model.dependencies.forEach(dependency => {
    const source = baseLayout.get(dependency.sourceId);
    const target = baseLayout.get(dependency.targetId);
    if (!source || !target) return;

    const key = `${dependency.sourceId}->${dependency.targetId}`;
    const state = interactionState.get(key) || { phase: 'approach' };
    const meeting = getMeetingPoints(source, target);
    const isEncounterPhase = state.phase === 'approach' || state.phase === 'hold';

    if (isEncounterPhase) {
      baseLayout.set(dependency.sourceId, { ...source, ...meeting.source, interactionRole: 'source' });
      baseLayout.set(dependency.targetId, { ...target, ...meeting.target, interactionRole: 'target' });
    }

    highlightedAgents.set(dependency.sourceId, {
      tone: dependency.type,
      label: dependency.label,
      phase: state.phase,
    });
    highlightedAgents.set(dependency.targetId, {
      tone: 'linked',
      label: dependency.label,
      phase: state.phase,
    });

    const lineFrom = isEncounterPhase ? meeting.source : source;
    const lineTo = isEncounterPhase ? meeting.target : target;
    dependencyLines.push({
      ...dependency,
      phase: state.phase,
      x1: lineFrom.x,
      y1: lineFrom.y,
      x2: lineTo.x,
      y2: lineTo.y,
      mx: meeting.mid.x,
      my: meeting.mid.y,
    });
  });

  return { positions: baseLayout, dependencyLines, highlightedAgents };
}

function buildAgentToken(agent, isNew) {
  const token = document.createElement('button');
  token.type = 'button';
  token.className = `agent-token ${agent.status} ${agent.employmentTone}${isNew ? ' is-new' : ''}`;
  token.dataset.agentId = agent.id;
  token.title = agent.name;
  token.innerHTML = `
    <span class="agent-token__status-dot"></span>
    <span class="agent-token__avatar">${escapeHtml(agent.avatar)}</span>
    <span class="agent-token__body">
      <span class="agent-token__name">${escapeHtml(agent.shortName)}</span>
      <span class="agent-token__meta">${escapeHtml(agent.role)}</span>
      <span class="agent-token__footer">
        <span class="mini-badge ${escapeHtml(agent.status)}">${escapeHtml(agent.status)}</span>
        <span class="agent-token__project">${escapeHtml(agent.project)}</span>
      </span>
    </span>
  `;

  token.addEventListener('mouseenter', () => {
    hoveredAgentId = agent.id;
    renderDetail(currentModel);
  });

  token.addEventListener('mouseleave', () => {
    if (hoveredAgentId === agent.id) {
      hoveredAgentId = null;
      renderDetail(currentModel);
    }
  });

  token.addEventListener('click', () => {
    selectedAgentId = selectedAgentId === agent.id ? null : agent.id;
    renderPresence(currentModel);
    renderDetail(currentModel);
  });

  return token;
}

function renderDependencyLayer(sceneLayout) {
  const layer = document.getElementById('dependencyLayer');
  layer.setAttribute('viewBox', '0 0 100 100');

  layer.innerHTML = sceneLayout.dependencyLines.map(line => `
    <g class="dependency-link ${escapeHtml(line.type)} ${escapeHtml(line.phase)}">
      <line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}"></line>
      <circle cx="${line.mx}" cy="${line.my}" r="1.4"></circle>
    </g>
  `).join('');
}

function renderPresence(model) {
  if (!model) return;

  const sceneLayout = buildSceneLayout(model);
  renderDependencyLayer(sceneLayout);

  model.zones.forEach(zone => {
    const zoneAgentsNode = document.querySelector(`[data-zone-agents="${zone.id}"]`);
    if (!zoneAgentsNode) return;

    const existingNodes = new Map(
      Array.from(zoneAgentsNode.querySelectorAll('[data-agent-id]')).map(node => [node.dataset.agentId, node])
    );

    zone.agents.forEach(agent => {
      const position = sceneLayout.positions.get(agent.id);
      if (!position) return;

      let node = existingNodes.get(agent.id);
      if (!node) {
        node = buildAgentToken(agent, !knownAgentIds.has(agent.id));
        zoneAgentsNode.appendChild(node);
      }

      const interaction = sceneLayout.highlightedAgents.get(agent.id);
      node.className = `agent-token ${agent.status} ${agent.employmentTone}`
        + `${selectedAgentId === agent.id ? ' is-selected' : ''}`
        + `${hoveredAgentId === agent.id ? ' is-hovered' : ''}`
        + `${interaction ? ' is-interacting' : ''}`
        + `${interaction?.tone ? ` interaction-${interaction.tone}` : ''}`
        + `${interaction?.phase === 'hold' ? ' is-holding' : ''}`
        + `${!knownAgentIds.has(agent.id) ? ' is-new' : ''}`;

      node.style.gridColumn = String(position.col);
      node.style.gridRow = String(position.row);
      node.querySelector('.agent-token__name').textContent = agent.shortName;
      node.querySelector('.agent-token__meta').textContent = agent.role;
      node.querySelector('.agent-token__avatar').textContent = agent.avatar;
      node.querySelector('.mini-badge').className = `mini-badge ${agent.status}`;
      node.querySelector('.mini-badge').textContent = agent.status;
      node.querySelector('.agent-token__project').textContent = agent.project;
      node.setAttribute('aria-label', `${agent.name}, ${agent.role}, status ${agent.status}`);
      node.dataset.zoneId = agent.zoneId;
      if (interaction?.label) {
        node.dataset.interaction = interaction.label;
      } else {
        delete node.dataset.interaction;
      }
      existingNodes.delete(agent.id);
    });

    existingNodes.forEach(node => node.remove());
  });
}

function renderSemantics(model) {
  const label = document.getElementById('lastUpdated');
  label.textContent = model.updatedAt
    ? `Atualizado: ${escapeHtml(model.updatedAt)} · ${escapeHtml(model.semantics.movementTrigger)}`
    : 'Atualizado: -';
}

// --- Gather-like world layer ---
const WORLD_ZONE_POSITIONS = {
  'Engineering':    { x:  8, y: 15 },   // coding zone
  'Operations':    { x:  8, y: 62 },   // work zone
  'Communications':{ x: 46, y: 62 },   // social zone
  'People Ops':    { x: 78, y: 15 },   // people-ops zone
  'Quality':       { x: 46, y: 15 },   // qa zone
};

const WORLD_TEAM_MAP = {
  'Engineering': 'Engineering',
  'Operations': 'Operations',
  'Communications': 'Communications',
  'People Ops': 'People Ops',
  'Quality': 'Quality',
};

function teamToZone(team) {
  return WORLD_TEAM_MAP[team] || 'Engineering';
}

function getInitials(name) {
  const parts = String(name || '??').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function renderWorld(model) {
  if (!model) return;
  const world = document.getElementById('world');
  if (!world) return;

  // group agents by zone to compute offsets
  const zoneGroups = {};
  model.agents.forEach(agent => {
    const zone = teamToZone(agent.team);
    if (!zoneGroups[zone]) zoneGroups[zone] = [];
    zoneGroups[zone].push(agent);
  });

  // count per zone for offset base
  const zoneCount = {};
  Object.keys(zoneGroups).forEach(zone => {
    zoneCount[zone] = 0;
  });

  const existing = new Map(
    Array.from(world.querySelectorAll('.agent-world-token')).map(n => [n.dataset.id, n])
  );

  model.agents.forEach(agent => {
    const zone = teamToZone(agent.team);
    const base = WORLD_ZONE_POSITIONS[zone] || { x: 20, y: 20 };
    const idx = zoneCount[zone]++;
    const offsetX = idx * 5;
    const offsetY = idx * 5;
    const x = base.x + offsetX;
    const y = base.y + offsetY;

    let node = existing.get(agent.id);
    if (!node) {
      node = document.createElement('div');
      node.className = 'agent-world-token';
      node.dataset.id = agent.id;
      node.addEventListener('click', () => {
        selectedAgentId = agent.id;
        renderDetail(model);
      });
      node.innerHTML = `
        <div class="avatar-circle"></div>
        <span class="avatar-label"></span>
      `;
      world.appendChild(node);
    }

    node.style.transform = `translate(${x}%, ${y}%)`;
    node.className = `agent-world-token state-${agent.status}${agent.employmentStatus === 'contractor' ? ' contractor' : ''}`;
    node.dataset.team = agent.team;
    node.querySelector('.avatar-circle').textContent = getInitials(agent.name);
    node.querySelector('.avatar-label').textContent = agent.name.split(/\s/)[0];
    node.title = `${agent.name} · ${agent.status}`;
    existing.delete(agent.id);
  });

  existing.forEach(node => node.remove());
}

function renderAll(model) {
  currentModel = model;
  ensureSelectionStillExists(model);
  bootstrapOffice(model);
  renderSummary(model);
  updateZoneChrome(model);
  renderPresence(model);
  renderWorld(model);
  renderDetail(model);
  renderSemantics(model);
  updateKnownAgents(model);
}

async function refresh() {
  try {
    const [statusData, eventsData] = await Promise.all([
      loadJson(STATUS_FILE),
      loadJson(EVENTS_FILE),
    ]);
    const model = buildVisualModel(statusData, eventsData);
    renderAll(model);
  } catch (error) {
    document.getElementById('office').innerHTML = `<div class="zone-empty">Erro: ${escapeHtml(error.message)}</div>`;
    document.getElementById('detail').className = 'detail-empty';
    document.getElementById('detail').innerHTML = 'Falha ao carregar estado.';
    document.getElementById('lastUpdated').textContent = 'Falha ao carregar';
  }
}

document.getElementById('refreshBtn').addEventListener('click', refresh);
refresh();
setInterval(refresh, POLL_INTERVAL_MS);
