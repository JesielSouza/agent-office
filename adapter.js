const STATUS_META = {
  idle: { label: 'Idle', tone: 'idle' },
  running: { label: 'Running', tone: 'running' },
  blocked: { label: 'Blocked', tone: 'blocked' },
  waiting_review: { label: 'Waiting review', tone: 'waiting_review' },
  done: { label: 'Done', tone: 'done' },
};

const ZONES = [
  {
    id: 'coding',
    label: 'Coding',
    description: 'Bullpen técnico · execução e refatoração',
    ambiance: 'bancadas + monitores',
    sceneLabel: 'exec benches',
    anchor: { x: 17, y: 18 },
    slots: [
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 4, row: 1 },
      { col: 1, row: 2 },
      { col: 2, row: 2 },
    ],
  },
  {
    id: 'qa',
    label: 'QA',
    description: 'Checkpoint de validação e review',
    ambiance: 'checkpoint + painel',
    sceneLabel: 'validation desk',
    anchor: { x: 50, y: 18 },
    slots: [
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 4, row: 1 },
      { col: 1, row: 2 },
    ],
  },
  {
    id: 'people-ops',
    label: 'People Ops',
    description: 'Alocação, onboarding e capacidade',
    ambiance: 'staffing desk + board',
    sceneLabel: 'staffing desk',
    anchor: { x: 83, y: 18 },
    slots: [
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 4, row: 1 },
      { col: 1, row: 2 },
    ],
  },
  {
    id: 'work',
    label: 'Work',
    description: 'Mesa de operação, backlog e análise',
    ambiance: 'ops desk + board',
    sceneLabel: 'backlog desk',
    anchor: { x: 17, y: 76 },
    slots: [
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 4, row: 1 },
      { col: 1, row: 2 },
      { col: 2, row: 2 },
    ],
  },
  {
    id: 'social',
    label: 'Social',
    description: 'Comms, release wall e coordenação',
    ambiance: 'release wall + station',
    sceneLabel: 'comms corner',
    anchor: { x: 50, y: 82 },
    slots: [
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 4, row: 1 },
      { col: 1, row: 2 },
    ],
  },
  {
    id: 'flex',
    label: 'Flex',
    description: 'Docking spots para entrada sob demanda',
    ambiance: 'docking bays',
    sceneLabel: 'docking spots',
    anchor: { x: 83, y: 82 },
    slots: [
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 4, row: 1 },
      { col: 1, row: 2 },
    ],
  },
];

const ZONE_BY_ID = Object.fromEntries(ZONES.map(zone => [zone.id, zone]));

const EMPLOYMENT_META = {
  employee: { label: 'Fixo', tone: 'employee' },
  contractor: { label: 'Contratado dinâmico', tone: 'contractor' },
  dynamic: { label: 'Contratado dinâmico', tone: 'contractor' },
};

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalize(value) {
  return String(value || '').trim().toLowerCase();
}

function getLatestEvent(agentId, events) {
  return events
    .filter(event => event.agentId === agentId)
    .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))[0] || null;
}

function getEmployment(agent) {
  return EMPLOYMENT_META[agent.employmentStatus] || EMPLOYMENT_META.employee;
}

