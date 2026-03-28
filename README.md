# Agent Office · Live View

Visualização multi-agente em tempo real — escritório top-down com bonecos CSS animados.

## Como abrir

```powershell
cd "C:\Users\Administrador\.openclaw\workspace"
python -m http.server 8787
```

Depois abra no navegador:
- **Office (com bonecos + zoom/pan + logs):** http://localhost:8787/agents-visual/office.html
- **World (dots por zona):** http://localhost:8787/agents-visual/world.html

## Funcionalidades

### Office.html (view atual)
- Mapa navegável com **zoom** (scroll) e **arrastar** (mouse)
- 6 zonas: Engineering, QA, People Ops, Work, Social, Flex
- Bonecos CSS animados: cabeça com olhos, torso colorido por team, pernas
- Sala de reunião central (mesa oval + 8 cadeiras)
- **Botão "Chamar Todos"** — puxa agentes para reunião no centro
- **Painel de reunião** — sempre visível, lista participantes
- **Painel de Logs** — toggle no canto inferior esquerdo
  - Polling de `events.json` (a cada 10s)
  - Polling de `status.json` (a cada 5s)
  - Filtros: Todos / Status / Reunião / Tarefas
- Hover nos bonecos com tooltip (nome, role, status, team, task)
- Reset de zoom com botão direito ou "Reset"

### World.html (view original)
- Zonas com dots coloridos por status
- Linhas de dependência entre agentes
- Polling de status.json

## Fontes de dados
- `../agents/status.json` — snapshot operacional dos agentes (polling 5s)
- `../agents/events.json` — log de eventos do sistema (polling 10s)

## Bugs conhecidos (não resolvidos)

### Painel de reunião — "sumia e não funcionava"
- **Sintoma:** botão "Chamar Todos" não respondia após a primeira interação
- **Causa provável:** `panel.style.display = 'none'` em `updateMeetingPanel()` quando `count === 0`
- **Fix aplicado (parcial):** remoção do `display:none`, `updateMeetingPanel()` chamada no startup
- **Status:** necesita validação — usuário reportou "não está" antes do push
- **Próximo passo:** verificar `callMeeting()` e binding do botão (`DOMContentLoaded`)

## Arquivos

```
agents-visual/
├── office.html    # View principal (bonecos + zoom/pan + logs)
├── world.html     # View original (dots por zona)
├── app.js        # Lógica principal (world.html)
├── adapter.js    # Adapter de slots por zona
├── styles.css    # Estilos (world.html)
├── README.md     # Este arquivo
```

## Estrutura de zona → slots

```javascript
ZONE_SLOTS = {
  'Engineering':   [{x:18,y:82}, {x:18,y:210}, {x:18,y:340}],
  'Quality':       [{x:44,y:82}],
  'People Ops':    [{x:76,y:82}],
  'Operations':    [{x:18,y:72}],
  'Communications':[{x:44,y:72}],
  'Flex':         [{x:76,y:72}],
};
```

## Roadmap (próximos cortes)
1. ✅ Mapa navegável com zoom/pan
2. ✅ Sala de reunião central
3. ✅ Painel de logs em tempo real
4. 🔴 Fix botão "Chamar Todos" (urgente)
5. ⬜ Painel de empresa (info fixa)
6. ⬜ Painel de tarefas (to-do list)
7. ⬜ CEO autônomo (despertar periódico)
8. ⬜ Estética Pixel Art refinada