function inferOperationalZone(agent) {
  const id = normalize(agent.id);
  const team = normalize(agent.team);
  const role = normalize(agent.role);
  const employmentStatus = normalize(agent.employmentStatus);
  const origin = normalize(agent.origin);
  const status = normalize(agent.status);

  if (id === 'hr' || team.includes('people ops') || role.includes('people ops')) {
    return {
      zoneId: 'people-ops',
      reason: 'papel de people ops ocupa a mesa de alocação e onboarding',
      semanticRule: 'role->people-ops',
    };
  }

  if (status === 'waiting_review') {
    return {
      zoneId: 'qa',
      reason: 'status waiting_review desloca o agente para o checkpoint de validação',
      semanticRule: 'status->qa',
    };
  }

  if (status === 'blocked') {
    return {
      zoneId: 'work',
      reason: 'status blocked desloca o agente para a mesa de operação para destravar dependências',
      semanticRule: 'status->work',
    };
  }

  if (employmentStatus === 'contractor' || employmentStatus === 'dynamic' || origin === 'dynamic_hire') {
    return {
      zoneId: 'flex',
      reason: 'contratado dinâmico repousa no dock flex quando não está em review/bloqueio',
      semanticRule: 'employment->flex',
    };
  }

  if (id.includes('qa') || team.includes('quality') || role.includes('validacao') || role.includes('review')) {
    return {
      zoneId: 'qa',
      reason: 'papel de validação fica no checkpoint de QA',
      semanticRule: 'role->qa',
    };
  }

  if (id === 'social' || team.includes('communication') || team.includes('communications') || role.includes('comunicacao')) {
    return {
      zoneId: 'social',
      reason: 'comunicação e release ficam no canto de coordenação',
      semanticRule: 'role->social',
    };
  }

  if (id === 'work' || team.includes('operations') || role.includes('documentacao') || role.includes('backlog') || role.includes('analise')) {
    return {
      zoneId: 'work',
      reason: 'operação, backlog e análise ficam na mesa work',
      semanticRule: 'role->work',
    };
  }

  return {
    zoneId: 'coding',
    reason: 'fallback operacional: execução técnica fica no bullpen de coding',
    semanticRule: 'fallback->coding',
  };
}

function getAvatar(agent) {
  const zone = inferOperationalZone(agent).zoneId;
  if (zone === 'people-ops') return '🧑‍💼';
  if (zone === 'qa') return '🧪';
  if (zone === 'work') return '📋';
  if (zone === 'social') return '📣';
  if (zone === 'flex') return '🧩';
  return '🛠️';
}

function getRoleLabel(agent) {
  return agent.role || agent.team || 'Sem papel';
}

function getShortName(name, fallbackId) {
  const safeName = String(name || fallbackId || 'agent').trim();
  const parts = safeName.split(/\s+/).filter(Boolean);

  if (parts.length === 1) {
    return parts[0].slice(0, 14);
  }

  return `${parts[0]} ${parts.at(-1)[0]}.`.slice(0, 16);
}

function buildDependency(agent, agentIndex) {
  const dependentStatus = normalize(agent.status);
  const targetId = agent.reportsTo || agent.manager || null;

  if (!targetId || !['blocked', 'waiting_review'].includes(dependentStatus)) {
    return null;
  }

  const target = agentIndex.get(targetId);
  if (!target) return null;

  return {
    sourceId: agent.id,
    targetId: target.id,
    targetName: target.name || target.id,
    type: dependentStatus === 'waiting_review' ? 'review' : 'unblock',
    label: dependentStatus === 'waiting_review'
      ? `Aguardando validação/resposta de ${target.name || target.id}`
      : `Bloqueado aguardando destrava de ${target.name || target.id}`,
    semanticRule: 'reportsTo/manager + status crítico => dependência operacional visível',
  };
}

function buildAgent(agent, events, tasksByAgentId, agentIndex) {
  const latestEvent = getLatestEvent(agent.id, events);
  const task = tasksByAgentId.get(agent.id) || null;
  const operationalZone = inferOperationalZone(agent);
  const status = STATUS_META[agent.status] ? agent.status : 'idle';
  const employment = getEmployment(agent);
  const hydrated = {
    id: agent.id,
    name: agent.name || agent.id,
    shortName: getShortName(agent.name, agent.id),
    role: getRoleLabel(agent),
    team: agent.team || '-',
    project: agent.project || latestEvent?.project || task?.project || '-',
    status,
    statusLabel: STATUS_META[status].label,
    employmentStatus: agent.employmentStatus || 'employee',
    employmentLabel: employment.label,
    employmentTone: employment.tone,
    zoneId: operationalZone.zoneId,
    zoneLabel: ZONE_BY_ID[operationalZone.zoneId]?.label || operationalZone.zoneId,
    zoneReason: operationalZone.reason,
    zoneSemanticRule: operationalZone.semanticRule,
    avatar: getAvatar(agent),
    summary: agent.summary || task?.summary || latestEvent?.details || 'Sem resumo',
    taskTitle: agent.task || task?.title || latestEvent?.title || 'Sem tarefa explícita',
    sessionKey: agent.sessionKey || latestEvent?.sessionKey || '-',
    updatedAt: agent.updatedAt || latestEvent?.timestamp || null,
    startedAt: agent.startedAt || null,
    latestEventType: latestEvent?.type || null,
    latestEventTitle: latestEvent?.title || null,
    reportsTo: agent.reportsTo || null,
    manager: agent.manager || null,
    origin: agent.origin || '-',
    branch: agent.branch || latestEvent?.branch || null,
    pr: agent.pr || latestEvent?.pr || null,
    prUrl: latestEvent?.prUrl || null,
  };

  hydrated.dependency = buildDependency(agent, agentIndex);
  return hydrated;
}

function buildVisualModel(statusData, eventsData) {
  const events = Array.isArray(eventsData?.events) ? eventsData.events : [];
  const statusAgents = Array.isArray(statusData?.agents) ? statusData.agents : [];
  const tasksByAgentId = new Map(
    (Array.isArray(statusData?.tasks) ? statusData.tasks : []).map(task => [task.agentId, task])
  );
  const agentIndex = new Map(statusAgents.map(agent => [agent.id, agent]));
  const agents = statusAgents.map(agent => buildAgent(agent, events, tasksByAgentId, agentIndex));

  const dependencies = agents
    .filter(agent => agent.dependency)
    .map(agent => ({
      ...agent.dependency,
      sourceZoneId: agent.zoneId,
      targetZoneId: agents.find(item => item.id === agent.dependency.targetId)?.zoneId || null,
    }));

  const zones = ZONES.map(zone => {
    const zoneAgents = agents
      .filter(agent => agent.zoneId === zone.id)
      .sort((a, b) => {
        const priority = { blocked: 0, waiting_review: 1, running: 2, idle: 3, done: 4 };
        return (priority[a.status] ?? 99) - (priority[b.status] ?? 99) || a.name.localeCompare(b.name);
      });

    const criticalCount = zoneAgents.filter(agent => agent.status === 'blocked' || agent.status === 'waiting_review').length;

    return {
      ...zone,
      agents: zoneAgents,
      criticalCount,
      runningCount: zoneAgents.filter(agent => agent.status === 'running').length,
      hasCritical: criticalCount > 0,
    };
  });

  const counts = agents.reduce((acc, agent) => {
    acc.total += 1;
    acc[agent.status] = (acc[agent.status] || 0) + 1;
    if (agent.zoneId === 'people-ops') acc.peopleOps += 1;
    if (agent.zoneId === 'flex') acc.contractors += 1;
    if (agent.dependency) acc.waitingOnDependency += 1;
    return acc;
  }, { total: 0, idle: 0, running: 0, blocked: 0, waiting_review: 0, done: 0, peopleOps: 0, contractors: 0, waitingOnDependency: 0 });

  return {
    updatedAt: [statusData?.updatedAt, eventsData?.updatedAt].filter(Boolean).sort().at(-1) || null,
    agents,
    zones,
    counts,
    dependencies,
    semantics: {
      version: 'spatial-v1',
      movementTrigger: 'Mudança de status, presença ou dependência inferida a partir do snapshot real + eventos atuais.',
      dependencyRule: 'Dependência operacional só aparece quando o agente está blocked/waiting_review e aponta para reportsTo/manager existente no snapshot.',
      zoneRules: [
        'role=people ops -> people-ops',
        'status=waiting_review -> qa',
        'status=blocked -> work',
        'employment=contractor|dynamic or origin=dynamic_hire -> flex',
        'role/team de QA -> qa',
        'role/team de Operations -> work',
        'role/team de Communications -> social',
        'fallback -> coding',
      ],
    },
  };
}
