(function () {
  'use strict';

  var STORAGE_KEY = 'rack_patch_326x32_state_v1';
  var DMX_STORAGE_KEY = 'rack_patch_326x32_dmx_v1';
  var YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/@antoniobatista-w7i'; // Cole aqui o link do seu canal no YouTube antes de compilar
  var TOTAL_CHANNELS = 36;
  var TOTAL_OUTLETS = 72;
  var DMX_SLOTS_PER_BOX = 4;
  var DMX_PORTS_PER_BOX = 8;
  var MIN_DMX_BOXES = 1;
  var MAX_DMX_BOXES = 24;
  var DEFAULT_DMX_BOXES = 1;

  var CABLE_COLORS = [
    { name: 'Vermelho', hex: '#EF4444', ringHex: '#FCA5A5', textOnColor: '#FFFFFF', code: 'VM' },
    { name: 'Azul', hex: '#3B82F6', ringHex: '#93C5FD', textOnColor: '#FFFFFF', code: 'AZ' },
    { name: 'Amarelo', hex: '#EAB308', ringHex: '#FDE047', textOnColor: '#0F172A', code: 'AM' },
    { name: 'Verde', hex: '#22C55E', ringHex: '#86EFAC', textOnColor: '#0F172A', code: 'VD' },
    { name: 'Preto', hex: '#1E293B', ringHex: '#64748B', textOnColor: '#FFFFFF', code: 'PT' },
    { name: 'Branco', hex: '#F8FAFC', ringHex: '#CBD5E1', textOnColor: '#0F172A', code: 'BR' },
    { name: 'Laranja', hex: '#F97316', ringHex: '#FDBA74', textOnColor: '#0F172A', code: 'LJ' },
    { name: 'Roxo', hex: '#A855F7', ringHex: '#D8B4FE', textOnColor: '#FFFFFF', code: 'RX' },
    { name: 'Rosa', hex: '#EC4899', ringHex: '#F9A8D4', textOnColor: '#FFFFFF', code: 'RS' },
    { name: 'Cinza', hex: '#64748B', ringHex: '#CBD5E1', textOnColor: '#FFFFFF', code: 'CZ' },
  ];

  var COLOR_MAP = {};
  CABLE_COLORS.forEach(function (c) {
    COLOR_MAP[c.name] = c;
  });

  var RACK_UNITS = [
    { label: 'Módulo 01 · Tomadas 1 – 12', start: 1, end: 12 },
    { label: 'Módulo 02 · Tomadas 13 – 24', start: 13, end: 24 },
    { label: 'Módulo 03 · Tomadas 25 – 36', start: 25, end: 36 },
  ];

  // State
  var state = loadState();
  var selectedOutletId = '1A';
  var sectorFilter = null;
  var currentView = 'rack'; // 'rack' | 'table' | 'dmx'
  var editorColor = 'Vermelho';
  var tableStatusFilter = 'all';
  var tableColorFilter = 'all';
  var tableSearch = '';
  var includeEmptyLabels = false;
  var nameModalMode = null; // 'create' | 'rename'
  var confirmCallback = null;
  var toastTimer = null;

  // DMX State
  var dmxState = loadDmxState();
  var selectedDmxPortId = '1-1-IN';
  var dmxSectorFilter = null;
  var dmxEditorColor = 'Azul';

  // Helpers
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function createRack(name) {
    return {
      id: 'rack_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name: name,
      patches: {},
      createdAt: Date.now(),
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed.racks) && parsed.racks.length > 0) {
          var exists = parsed.racks.some(function (r) {
            return r.id === parsed.activeRackId;
          });
          return {
            racks: parsed.racks,
            activeRackId: exists ? parsed.activeRackId : parsed.racks[0].id,
          };
        }
      }
    } catch (e) {
      // Ignore parse errors
    }
    var initial = createRack('Rack 01 · Principal');
    return { racks: [initial], activeRackId: initial.id };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage quota errors
    }
  }

  function getActiveRack() {
    for (var i = 0; i < state.racks.length; i += 1) {
      if (state.racks[i].id === state.activeRackId) return state.racks[i];
    }
    return state.racks[0];
  }

  function getAllOutletIds() {
    var ids = [];
    for (var ch = 1; ch <= TOTAL_CHANNELS; ch += 1) {
      ids.push(ch + 'A');
      ids.push(ch + 'B');
    }
    return ids;
  }

  function parseOutletId(outletId) {
    var slot = outletId.endsWith('B') ? 'B' : 'A';
    var channel = parseInt(outletId.slice(0, -1), 10) || 1;
    return { channel: channel, slot: slot };
  }

  function getParallelOutletId(outletId) {
    var parts = parseOutletId(outletId);
    return parts.channel + (parts.slot === 'A' ? 'B' : 'A');
  }

  function getNextChannelTopId(outletId) {
    var parts = parseOutletId(outletId);
    return parts.channel < TOTAL_CHANNELS ? parts.channel + 1 + 'A' : '1A';
  }

  function countPatches(rack) {
    return Object.keys(rack.patches).length;
  }

  function showToast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.add('hidden');
    }, 2400);
  }

  function validateSectorFilter() {
    if (!sectorFilter) return;
    var rack = getActiveRack();
    var stillExists = Object.keys(rack.patches).some(function (id) {
      var key = (rack.patches[id].sector || '').trim() || '__NONE__';
      return key === sectorFilter;
    });
    if (!stillExists) sectorFilter = null;
  }

  function getSectorStats(rack) {
    var map = {};
    Object.keys(rack.patches).forEach(function (id) {
      var key = (rack.patches[id].sector || '').trim() || '__NONE__';
      map[key] = (map[key] || 0) + 1;
    });
    return Object.keys(map)
      .sort(function (a, b) {
        if (a === '__NONE__') return 1;
        if (b === '__NONE__') return -1;
        return a.localeCompare(b, 'pt-BR');
      })
      .map(function (key) {
        return {
          key: key,
          label: key === '__NONE__' ? 'Sem setor' : key,
          count: map[key],
        };
      });
  }

  // DMX Helpers
  function clampDmxBoxCount(count) {
    var num = Math.round(Number(count) || DEFAULT_DMX_BOXES);
    return Math.min(MAX_DMX_BOXES, Math.max(MIN_DMX_BOXES, num));
  }

  function makeDmxPortId(box, slot, side) {
    return box + '-' + slot + '-' + side;
  }

  function parseDmxPortId(portId) {
    var parts = String(portId || '1-1-IN').split('-');
    var box = Math.max(1, parseInt(parts[0], 10) || 1);
    var slot = Math.min(DMX_SLOTS_PER_BOX, Math.max(1, parseInt(parts[1], 10) || 1));
    var side = parts[2] === 'OUT' ? 'OUT' : 'IN';
    return { box: box, slot: slot, side: side };
  }

  function getOppositeDmxPortId(portId) {
    var parts = parseDmxPortId(portId);
    return makeDmxPortId(parts.box, parts.slot, parts.side === 'IN' ? 'OUT' : 'IN');
  }

  function formatDmxPortShort(portId) {
    var parts = parseDmxPortId(portId);
    return 'Cx' + parts.box + ' · ' + (parts.side === 'IN' ? 'E' : 'S') + parts.slot;
  }

  function getAllDmxPortIds(boxCount) {
    var ids = [];
    for (var box = 1; box <= boxCount; box += 1) {
      for (var slot = 1; slot <= DMX_SLOTS_PER_BOX; slot += 1) {
        ids.push(makeDmxPortId(box, slot, 'IN'));
        ids.push(makeDmxPortId(box, slot, 'OUT'));
      }
    }
    return ids;
  }

  function getNextDmxPortId(portId, boxCount) {
    var parts = parseDmxPortId(portId);
    if (parts.slot < DMX_SLOTS_PER_BOX) {
      return makeDmxPortId(parts.box, parts.slot + 1, parts.side);
    }
    if (parts.box < boxCount) {
      return makeDmxPortId(parts.box + 1, 1, parts.side);
    }
    return makeDmxPortId(1, 1, parts.side);
  }

  function isDmxBoxInputsFull(box, patches) {
    for (var slot = 1; slot <= DMX_SLOTS_PER_BOX; slot += 1) {
      if (!patches[makeDmxPortId(box, slot, 'IN')]) {
        return false;
      }
    }
    return true;
  }

  function findNextFreeDmxInPortId(boxCount, patches, startBox) {
    var safeBoxes = clampDmxBoxCount(boxCount);
    var clampedStart = Math.max(1, Math.min(safeBoxes, startBox || 1));
    for (var offset = 0; offset < safeBoxes; offset += 1) {
      var box = ((clampedStart - 1 + offset) % safeBoxes) + 1;
      for (var slot = 1; slot <= DMX_SLOTS_PER_BOX; slot += 1) {
        var id = makeDmxPortId(box, slot, 'IN');
        if (!patches[id]) {
          return id;
        }
      }
    }
    return null;
  }

  function getNextFreeDmxPortId(currentId, boxCount, patches, excludeId) {
    var safeBoxes = clampDmxBoxCount(boxCount);
    var totalOnSide = safeBoxes * DMX_SLOTS_PER_BOX;
    var candidate = currentId;
    for (var step = 0; step < totalOnSide; step += 1) {
      candidate = getNextDmxPortId(candidate, safeBoxes);
      if (!patches[candidate] && candidate !== excludeId) {
        return candidate;
      }
    }
    return null;
  }

  function countActiveDmxPatches(dmx) {
    return Object.keys(dmx.patches).filter(function (id) {
      return parseDmxPortId(id).box <= dmx.boxCount;
    }).length;
  }

  function loadDmxState() {
    try {
      var raw = localStorage.getItem(DMX_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            boxCount: clampDmxBoxCount(parsed.boxCount),
            patches: parsed.patches && typeof parsed.patches === 'object' ? parsed.patches : {},
          };
        }
      }
    } catch (e) {
      // Ignore parse errors
    }
    return { boxCount: DEFAULT_DMX_BOXES, patches: {} };
  }

  function saveDmxState() {
    try {
      localStorage.setItem(DMX_STORAGE_KEY, JSON.stringify(dmxState));
    } catch (e) {
      // Ignore quota errors
    }
  }

  function validateDmxSectorFilter() {
    if (!dmxSectorFilter) return;
    var stillExists = Object.keys(dmxState.patches).some(function (id) {
      if (parseDmxPortId(id).box > dmxState.boxCount) return false;
      var key = (dmxState.patches[id].sector || '').trim() || '__NONE__';
      return key === dmxSectorFilter;
    });
    if (!stillExists) dmxSectorFilter = null;
  }

  function getDmxSectorStats() {
    var map = {};
    Object.keys(dmxState.patches).forEach(function (id) {
      if (parseDmxPortId(id).box > dmxState.boxCount) return;
      var key = (dmxState.patches[id].sector || '').trim() || '__NONE__';
      map[key] = (map[key] || 0) + 1;
    });
    return Object.keys(map)
      .sort(function (a, b) {
        if (a === '__NONE__') return 1;
        if (b === '__NONE__') return -1;
        return a.localeCompare(b, 'pt-BR');
      })
      .map(function (key) {
        return {
          key: key,
          label: key === '__NONE__' ? 'Sem setor' : key,
          count: map[key],
        };
      });
  }

  // Rendering
  function renderNavbarActions() {
    var clearBtn = document.getElementById('btn-clear-all');
    if (currentView === 'dmx') {
      clearBtn.disabled = countActiveDmxPatches(dmxState) === 0;
      clearBtn.title = 'Limpar todas as portas DMX';
    } else {
      var rack = getActiveRack();
      clearBtn.disabled = countPatches(rack) === 0;
      clearBtn.title = 'Limpar todas as tomadas';
    }
  }

  function renderRacksBar() {
    var container = document.getElementById('racks-tabs');
    var activeRack = getActiveRack();
    var html = state.racks
      .map(function (rack) {
        var active = rack.id === activeRack.id;
        var count = countPatches(rack);
        return (
          '<button type="button" class="rack-pill ' +
          (active ? 'active' : '') +
          '" data-rack-id="' +
          escapeHtml(rack.id) +
          '">' +
          '<span>' +
          escapeHtml(rack.name) +
          '</span>' +
          '<span class="rack-pill-count">' +
          count +
          '/' +
          TOTAL_OUTLETS +
          '</span>' +
          '</button>'
        );
      })
      .join('');
    container.innerHTML = html;

    var delBtn = document.getElementById('btn-delete-rack');
    if (state.racks.length > 1) {
      delBtn.classList.remove('hidden');
    } else {
      delBtn.classList.add('hidden');
    }
  }

  function renderSectorBar() {
    var bar = document.getElementById('sector-filter-bar');
    var rack = getActiveRack();
    var total = countPatches(rack);
    if (total === 0) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }

    bar.classList.remove('hidden');
    var stats = getSectorStats(rack);
    var html =
      '<span class="sector-label">Setor:</span>' +
      '<button type="button" class="sector-btn ' +
      (sectorFilter === null ? 'active' : '') +
      '" data-sector-key="__ALL__">' +
      '<span>Todos</span><span class="sector-count">' +
      total +
      '</span></button>';

    stats.forEach(function (sec) {
      var active = sectorFilter === sec.key;
      html +=
        '<button type="button" class="sector-btn ' +
        (active ? 'active' : '') +
        '" data-sector-key="' +
        escapeHtml(sec.key) +
        '">' +
        '<span>' +
        escapeHtml(sec.label) +
        '</span><span class="sector-count">' +
        sec.count +
        '</span></button>';
    });

    bar.innerHTML = html;
  }

  function renderOutletButton(ch, slot, rack) {
    var id = ch + slot;
    var patch = rack.patches[id];
    var isSelected = selectedOutletId === id;
    var matched =
      sectorFilter &&
      patch &&
      ((patch.sector || '').trim() || '__NONE__') === sectorFilter;

    var stateClass = '';
    if (sectorFilter && !matched) {
      stateClass = 'dimmed';
    } else if (isSelected) {
      stateClass = 'selected';
    } else if (sectorFilter && matched) {
      stateClass = 'highlighted';
    }

    if (patch) {
      var meta = COLOR_MAP[patch.color] || CABLE_COLORS[0];
      return (
        '<button type="button" class="outlet-btn ' +
        stateClass +
        '" data-outlet-id="' +
        id +
        '" aria-label="Tomada ' +
        id +
        ' patcheada ' +
        escapeHtml(patch.color) +
        ' Via ' +
        patch.via +
        '">' +
        '<div class="outlet-face-patched" style="background-color:' +
        meta.hex +
        ';border-color:' +
        meta.ringHex +
        ';box-shadow:0 2px 10px ' +
        meta.hex +
        '55;">' +
        '<svg viewBox="0 0 28 42" class="outlet-svg-patched" aria-hidden="true">' +
        '<polygon points="6,2 22,2 26,8 26,34 22,40 6,40 2,34 2,8" fill="#111520" stroke="rgba(0,0,0,0.55)" stroke-width="1.2"/>' +
        '<circle cx="14" cy="11.5" r="2.6" fill="#030508"/>' +
        '<circle cx="11.2" cy="21" r="2.6" fill="#030508"/>' +
        '<circle cx="14" cy="30.5" r="2.6" fill="#030508"/>' +
        '</svg>' +
        '<span class="outlet-slot" style="color:' +
        meta.textOnColor +
        '">' +
        slot +
        '</span>' +
        '<span class="outlet-via" style="color:' +
        meta.textOnColor +
        '">V' +
        patch.via +
        '</span>' +
        '</div></button>'
      );
    }

    return (
      '<button type="button" class="outlet-btn ' +
      stateClass +
      '" data-outlet-id="' +
      id +
      '" aria-label="Tomada ' +
      id +
      ' Livre">' +
      '<div class="outlet-face-free">' +
      '<svg viewBox="0 0 28 42" class="outlet-svg-free" aria-hidden="true">' +
      '<polygon points="6,2 22,2 26,8 26,34 22,40 6,40 2,34 2,8" fill="#4A0D0D" stroke="#330707" stroke-width="1.2"/>' +
      '<circle cx="14" cy="11.5" r="2.5" fill="#090B10"/>' +
      '<circle cx="11.3" cy="21" r="2.5" fill="#090B10"/>' +
      '<circle cx="14" cy="30.5" r="2.5" fill="#090B10"/>' +
      '</svg>' +
      '<span class="outlet-slot" style="color:rgba(255,255,255,0.45)">' +
      slot +
      '</span>' +
      '</div></button>'
    );
  }

  function renderRackModules() {
    var container = document.getElementById('rack-modules');
    var rack = getActiveRack();

    var html = RACK_UNITS.map(function (unit) {
      var cols = '';
      for (var ch = unit.start; ch <= unit.end; ch += 1) {
        var topId = ch + 'A';
        var bottomId = ch + 'B';
        var isColActive = selectedOutletId === topId || selectedOutletId === bottomId;
        var hasPatch = Boolean(rack.patches[topId] || rack.patches[bottomId]);
        var topMatch =
          sectorFilter &&
          rack.patches[topId] &&
          ((rack.patches[topId].sector || '').trim() || '__NONE__') === sectorFilter;
        var bottomMatch =
          sectorFilter &&
          rack.patches[bottomId] &&
          ((rack.patches[bottomId].sector || '').trim() || '__NONE__') === sectorFilter;
        var colMatch = Boolean(topMatch || bottomMatch);

        var numClass = 'ch-num';
        if (sectorFilter) {
          if (colMatch) numClass += isColActive ? ' active-col' : ' sector-match';
          else numClass += ' dimmed';
        } else if (isColActive) {
          numClass += ' active-col';
        } else if (hasPatch) {
          numClass += ' has-patch';
        }

        cols +=
          '<div class="rack-col">' +
          '<span class="' +
          numClass +
          '">' +
          ch +
          '</span>' +
          renderOutletButton(ch, 'A', rack) +
          '<div class="jumper-line ' +
          (sectorFilter && !colMatch ? 'dimmed' : '') +
          '" aria-hidden="true"></div>' +
          renderOutletButton(ch, 'B', rack) +
          '</div>';
      }

      return (
        '<section class="rack-unit" aria-label="' +
        escapeHtml(unit.label) +
        '">' +
        '<div class="rack-unit-inner">' +
        '<div class="rack-ear" aria-hidden="true"><span class="rack-screw"></span><span class="rack-screw"></span></div>' +
        '<div class="rack-grid">' +
        cols +
        '</div>' +
        '<div class="rack-ear" aria-hidden="true"><span class="rack-screw"></span><span class="rack-screw"></span></div>' +
        '</div></section>'
      );
    }).join('');

    container.innerHTML = html;
  }

  function renderColorGrid() {
    var grid = document.getElementById('color-grid');
    var label = document.getElementById('selected-color-label');
    var meta = COLOR_MAP[editorColor] || CABLE_COLORS[0];

    label.innerHTML =
      '<span class="swatch-mini" style="background-color:' +
      meta.hex +
      '"></span>' +
      escapeHtml(meta.name);

    grid.innerHTML = CABLE_COLORS.map(function (c) {
      var active = c.name === editorColor;
      return (
        '<button type="button" class="color-chip ' +
        (active ? 'active' : '') +
        '" data-color-name="' +
        c.name +
        '" style="background-color:' +
        c.hex +
        ';color:' +
        c.textOnColor +
        '" title="' +
        c.name +
        '">' +
        (active ? '✓ ' : '') +
        c.code +
        '</button>'
      );
    }).join('');
  }

  function syncEditorFromSelection() {
    var rack = getActiveRack();
    var patch = rack.patches[selectedOutletId];
    var parallelId = getParallelOutletId(selectedOutletId);
    var parallelPatch = rack.patches[parallelId];

    document.getElementById('editor-active-outlet').textContent = 'T' + selectedOutletId;
    document.getElementById('editor-parallel-title').textContent =
      'T' + parallelId + ' · ' + (parallelPatch ? 'V' + parallelPatch.via : 'Livre');
    document.getElementById('editor-parallel-sub').textContent = parallelPatch
      ? parallelPatch.fixture || parallelPatch.color
      : '';

    var viaInput = document.getElementById('input-via');
    var sectorInput = document.getElementById('input-sector');
    var fixtureInput = document.getElementById('input-fixture');

    if (patch) {
      editorColor = patch.color;
      viaInput.value = String(patch.via);
      sectorInput.value = patch.sector || '';
      fixtureInput.value = patch.fixture || '';
      document.getElementById('btn-remove-patch').classList.remove('hidden');
      document.getElementById('btn-save-patch').textContent = 'Salvar T' + selectedOutletId;
    } else {
      fixtureInput.value = '';
      document.getElementById('btn-remove-patch').classList.add('hidden');
      document.getElementById('btn-save-patch').textContent = 'Petchear T' + selectedOutletId;
    }

    // Recent sector suggestions
    var seen = {};
    var recents = [];
    Object.keys(rack.patches).forEach(function (id) {
      var s = (rack.patches[id].sector || '').trim();
      if (s && !seen[s] && recents.length < 4) {
        seen[s] = true;
        recents.push(s);
      }
    });

    document.getElementById('recent-sectors').innerHTML = recents
      .map(function (s) {
        return (
          '<button type="button" class="recent-chip" data-recent-sector="' +
          escapeHtml(s) +
          '">' +
          escapeHtml(s) +
          '</button>'
        );
      })
      .join('');

    renderColorGrid();
  }

  function renderTable() {
    var rack = getActiveRack();
    var allIds = getAllOutletIds();
    var patchedCount = countPatches(rack);
    var freeCount = TOTAL_OUTLETS - patchedCount;

    // Update segmented labels
    document.querySelectorAll('.seg-btn').forEach(function (btn) {
      var st = btn.getAttribute('data-status');
      btn.classList.toggle('active', st === tableStatusFilter);
      if (st === 'all') btn.textContent = 'Todas (' + TOTAL_OUTLETS + ')';
      if (st === 'patched') btn.textContent = 'Patcheadas (' + patchedCount + ')';
      if (st === 'free') btn.textContent = 'Livres (' + freeCount + ')';
    });

    // Populate sector select
    var sectorSelect = document.getElementById('table-sector-filter');
    var stats = getSectorStats(rack);
    if (stats.length > 0) {
      sectorSelect.classList.remove('hidden');
      var opts = '<option value="all">Todos os setores</option>';
      stats.forEach(function (s) {
        opts +=
          '<option value="' +
          escapeHtml(s.key) +
          '" ' +
          (sectorFilter === s.key ? 'selected' : '') +
          '>' +
          escapeHtml(s.label) +
          '</option>';
      });
      sectorSelect.innerHTML = opts;
    } else {
      sectorSelect.classList.add('hidden');
    }

    var q = tableSearch.trim().toLowerCase();
    var filtered = allIds.filter(function (id) {
      var p = rack.patches[id];
      if (tableStatusFilter === 'patched' && !p) return false;
      if (tableStatusFilter === 'free' && p) return false;
      if (tableColorFilter !== 'all' && (!p || p.color !== tableColorFilter)) return false;
      if (sectorFilter) {
        if (!p) return false;
        var k = (p.sector || '').trim() || '__NONE__';
        if (k !== sectorFilter) return false;
      }
      if (!q) return true;
      var par = getParallelOutletId(id);
      var hay = [
        't' + id,
        id,
        'tomada ' + id,
        't' + par,
        p ? p.color : '',
        p ? 'via ' + p.via : 'livre',
        p ? p.sector : '',
        p ? p.fixture : '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    var emptyEl = document.getElementById('table-empty');
    var wrapEl = document.getElementById('table-wrap');
    var mobileListEl = document.getElementById('table-mobile-list');
    var tbody = document.getElementById('table-body');

    if (filtered.length === 0) {
      emptyEl.classList.remove('hidden');
      wrapEl.classList.add('hidden');
      mobileListEl.classList.add('hidden');
      return;
    }

    emptyEl.classList.add('hidden');
    wrapEl.classList.remove('hidden');
    mobileListEl.classList.remove('hidden');

    mobileListEl.innerHTML = filtered
      .map(function (id) {
        var p = rack.patches[id];
        var par = getParallelOutletId(id);
        var meta = p ? COLOR_MAP[p.color] : null;
        return (
          '<div class="mobile-patch-card">' +
          '<div class="mobile-patch-info">' +
          '<div class="mobile-patch-top">' +
          '<span class="mono mobile-patch-id" style="color:' +
          (p ? '#fcd34d' : '#94a3b8') +
          '">T' +
          id +
          '</span>' +
          '<span class="mono mobile-patch-par">Par T' +
          par +
          '</span>' +
          (p && meta
            ? '<span class="mobile-patch-color">' +
            '<span class="swatch-mini" style="background-color:' +
            meta.hex +
            '"></span>' +
            escapeHtml(p.color) +
            ' <span class="mono mobile-patch-via">· V' +
            p.via +
            '</span></span>'
            : '<span class="mobile-patch-free">— Livre</span>') +
          '</div>' +
          (p
            ? '<div class="mobile-patch-meta">' +
            '<strong>' +
            escapeHtml(p.fixture ? p.fixture : 'Sem aparelho') +
            '</strong>' +
            (p.sector ? ' <span>· ' + escapeHtml(p.sector) + '</span>' : '') +
            '</div>'
            : '') +
          '</div>' +
          '<div class="mobile-patch-actions">' +
          '<button type="button" class="btn btn-sm btn-surface" data-edit-outlet="' +
          id +
          '">' +
          (p ? 'Editar' : 'Petchear') +
          '</button>' +
          (p
            ? '<button type="button" class="btn btn-sm btn-danger" data-delete-outlet="' +
            id +
            '" aria-label="Remover T' +
            id +
            '">✕</button>'
            : '') +
          '</div>' +
          '</div>'
        );
      })
      .join('');

    tbody.innerHTML = filtered
      .map(function (id) {
        var p = rack.patches[id];
        var par = getParallelOutletId(id);
        var meta = p ? COLOR_MAP[p.color] : null;
        return (
          '<tr>' +
          '<td class="mono" style="font-weight:700;color:' +
          (p ? '#fcd34d' : '#94a3b8') +
          '">T' +
          id +
          '</td>' +
          '<td class="mono" style="color:#94a3b8">T' +
          par +
          '</td>' +
          '<td>' +
          (p && meta
            ? '<span style="display:inline-flex;align-items:center;gap:8px;font-weight:600">' +
            '<span class="swatch-mini" style="background-color:' +
            meta.hex +
            '"></span>' +
            escapeHtml(p.color) +
            '</span>'
            : '<span style="color:#64748b">— Livre</span>') +
          '</td>' +
          '<td class="text-right mono" style="font-weight:600">' +
          (p ? 'Via ' + p.via : '—') +
          '</td>' +
          '<td>' +
          escapeHtml(p && p.sector ? p.sector : '—') +
          '</td>' +
          '<td style="font-weight:600">' +
          escapeHtml(p && p.fixture ? p.fixture : '—') +
          '</td>' +
          '<td class="text-right">' +
          '<button type="button" class="btn btn-sm btn-surface" data-edit-outlet="' +
          id +
          '">' +
          (p ? 'Editar' : 'Petchear') +
          '</button>' +
          (p
            ? ' <button type="button" class="btn btn-sm btn-danger" data-delete-outlet="' +
            id +
            '" aria-label="Remover T' +
            id +
            '">✕</button>'
            : '') +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  // DMX Rendering
  function renderDmxConfigBar() {
    var activeCount = countActiveDmxPatches(dmxState);
    var totalPorts = dmxState.boxCount * DMX_PORTS_PER_BOX;
    document.getElementById('dmx-summary').textContent =
      activeCount + '/' + totalPorts + ' portas ativas';

    var qtyInput = document.getElementById('input-dmx-box-count');
    qtyInput.value = String(dmxState.boxCount);
    document.getElementById('btn-dmx-box-minus').disabled = dmxState.boxCount <= MIN_DMX_BOXES;
    document.getElementById('btn-dmx-box-plus').disabled = dmxState.boxCount >= MAX_DMX_BOXES;
  }

  function renderDmxSectorBar() {
    var bar = document.getElementById('dmx-sector-filter-bar');
    var total = countActiveDmxPatches(dmxState);
    if (total === 0) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }

    bar.classList.remove('hidden');
    var stats = getDmxSectorStats();
    var html =
      '<span class="sector-label">Setor:</span>' +
      '<button type="button" class="sector-btn ' +
      (dmxSectorFilter === null ? 'active' : '') +
      '" data-dmx-sector-key="__ALL__">' +
      '<span>Todos</span><span class="sector-count">' +
      total +
      '</span></button>';

    stats.forEach(function (sec) {
      var active = dmxSectorFilter === sec.key;
      html +=
        '<button type="button" class="sector-btn ' +
        (active ? 'active' : '') +
        '" data-dmx-sector-key="' +
        escapeHtml(sec.key) +
        '">' +
        '<span>' +
        escapeHtml(sec.label) +
        '</span><span class="sector-count">' +
        sec.count +
        '</span></button>';
    });

    bar.innerHTML = html;
  }

  function dmxPortMatchesSector(portId) {
    if (!dmxSectorFilter) return false;
    var p = dmxState.patches[portId];
    if (!p) return false;
    return ((p.sector || '').trim() || '__NONE__') === dmxSectorFilter;
  }

  function renderDmxPortButton(box, slot, side) {
    var portId = makeDmxPortId(box, slot, side);
    var p = dmxState.patches[portId];
    var isSelected = selectedDmxPortId === portId;
    var matched = dmxPortMatchesSector(portId);
    var sideCode = side === 'IN' ? 'E' : 'S';
    var sideFull = side === 'IN' ? 'Entrada' : 'Saída';
    var sideCls = side === 'IN' ? 'in' : 'out';

    var stateClass = '';
    if (dmxSectorFilter && !matched) {
      stateClass = 'dimmed';
    } else if (isSelected) {
      stateClass = 'selected';
    } else if (dmxSectorFilter && matched) {
      stateClass = 'highlighted';
    }

    if (p) {
      var meta = COLOR_MAP[p.color] || CABLE_COLORS[1];
      return (
        '<button type="button" class="dmx-port-btn ' +
        stateClass +
        '" data-dmx-port="' +
        portId +
        '" aria-label="Caixinha ' +
        box +
        ' Via ' +
        slot +
        ' ' +
        sideFull +
        ' patcheada ' +
        escapeHtml(p.color) +
        ' Via ' +
        p.via +
        '">' +
        '<div class="dmx-port-face-patched" style="background-color:' +
        meta.hex +
        ';border-color:' +
        meta.ringHex +
        ';box-shadow:0 2px 10px ' +
        meta.hex +
        '55;">' +
        '<svg viewBox="0 0 36 36" class="dmx-port-svg" aria-hidden="true">' +
        '<circle cx="18" cy="18" r="14" fill="#111520" stroke="rgba(0,0,0,0.6)" stroke-width="1.5"/>' +
        '<circle cx="18" cy="18" r="10.5" fill="#090C12" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>' +
        '<circle cx="13.5" cy="14" r="2.2" fill="#E2E8F0"/>' +
        '<circle cx="22.5" cy="14" r="2.2" fill="#E2E8F0"/>' +
        '<circle cx="18" cy="22.5" r="2.2" fill="#E2E8F0"/>' +
        '</svg>' +
        '<span class="dmx-port-slot" style="color:' +
        meta.textOnColor +
        '">' +
        sideCode +
        slot +
        '</span>' +
        '<span class="dmx-port-via" style="color:' +
        meta.textOnColor +
        '">V' +
        p.via +
        '</span>' +
        '</div></button>'
      );
    }

    return (
      '<button type="button" class="dmx-port-btn ' +
      stateClass +
      '" data-dmx-port="' +
      portId +
      '" aria-label="Caixinha ' +
      box +
      ' Via ' +
      slot +
      ' ' +
      sideFull +
      ' Livre">' +
      '<div class="dmx-port-face-free ' +
      sideCls +
      '">' +
      '<svg viewBox="0 0 36 36" class="dmx-port-svg" aria-hidden="true">' +
      '<circle cx="18" cy="18" r="13.5" fill="#0B0E14" stroke="rgba(148,163,184,0.28)" stroke-width="1.2"/>' +
      '<circle cx="18" cy="18" r="9.5" fill="#05070B"/>' +
      '<circle cx="13.5" cy="14.2" r="2.1" fill="#334155"/>' +
      '<circle cx="22.5" cy="14.2" r="2.1" fill="#334155"/>' +
      '<circle cx="18" cy="22.5" r="2.1" fill="#334155"/>' +
      '</svg>' +
      '<span class="dmx-port-slot" style="color:#94a3b8">' +
      slot +
      '</span>' +
      '<span class="dmx-port-side ' +
      sideCls +
      '">' +
      sideFull +
      '</span>' +
      '</div></button>'
    );
  }

  function renderDmxBoxes() {
    var grid = document.getElementById('dmx-boxes-grid');
    var html = '';

    for (var box = 1; box <= dmxState.boxCount; box += 1) {
      var boxCount = 0;
      var inRow = '';
      var bridgeRow = '';
      var outRow = '';

      for (var slot = 1; slot <= DMX_SLOTS_PER_BOX; slot += 1) {
        var inId = makeDmxPortId(box, slot, 'IN');
        var outId = makeDmxPortId(box, slot, 'OUT');
        if (dmxState.patches[inId]) boxCount += 1;
        if (dmxState.patches[outId]) boxCount += 1;

        var slotActive = selectedDmxPortId === inId || selectedDmxPortId === outId;
        var slotMatch = dmxPortMatchesSector(inId) || dmxPortMatchesSector(outId);
        var bridgeClass = 'dmx-bridge-cell';
        if (dmxSectorFilter && !slotMatch) bridgeClass += ' dimmed';
        else if (slotActive) bridgeClass += ' active';

        inRow += renderDmxPortButton(box, slot, 'IN');
        bridgeRow += '<div class="' + bridgeClass + '">↓ <span>Via ' + slot + '</span></div>';
        outRow += renderDmxPortButton(box, slot, 'OUT');
      }

      html +=
        '<section class="dmx-box-card" aria-label="Caixinha DMX ' +
        box +
        '">' +
        '<div class="dmx-box-head">' +
        '<span class="dmx-box-title">Caixinha ' +
        String(box).padStart(2, '0') +
        '</span>' +
        '<span class="dmx-box-count">' +
        boxCount +
        '/' +
        DMX_PORTS_PER_BOX +
        ' portas</span>' +
        '</div>' +
        '<div class="dmx-side-block">' +
        '<div class="dmx-side-head in"><span>1. Entrada do sinal</span><span class="dmx-side-sub">Toque para petchear</span></div>' +
        '<div class="dmx-ports-row">' +
        inRow +
        '</div>' +
        '</div>' +
        '<div class="dmx-bridge-row" aria-hidden="true">' +
        bridgeRow +
        '</div>' +
        '<div class="dmx-side-block">' +
        '<div class="dmx-ports-row">' +
        outRow +
        '</div>' +
        '<div class="dmx-side-head out"><span>2. Saída do sinal</span></div>' +
        '</div>' +
        '</section>';
    }

    grid.innerHTML = html;
  }

  function renderDmxColorGrid() {
    var grid = document.getElementById('dmx-color-grid');
    var label = document.getElementById('dmx-selected-color-label');
    var meta = COLOR_MAP[dmxEditorColor] || CABLE_COLORS[1];

    label.innerHTML =
      '<span class="swatch-mini" style="background-color:' +
      meta.hex +
      '"></span>' +
      escapeHtml(meta.name);

    grid.innerHTML = CABLE_COLORS.map(function (c) {
      var active = c.name === dmxEditorColor;
      return (
        '<button type="button" class="color-chip ' +
        (active ? 'active' : '') +
        '" data-dmx-color="' +
        c.name +
        '" style="background-color:' +
        c.hex +
        ';color:' +
        c.textOnColor +
        '" title="' +
        c.name +
        '">' +
        (active ? '✓ ' : '') +
        c.code +
        '</button>'
      );
    }).join('');
  }

  function syncDmxEditor() {
    var parts = parseDmxPortId(selectedDmxPortId);
    var p = dmxState.patches[selectedDmxPortId];
    var oppId = getOppositeDmxPortId(selectedDmxPortId);
    var oppPatch = dmxState.patches[oppId];
    var sideWord = parts.side === 'IN' ? 'Entrada' : 'Saída';
    var oppLabel = parts.side === 'IN' ? 'Saída' : 'Entrada';

    document.getElementById('dmx-editor-active').textContent =
      'Cx' + parts.box + ' · ' + sideWord + ' ' + parts.slot;
    document.getElementById('dmx-editor-opp-label').textContent = 'Ver ' + oppLabel;
    document.getElementById('dmx-editor-opp-title').textContent =
      oppLabel + ' ' + parts.slot + ' · ' + (oppPatch ? 'V' + oppPatch.via : 'Livre');
    document.getElementById('dmx-editor-opp-sub').textContent = oppPatch
      ? oppPatch.fixture || oppPatch.color
      : '';

    var viaInput = document.getElementById('input-dmx-via');
    var sectorInput = document.getElementById('input-dmx-sector');
    var fixtureInput = document.getElementById('input-dmx-fixture');
    var saveBtn = document.getElementById('btn-dmx-save-patch');

    viaInput.value = String(parts.slot);

    if (p) {
      dmxEditorColor = p.color;
      sectorInput.value = p.sector || '';
      fixtureInput.value = p.fixture || '';
      document.getElementById('btn-dmx-remove-patch').classList.remove('hidden');
      saveBtn.textContent =
        parts.side === 'IN'
          ? 'Salvar Entrada ' + parts.slot
          : 'Salvar Saída ' + parts.slot;
    } else {
      fixtureInput.value = '';
      document.getElementById('btn-dmx-remove-patch').classList.add('hidden');
      saveBtn.textContent =
        parts.side === 'IN'
          ? 'Petchear Entrada ' + parts.slot
          : 'Petchear Saída ' + parts.slot;
    }

    document.getElementById('btn-dmx-via-minus').disabled = parts.slot <= 1;
    document.getElementById('btn-dmx-via-plus').disabled = parts.slot >= DMX_SLOTS_PER_BOX;

    renderDmxColorGrid();

    var cloneHint = document.getElementById('dmx-clone-hint');
    if (cloneHint) {
      if (parts.side === 'IN') {
        cloneHint.innerHTML =
          'Configurando <strong>Caixinha ' +
          parts.box +
          ' · Entrada ' +
          parts.slot +
          '</strong>: ao salvar, copia a <strong class="dmx-guide-out">Saída ' +
          parts.slot +
          '</strong> automaticamente.';
      } else {
        cloneHint.innerHTML =
          'Ajustando apenas a <strong class="dmx-guide-out">Caixinha ' +
          parts.box +
          ' · Saída ' +
          parts.slot +
          '</strong> (a Entrada não será alterada).';
      }
    }
  }

  function renderViewTabs() {
    var racksBar = document.querySelector('.racks-bar');
    var rackView = document.getElementById('view-rack');
    var tableView = document.getElementById('view-table');
    var dmxView = document.getElementById('view-dmx');
    var tabRack = document.getElementById('tab-rack');
    var tabTable = document.getElementById('tab-table');
    var tabDmx = document.getElementById('tab-dmx');

    racksBar.classList.toggle('hidden', currentView === 'dmx');
    rackView.classList.toggle('hidden', currentView !== 'rack');
    tableView.classList.toggle('hidden', currentView !== 'table');
    dmxView.classList.toggle('hidden', currentView !== 'dmx');

    tabRack.classList.toggle('active', currentView === 'rack');
    tabRack.setAttribute('aria-pressed', currentView === 'rack' ? 'true' : 'false');
    tabTable.classList.toggle('active', currentView === 'table');
    tabTable.setAttribute('aria-pressed', currentView === 'table' ? 'true' : 'false');
    tabDmx.classList.toggle('active', currentView === 'dmx');
    tabDmx.setAttribute('aria-pressed', currentView === 'dmx' ? 'true' : 'false');
  }

  function renderAll() {
    validateSectorFilter();
    validateDmxSectorFilter();
    renderNavbarActions();
    renderRacksBar();
    renderSectorBar();
    renderRackModules();
    syncEditorFromSelection();
    renderTable();
    renderDmxConfigBar();
    renderDmxSectorBar();
    renderDmxBoxes();
    syncDmxEditor();
    renderViewTabs();
  }

  // Labels Modal Rendering
  function getFilteredLabelIds() {
    var rack = getActiveRack();
    return getAllOutletIds().filter(function (id) {
      var p = rack.patches[id];
      if (sectorFilter) {
        if (!p) return false;
        return ((p.sector || '').trim() || '__NONE__') === sectorFilter;
      }
      return includeEmptyLabels ? true : Boolean(p);
    });
  }

  function getFilteredDmxLabelIds() {
    return getAllDmxPortIds(dmxState.boxCount).filter(function (id) {
      var p = dmxState.patches[id];
      if (dmxSectorFilter) {
        if (!p) return false;
        return ((p.sector || '').trim() || '__NONE__') === dmxSectorFilter;
      }
      return includeEmptyLabels ? true : Boolean(p);
    });
  }

  function buildLabelCardHtml(id, rack) {
    var p = rack.patches[id];
    var par = getParallelOutletId(id);

    if (!p) {
      return (
        '<div class="label-card label-card-free">' +
        '<div class="label-banner" style="background:#f1f5f9;color:#0f172a">' +
        '<span class="label-outlet">T' +
        id +
        '</span>' +
        '<span class="label-color-via" style="color:#64748b">Livre</span>' +
        '</div>' +
        '<div class="label-body">' +
        '<div><p class="label-kicker">Status</p><p class="label-fixture" style="color:#64748b;font-weight:500">Disponível para patch</p></div>' +
        '</div>' +
        '<div class="label-footer"><span>' +
        escapeHtml(rack.name) +
        '</span><span>Par T' +
        par +
        '</span></div>' +
        '</div>'
      );
    }

    var meta = COLOR_MAP[p.color] || CABLE_COLORS[0];
    var borderCol = meta.hex === '#F8FAFC' ? '#94A3B8' : meta.hex;
    var viaStr = String(p.via).padStart(2, '0');

    return (
      '<div class="label-card" style="border-color:' +
      borderCol +
      '">' +
      '<div class="label-banner" style="background:' +
      meta.hex +
      ';color:' +
      meta.textOnColor +
      '">' +
      '<span class="label-outlet">T' +
      id +
      '</span>' +
      '<span class="label-color-via">' +
      escapeHtml(p.color) +
      ' · VIA ' +
      viaStr +
      '</span>' +
      '</div>' +
      '<div class="label-body">' +
      '<div><p class="label-kicker">Aparelho / Refletor</p><p class="label-fixture">' +
      escapeHtml(p.fixture || 'Sem aparelho definido') +
      '</p></div>' +
      '<div><p class="label-kicker">Multivia / Setor</p><p class="label-sector">' +
      escapeHtml(p.sector || 'Sem setor definido') +
      '</p></div>' +
      '</div>' +
      '<div class="label-footer"><span>' +
      escapeHtml(rack.name) +
      '</span><span>Par T' +
      par +
      '</span></div>' +
      '</div>'
    );
  }

  function buildDmxLabelCardHtml(portId) {
    var p = dmxState.patches[portId];
    var parts = parseDmxPortId(portId);
    var oppShort = formatDmxPortShort(getOppositeDmxPortId(portId));
    var shortName = formatDmxPortShort(portId);
    var sideLabel = parts.side === 'IN' ? 'Entrada' : 'Saída';

    if (!p) {
      return (
        '<div class="label-card label-card-free">' +
        '<div class="label-banner" style="background:#f1f5f9;color:#0f172a">' +
        '<span class="label-outlet">' +
        shortName +
        '</span>' +
        '<span class="label-color-via" style="color:#64748b">Livre</span>' +
        '</div>' +
        '<div class="label-body">' +
        '<div><p class="label-kicker">Status</p><p class="label-fixture" style="color:#64748b;font-weight:500">Disponível para patch DMX</p></div>' +
        '</div>' +
        '<div class="label-footer"><span>DMX · ' +
        sideLabel +
        '</span><span>Par ' +
        oppShort +
        '</span></div>' +
        '</div>'
      );
    }

    var meta = COLOR_MAP[p.color] || CABLE_COLORS[1];
    var borderCol = meta.hex === '#F8FAFC' ? '#94A3B8' : meta.hex;
    var viaStr = String(p.via).padStart(2, '0');

    return (
      '<div class="label-card" style="border-color:' +
      borderCol +
      '">' +
      '<div class="label-banner" style="background:' +
      meta.hex +
      ';color:' +
      meta.textOnColor +
      '">' +
      '<span class="label-outlet">' +
      shortName +
      '</span>' +
      '<span class="label-color-via">' +
      escapeHtml(p.color) +
      ' · VIA ' +
      viaStr +
      '</span>' +
      '</div>' +
      '<div class="label-body">' +
      '<div><p class="label-kicker">Aparelho / Equipamento</p><p class="label-fixture">' +
      escapeHtml(p.fixture || 'Sem aparelho definido') +
      '</p></div>' +
      '<div><p class="label-kicker">Setor / Universo DMX</p><p class="label-sector">' +
      escapeHtml(p.sector || 'Sem setor definido') +
      '</p></div>' +
      '</div>' +
      '<div class="label-footer"><span>DMX · ' +
      sideLabel +
      '</span><span>Par ' +
      oppShort +
      '</span></div>' +
      '</div>'
    );
  }

  function renderLabelsModal() {
    var isDmx = currentView === 'dmx';
    var rack = getActiveRack();
    document.getElementById('modal-labels-title').textContent = isDmx
      ? 'Etiquetas DMX · ' + dmxState.boxCount + (dmxState.boxCount === 1 ? ' caixinha' : ' caixinhas')
      : 'Etiquetas do rack · ' + rack.name;

    var sectorSelect = document.getElementById('labels-sector-filter');
    var stats = isDmx ? getDmxSectorStats() : getSectorStats(rack);
    var activeFilter = isDmx ? dmxSectorFilter : sectorFilter;

    if (stats.length > 0) {
      sectorSelect.classList.remove('hidden');
      var opts = '<option value="all">Todos os setores</option>';
      stats.forEach(function (s) {
        opts +=
          '<option value="' +
          escapeHtml(s.key) +
          '" ' +
          (activeFilter === s.key ? 'selected' : '') +
          '>' +
          escapeHtml(s.label) +
          '</option>';
      });
      sectorSelect.innerHTML = opts;
    } else {
      sectorSelect.classList.add('hidden');
    }

    var emptyWrap = document.getElementById('labels-empty-wrap');
    var totalCapacity = isDmx ? dmxState.boxCount * DMX_PORTS_PER_BOX : TOTAL_OUTLETS;
    emptyWrap.querySelector('span').textContent = 'Incluir livres (' + totalCapacity + ')';
    if (activeFilter) {
      emptyWrap.classList.add('hidden');
    } else {
      emptyWrap.classList.remove('hidden');
      document.getElementById('labels-include-empty').checked = includeEmptyLabels;
    }

    var ids = isDmx ? getFilteredDmxLabelIds() : getFilteredLabelIds();
    document.getElementById('labels-count').textContent = ids.length + ' etiqueta(s) pronta(s)';

    var wrap = document.getElementById('labels-grid-wrap');
    if (ids.length === 0) {
      wrap.innerHTML = isDmx
        ? '<div class="empty-state"><p class="empty-title">Nenhuma porta DMX patcheada ainda</p><p class="empty-sub">Petcheie ao menos uma porta ou marque "Incluir livres".</p></div>'
        : '<div class="empty-state"><p class="empty-title">Nenhuma tomada patcheada ainda</p><p class="empty-sub">Petcheie ao menos uma tomada ou marque "Incluir livres".</p></div>';
    } else {
      wrap.innerHTML =
        '<div class="labels-grid">' +
        ids
          .map(function (id) {
            return isDmx ? buildDmxLabelCardHtml(id) : buildLabelCardHtml(id, rack);
          })
          .join('') +
        '</div>';
    }

    var disableActions = ids.length === 0;
    document.getElementById('btn-copy-labels').disabled = disableActions;
    document.getElementById('btn-print-labels').disabled = disableActions;
    document.getElementById('btn-download-labels-pdf').disabled = disableActions;
  }

  // PDF Export via jsPDF with Print Fallback
  function hexToRgb(hex) {
    var clean = hex.replace('#', '');
    var num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function slugify(str) {
    return (
      str
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'rack'
    );
  }

  function fitPdfText(doc, text, maxWidth) {
    if (!text) return '—';
    if (doc.getTextWidth(text) <= maxWidth) return text;
    var t = text;
    while (t.length > 1 && doc.getTextWidth(t + '…') > maxWidth) {
      t = t.slice(0, -1);
    }
    return t + '…';
  }

  function downloadPatchPdf() {
    var rack = getActiveRack();
    if (!window.jspdf || !window.jspdf.jsPDF) {
      // Offline print fallback
      var printSheet = document.getElementById('print-sheet');
      var patched = getAllOutletIds().filter(function (id) {
        return Boolean(rack.patches[id]);
      });
      printSheet.innerHTML =
        '<h2>' +
        escapeHtml(rack.name) +
        ' (' +
        patched.length +
        '/' +
        TOTAL_OUTLETS +
        ')</h2>' +
        '<table border="1" cellspacing="0" cellpadding="5" style="width:100%;border-collapse:collapse;font-size:12px">' +
        '<tr><th>Tomada</th><th>Par</th><th>Cor</th><th>Via</th><th>Setor</th><th>Aparelho</th></tr>' +
        patched
          .map(function (id) {
            var p = rack.patches[id];
            return (
              '<tr><td>T' +
              id +
              '</td><td>T' +
              getParallelOutletId(id) +
              '</td><td>' +
              escapeHtml(p.color) +
              '</td><td>Via ' +
              p.via +
              '</td><td>' +
              escapeHtml(p.sector || '—') +
              '</td><td>' +
              escapeHtml(p.fixture || '—') +
              '</td></tr>'
            );
          })
          .join('') +
        '</table>';
      window.print();
      return;
    }

    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    var pageW = doc.internal.pageSize.getWidth();
    var pageH = doc.internal.pageSize.getHeight();
    var margin = 12;
    var contentW = pageW - margin * 2;
    var totalActive = countPatches(rack);
    var patchedIds = getAllOutletIds().filter(function (id) {
      var p = rack.patches[id];
      if (!p) return false;
      if (!sectorFilter) return true;
      return ((p.sector || '').trim() || '__NONE__') === sectorFilter;
    });
    var dateStr = new Date().toLocaleString('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    });

    doc.setFillColor(15, 19, 28);
    doc.roundedRect(margin, margin, contentW, 24, 2.5, 2.5, 'F');
    doc.setFillColor(220, 38, 38);
    doc.roundedRect(margin + 4, margin + 5, 3, 14, 1, 1, 'F');

    doc.setTextColor(148, 163, 184);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('RACK PATCH 380X32 · DETALHAMENTO DE PATCH', margin + 10, margin + 8.5);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.text(fitPdfText(doc, rack.name, 110), margin + 10, margin + 16.5);

    doc.setTextColor(186, 230, 253);
    doc.setFontSize(10);
    doc.text(totalActive + ' / ' + TOTAL_OUTLETS + ' Tomadas Ativas', pageW - margin - 4, margin + 10, {
      align: 'right',
    });
    doc.setTextColor(148, 163, 184);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Gerado em ' + dateStr, pageW - margin - 4, margin + 16.5, { align: 'right' });

    var y = margin + 30;

    // Stacked vertical rack blocks (1-12, 13-24, 25-36)
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Mapa Visual do Rack (Canais 1–36 · Superior A / Inferior B)', margin, y);
    y += 3.5;

    var modH = 22;
    var modGap = 3.5;
    var padX = 4;
    var colW = (contentW - padX * 2) / 12;

    RACK_UNITS.forEach(function (unit) {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, y, contentW, modH, 2, 2, 'FD');

      for (var i = 0; i < 12; i += 1) {
        var ch = unit.start + i;
        var cellX = margin + padX + i * colW;
        var centerX = cellX + colW / 2;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(71, 85, 105);
        doc.text(String(ch), centerX, y + 4.3, { align: 'center' });

        var boxW = colW - 2.4;
        var boxH = 6.2;
        var boxX = cellX + 1.2;

        doc.setDrawColor(148, 163, 184);
        doc.line(centerX, y + 11.7, centerX, y + 13.7);

        ['A', 'B'].forEach(function (slot, slotIdx) {
          var id = ch + slot;
          var p = rack.patches[id];
          var boxY = slotIdx === 0 ? y + 5.6 : y + 13.7;
          var matches =
            !sectorFilter ||
            (p && ((p.sector || '').trim() || '__NONE__') === sectorFilter);

          if (p && matches) {
            var meta = COLOR_MAP[p.color] || CABLE_COLORS[0];
            var rgb = hexToRgb(meta.hex);
            var trgb = hexToRgb(meta.textOnColor);
            doc.setFillColor(rgb[0], rgb[1], rgb[2]);
            doc.setDrawColor(51, 65, 85);
            doc.roundedRect(boxX, boxY, boxW, boxH, 0.9, 0.9, 'FD');
            doc.setTextColor(trgb[0], trgb[1], trgb[2]);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6);
            doc.text('V' + p.via, centerX, boxY + 4.2, { align: 'center' });
          } else {
            doc.setFillColor(226, 232, 240);
            doc.setDrawColor(203, 213, 225);
            doc.roundedRect(boxX, boxY, boxW, boxH, 0.9, 0.9, 'FD');
            doc.setTextColor(148, 163, 184);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(5);
            doc.text(slot, centerX, boxY + 4, { align: 'center' });
          }
        });
      }

      y += modH + modGap;
    });

    y += 3;
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('Detalhamento Completo das Tomadas', margin, y);
    y += 3.5;

    if (patchedIds.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text('Nenhuma tomada patcheada neste rack.', margin, y + 6);
    } else {
      var drawHeader = function (hy) {
        doc.setFillColor(15, 23, 42);
        doc.rect(margin, hy, contentW, 7.5, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text('TOMADA', margin + 2.5, hy + 5);
        doc.text('PAR', margin + 20.5, hy + 5);
        doc.text('COR DA PONTA', margin + 36.5, hy + 5);
        doc.text('VIA', margin + 84.5, hy + 5, { align: 'right' });
        doc.text('MULTIVIA / SETOR', margin + 88.5, hy + 5);
        doc.text('APARELHO / REFLETOR', margin + 134.5, hy + 5);
        return hy + 7.5;
      };

      y = drawHeader(y);
      patchedIds.forEach(function (id, idx) {
        if (y + 7.2 > pageH - 15) {
          doc.addPage();
          y = drawHeader(margin);
        }
        var p = rack.patches[id];
        var meta = COLOR_MAP[p.color] || CABLE_COLORS[0];
        var rgb = hexToRgb(meta.hex);

        doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
        doc.rect(margin, y, contentW, 7.2, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + 7.2, margin + contentW, y + 7.2);

        var ty = y + 4.8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        doc.text('T' + id, margin + 2.5, ty);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);
        doc.text('T' + getParallelOutletId(id), margin + 20.5, ty);

        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
        doc.setDrawColor(100, 116, 139);
        doc.roundedRect(margin + 36.5, y + 1.9, 3.6, 3.6, 0.6, 0.6, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(p.color, margin + 41.7, ty);

        doc.text('Via ' + String(p.via).padStart(2, '0'), margin + 84.5, ty, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
        doc.text(fitPdfText(doc, p.sector || '—', 43), margin + 88.5, ty);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(fitPdfText(doc, p.fixture || '—', 50), margin + 134.5, ty);

        y += 7.2;
      });
    }

    doc.save('detalhamento-patch-' + slugify(rack.name) + '.pdf');
    showToast('PDF de detalhamento baixado');
  }

  function downloadLabelsPdf() {
    var rack = getActiveRack();
    var ids = getFilteredLabelIds();
    if (!window.jspdf || !window.jspdf.jsPDF) {
      document.getElementById('print-sheet').innerHTML =
        '<div class="labels-grid">' +
        ids
          .map(function (id) {
            return buildLabelCardHtml(id, rack);
          })
          .join('') +
        '</div>';
      window.print();
      return;
    }

    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    var pageW = doc.internal.pageSize.getWidth();
    var pageH = doc.internal.pageSize.getHeight();
    var margin = 10;
    var contentW = pageW - margin * 2;
    var cols = 3;
    var gap = 4;
    var cardW = (contentW - gap * (cols - 1)) / cols;
    var cardH = 31;
    var col = 0;
    var rowY = margin + 10;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('RACK PATCH 380X32 — Etiquetas (' + rack.name + ')', margin, margin + 5);

    ids.forEach(function (id) {
      if (rowY + cardH > pageH - margin) {
        doc.addPage();
        col = 0;
        rowY = margin + 10;
      }

      var x = margin + col * (cardW + gap);
      var y = rowY;
      var p = rack.patches[id];
      var par = getParallelOutletId(id);

      if (p) {
        var meta = COLOR_MAP[p.color] || CABLE_COLORS[0];
        var rgb = hexToRgb(meta.hex);
        var trgb = hexToRgb(meta.textOnColor);
        var brgb = meta.hex === '#F8FAFC' ? [148, 163, 184] : rgb;

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(brgb[0], brgb[1], brgb[2]);
        doc.setLineWidth(0.6);
        doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
        doc.rect(x + 0.3, y + 0.3, cardW - 0.6, 7.2, 'F');
        doc.setTextColor(trgb[0], trgb[1], trgb[2]);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.text('T' + id, x + 2.5, y + 5.2);
        doc.setFontSize(7.2);
        doc.text(p.color.toUpperCase() + ' · VIA ' + String(p.via).padStart(2, '0'), x + cardW - 2.5, y + 5.2, {
          align: 'right',
        });

        doc.setFontSize(5.8);
        doc.setTextColor(148, 163, 184);
        doc.text('APARELHO / REFLETOR', x + 2.5, y + 11.2);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(fitPdfText(doc, p.fixture || 'Sem aparelho definido', cardW - 5), x + 2.5, y + 15);

        doc.setFontSize(5.8);
        doc.setTextColor(148, 163, 184);
        doc.text('MULTIVIA / SETOR', x + 2.5, y + 19.2);
        doc.setFontSize(7.5);
        doc.setTextColor(51, 65, 85);
        doc.text(fitPdfText(doc, p.sector || 'Sem setor definido', cardW - 5), x + 2.5, y + 22.8);

        doc.setFillColor(241, 245, 249);
        doc.rect(x + 0.3, y + cardH - 5.2, cardW - 0.6, 4.9, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(100, 116, 139);
        doc.text(fitPdfText(doc, rack.name, cardW * 0.62), x + 2.5, y + cardH - 1.8);
        doc.text('Par T' + par, x + cardW - 2.5, y + cardH - 1.8, { align: 'right' });
      } else {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.35);
        doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(15, 23, 42);
        doc.text('T' + id + ' · LIVRE', x + 2.5, y + 6);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text('Disponível para patch', x + 2.5, y + 16);
      }

      col += 1;
      if (col >= cols) {
        col = 0;
        rowY += cardH + gap;
      }
    });

    doc.save('etiquetas-' + slugify(rack.name) + '.pdf');
    showToast('PDF das etiquetas baixado');
  }

  function downloadDmxPatchPdf() {
    var allIds = getAllDmxPortIds(dmxState.boxCount);
    var totalActive = countActiveDmxPatches(dmxState);
    var totalPorts = dmxState.boxCount * DMX_PORTS_PER_BOX;
    var patchedIds = allIds.filter(function (id) {
      var p = dmxState.patches[id];
      if (!p) return false;
      if (!dmxSectorFilter) return true;
      return ((p.sector || '').trim() || '__NONE__') === dmxSectorFilter;
    });

    if (!window.jspdf || !window.jspdf.jsPDF) {
      document.getElementById('print-sheet').innerHTML =
        '<h2>Caixinhas DMX (' +
        totalActive +
        '/' +
        totalPorts +
        ')</h2>' +
        '<table border="1" cellspacing="0" cellpadding="5" style="width:100%;border-collapse:collapse;font-size:12px">' +
        '<tr><th>Porta</th><th>Lado</th><th>Cor</th><th>Via</th><th>Setor</th><th>Aparelho</th></tr>' +
        patchedIds
          .map(function (id) {
            var p = dmxState.patches[id];
            var parts = parseDmxPortId(id);
            return (
              '<tr><td>Cx' +
              parts.box +
              ' · V' +
              parts.slot +
              '</td><td>' +
              (parts.side === 'IN' ? 'Entrada' : 'Saída') +
              '</td><td>' +
              escapeHtml(p.color) +
              '</td><td>Via ' +
              p.via +
              '</td><td>' +
              escapeHtml(p.sector || '—') +
              '</td><td>' +
              escapeHtml(p.fixture || '—') +
              '</td></tr>'
            );
          })
          .join('') +
        '</table>';
      window.print();
      return;
    }

    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    var pageW = doc.internal.pageSize.getWidth();
    var pageH = doc.internal.pageSize.getHeight();
    var margin = 12;
    var contentW = pageW - margin * 2;
    var dateStr = new Date().toLocaleString('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    });

    doc.setFillColor(15, 19, 28);
    doc.roundedRect(margin, margin, contentW, 24, 2.5, 2.5, 'F');
    doc.setFillColor(56, 189, 248);
    doc.roundedRect(margin + 4, margin + 5, 3, 14, 1, 1, 'F');

    doc.setTextColor(148, 163, 184);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('RACK PATCH 380X32 · DETALHAMENTO DE SINAL DMX', margin + 10, margin + 8.5);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.text(
      'Caixinhas DMX (' +
      dmxState.boxCount +
      (dmxState.boxCount === 1 ? ' caixinha' : ' caixinhas') +
      ' · 4 vias IN/OUT)',
      margin + 10,
      margin + 16.5
    );

    doc.setTextColor(186, 230, 253);
    doc.setFontSize(10);
    doc.text(totalActive + ' / ' + totalPorts + ' portas ativas', pageW - margin - 4, margin + 10, {
      align: 'right',
    });
    doc.setTextColor(148, 163, 184);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Gerado em ' + dateStr, pageW - margin - 4, margin + 16.5, { align: 'right' });

    var y = margin + 30;
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Mapa visual das caixinhas DMX (Entrada IN / Saída OUT · Vias 1–4)', margin, y);
    y += 4;

    var boxH = 20;
    var boxGap = 3;
    for (var box = 1; box <= dmxState.boxCount; box += 1) {
      if (y + boxH > pageH - 20) {
        doc.addPage();
        y = margin;
      }

      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, y, contentW, boxH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text('Caixinha ' + String(box).padStart(2, '0'), margin + 4, y + 6.5);

      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text('ENTRADA (IN)', margin + 4, y + 12);
      doc.text('SAÍDA (OUT)', margin + 4, y + 17.5);

      var gridStartX = margin + 32;
      var colW = (contentW - 36) / DMX_SLOTS_PER_BOX;

      for (var slot = 1; slot <= DMX_SLOTS_PER_BOX; slot += 1) {
        var cellX = gridStartX + (slot - 1) * colW;
        var centerX = cellX + colW / 2;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text('Via ' + slot, centerX, y + 4.3, { align: 'center' });

        ['IN', 'OUT'].forEach(function (side, sideIdx) {
          var portId = makeDmxPortId(box, slot, side);
          var p = dmxState.patches[portId];
          var rectW = colW - 4;
          var rectH = 5.4;
          var rectX = cellX + 2;
          var rectY = sideIdx === 0 ? y + 5.8 : y + 12.6;
          var matches =
            !dmxSectorFilter ||
            (p && ((p.sector || '').trim() || '__NONE__') === dmxSectorFilter);

          if (p && matches) {
            var meta = COLOR_MAP[p.color] || CABLE_COLORS[1];
            var rgb = hexToRgb(meta.hex);
            var trgb = hexToRgb(meta.textOnColor);
            doc.setFillColor(rgb[0], rgb[1], rgb[2]);
            doc.setDrawColor(51, 65, 85);
            doc.roundedRect(rectX, rectY, rectW, rectH, 0.9, 0.9, 'FD');
            doc.setTextColor(trgb[0], trgb[1], trgb[2]);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.2);
            doc.text(fitPdfText(doc, 'V' + p.via + ' · ' + (p.fixture || p.color), rectW - 2), centerX, rectY + 3.8, {
              align: 'center',
            });
          } else {
            doc.setFillColor(226, 232, 240);
            doc.setDrawColor(203, 213, 225);
            doc.roundedRect(rectX, rectY, rectW, rectH, 0.9, 0.9, 'FD');
            doc.setTextColor(148, 163, 184);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(5.5);
            doc.text(side + ' Livre', centerX, rectY + 3.7, { align: 'center' });
          }
        });
      }

      y += boxH + boxGap;
    }

    y += 4;
    if (y + 24 > pageH - 16) {
      doc.addPage();
      y = margin;
    }

    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('Detalhamento Completo das Portas DMX', margin, y);
    y += 3.5;

    if (patchedIds.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text('Nenhuma porta DMX patcheada no momento.', margin, y + 6);
    } else {
      var drawDmxHeader = function (hy) {
        doc.setFillColor(15, 23, 42);
        doc.rect(margin, hy, contentW, 7.5, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text('PORTA', margin + 2.5, hy + 5);
        doc.text('LADO', margin + 26.5, hy + 5);
        doc.text('COR', margin + 46.5, hy + 5);
        doc.text('VIA', margin + 92.5, hy + 5, { align: 'right' });
        doc.text('SETOR / UNIVERSO', margin + 96.5, hy + 5);
        doc.text('APARELHO / EQUIPAMENTO', margin + 140.5, hy + 5);
        return hy + 7.5;
      };

      y = drawDmxHeader(y);
      patchedIds.forEach(function (id, idx) {
        if (y + 7.2 > pageH - 15) {
          doc.addPage();
          y = drawDmxHeader(margin);
        }
        var p = dmxState.patches[id];
        var parts = parseDmxPortId(id);
        var meta = COLOR_MAP[p.color] || CABLE_COLORS[1];
        var rgb = hexToRgb(meta.hex);

        doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
        doc.rect(margin, y, contentW, 7.2, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + 7.2, margin + contentW, y + 7.2);

        var ty = y + 4.8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        doc.text('Cx' + parts.box + ' · V' + parts.slot, margin + 2.5, ty);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(parts.side === 'IN' ? 'Entrada' : 'Saída', margin + 26.5, ty);

        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
        doc.setDrawColor(100, 116, 139);
        doc.roundedRect(margin + 46.5, y + 1.9, 3.6, 3.6, 0.6, 0.6, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(p.color, margin + 51.7, ty);

        doc.text('Via ' + String(p.via).padStart(2, '0'), margin + 92.5, ty, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
        doc.text(fitPdfText(doc, p.sector || '—', 41), margin + 96.5, ty);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(fitPdfText(doc, p.fixture || '—', 45), margin + 140.5, ty);

        y += 7.2;
      });
    }

    doc.save('detalhamento-patch-dmx.pdf');
    showToast('PDF DMX baixado');
  }

  function downloadDmxLabelsPdf() {
    var ids = getFilteredDmxLabelIds();
    if (!window.jspdf || !window.jspdf.jsPDF) {
      document.getElementById('print-sheet').innerHTML =
        '<div class="labels-grid">' +
        ids.map(buildDmxLabelCardHtml).join('') +
        '</div>';
      window.print();
      return;
    }

    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    var pageW = doc.internal.pageSize.getWidth();
    var pageH = doc.internal.pageSize.getHeight();
    var margin = 10;
    var contentW = pageW - margin * 2;
    var cols = 3;
    var gap = 4;
    var cardW = (contentW - gap * (cols - 1)) / cols;
    var cardH = 31;
    var col = 0;
    var rowY = margin + 10;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(
      'Rack Patch 380x32 — Etiquetas DMX (' +
      dmxState.boxCount +
      (dmxState.boxCount === 1 ? ' caixinha)' : ' caixinhas)'),
      margin,
      margin + 5
    );

    ids.forEach(function (id) {
      if (rowY + cardH > pageH - margin) {
        doc.addPage();
        col = 0;
        rowY = margin + 10;
      }

      var x = margin + col * (cardW + gap);
      var y = rowY;
      var p = dmxState.patches[id];
      var parts = parseDmxPortId(id);
      var oppShort = formatDmxPortShort(getOppositeDmxPortId(id));
      var sideText = parts.side === 'IN' ? 'ENTRADA' : 'SAÍDA';

      if (p) {
        var meta = COLOR_MAP[p.color] || CABLE_COLORS[1];
        var rgb = hexToRgb(meta.hex);
        var trgb = hexToRgb(meta.textOnColor);
        var brgb = meta.hex === '#F8FAFC' ? [148, 163, 184] : rgb;

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(brgb[0], brgb[1], brgb[2]);
        doc.setLineWidth(0.6);
        doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
        doc.rect(x + 0.3, y + 0.3, cardW - 0.6, 7.2, 'F');
        doc.setTextColor(trgb[0], trgb[1], trgb[2]);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text('Cx' + parts.box + '·V' + parts.slot + ' ' + parts.side, x + 2.5, y + 5.2);
        doc.setFontSize(7);
        doc.text(p.color.toUpperCase() + ' · VIA ' + String(p.via).padStart(2, '0'), x + cardW - 2.5, y + 5.2, {
          align: 'right',
        });

        doc.setFontSize(5.8);
        doc.setTextColor(148, 163, 184);
        doc.text('APARELHO / EQUIPAMENTO', x + 2.5, y + 11.2);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(fitPdfText(doc, p.fixture || 'Sem aparelho definido', cardW - 5), x + 2.5, y + 15);

        doc.setFontSize(5.8);
        doc.setTextColor(148, 163, 184);
        doc.text('SETOR / UNIVERSO DMX', x + 2.5, y + 19.2);
        doc.setFontSize(7.5);
        doc.setTextColor(51, 65, 85);
        doc.text(fitPdfText(doc, p.sector || 'Sem setor definido', cardW - 5), x + 2.5, y + 22.8);

        doc.setFillColor(241, 245, 249);
        doc.rect(x + 0.3, y + cardH - 5.2, cardW - 0.6, 4.9, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(100, 116, 139);
        doc.text('DMX · ' + sideText, x + 2.5, y + cardH - 1.8);
        doc.text('Par ' + oppShort, x + cardW - 2.5, y + cardH - 1.8, { align: 'right' });
      } else {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.35);
        doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text('Cx' + parts.box + '·V' + parts.slot + ' ' + parts.side + ' · LIVRE', x + 2.5, y + 6);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text('Disponível para patch DMX', x + 2.5, y + 16);
      }

      col += 1;
      if (col >= cols) {
        col = 0;
        rowY += cardH + gap;
      }
    });

    doc.save('etiquetas-dmx.pdf');
    showToast('PDF das etiquetas DMX baixado');
  }

  // Modal Helpers
  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function openConfirm(title, desc, btnLabel, cb) {
    document.getElementById('modal-confirm-title').textContent = title;
    document.getElementById('modal-confirm-desc').textContent = desc;
    document.getElementById('btn-confirm-action').textContent = btnLabel;
    confirmCallback = cb;
    openModal('modal-confirm');
  }

  function openRackNameModal(mode) {
    nameModalMode = mode;
    var activeRack = getActiveRack();
    var titleEl = document.getElementById('modal-rack-name-title');
    var inputEl = document.getElementById('input-rack-name');
    var btnEl = document.getElementById('btn-submit-rack-name');

    if (mode === 'create') {
      titleEl.textContent = 'Novo rack do evento';
      inputEl.value = 'Rack ' + String(state.racks.length + 1).padStart(2, '0') + ' · Auxiliar';
      btnEl.textContent = 'Criar rack';
    } else {
      titleEl.textContent = 'Renomear rack';
      inputEl.value = activeRack.name;
      btnEl.textContent = 'Salvar nome';
    }

    openModal('modal-rack-name');
    inputEl.focus();
  }

  // Initialize table color options & Event Listeners
  function init() {
    var tableColorSelect = document.getElementById('table-color-filter');
    CABLE_COLORS.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.name;
      opt.textContent = c.name;
      tableColorSelect.appendChild(opt);
    });

    // Event delegation: Racks Tabs
    document.getElementById('racks-tabs').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-rack-id]');
      if (!btn) return;
      state.activeRackId = btn.getAttribute('data-rack-id');
      selectedOutletId = '1A';
      sectorFilter = null;
      saveState();
      renderAll();
    });

    // Event delegation: Sector Filter Bar
    document.getElementById('sector-filter-bar').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-sector-key]');
      if (!btn) return;
      var key = btn.getAttribute('data-sector-key');
      if (key === '__ALL__') {
        sectorFilter = null;
      } else {
        sectorFilter = sectorFilter === key ? null : key;
      }
      renderAll();
    });

    // Event delegation: Rack Outlets
    document.getElementById('rack-modules').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-outlet-id]');
      if (!btn) return;
      selectedOutletId = btn.getAttribute('data-outlet-id');
      renderRackModules();
      syncEditorFromSelection();
    });

    // Event delegation: Editor Color Grid
    document.getElementById('color-grid').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-color-name]');
      if (!btn) return;
      editorColor = btn.getAttribute('data-color-name');
      renderColorGrid();
    });

    // Recent Sector Chips
    document.getElementById('recent-sectors').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-recent-sector]');
      if (!btn) return;
      document.getElementById('input-sector').value = btn.getAttribute('data-recent-sector');
    });

    // Editor Header Actions
    document.getElementById('btn-select-parallel').addEventListener('click', function () {
      selectedOutletId = getParallelOutletId(selectedOutletId);
      renderRackModules();
      syncEditorFromSelection();
    });

    document.getElementById('btn-next-free').addEventListener('click', function () {
      var rack = getActiveRack();
      var allIds = getAllOutletIds();
      var idx = allIds.indexOf(selectedOutletId);
      var ordered = allIds.slice(idx + 1).concat(allIds.slice(0, idx + 1));
      var found = ordered.find(function (id) {
        return !rack.patches[id];
      });
      if (found) {
        selectedOutletId = found;
        renderRackModules();
        syncEditorFromSelection();
      }
    });

    // Via Stepper
    document.getElementById('btn-via-minus').addEventListener('click', function () {
      var input = document.getElementById('input-via');
      input.value = String(Math.max(1, (parseInt(input.value, 10) || 1) - 1));
    });

    document.getElementById('btn-via-plus').addEventListener('click', function () {
      var input = document.getElementById('input-via');
      input.value = String(Math.min(999, (parseInt(input.value, 10) || 1) + 1));
    });

    // Save Patch Form
    document.getElementById('patch-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var rack = getActiveRack();
      var viaVal = parseInt(document.getElementById('input-via').value, 10);
      var safeVia = viaVal > 0 ? Math.min(999, viaVal) : 1;
      var sectorVal = document.getElementById('input-sector').value.trim();
      var fixtureVal = document.getElementById('input-fixture').value.trim();

      rack.patches[selectedOutletId] = {
        outletId: selectedOutletId,
        color: editorColor,
        via: safeVia,
        sector: sectorVal,
        fixture: fixtureVal,
        updatedAt: Date.now(),
      };
      saveState();

      if (document.getElementById('input-auto-advance').checked) {
        var nextId = getNextChannelTopId(selectedOutletId);
        selectedOutletId = nextId;
        document.getElementById('input-via').value = String(safeVia + 1);
        showToast('Patcheada · Próxima: T' + nextId);
      } else {
        showToast('Tomada T' + selectedOutletId + ' salva');
      }

      renderAll();
    });

    document.getElementById('btn-remove-patch').addEventListener('click', function () {
      var rack = getActiveRack();
      delete rack.patches[selectedOutletId];
      saveState();
      showToast('Tomada T' + selectedOutletId + ' liberada');
      renderAll();
    });

    // Bottom Tabbar
    document.getElementById('tab-rack').addEventListener('click', function () {
      currentView = 'rack';
      renderAll();
    });

    document.getElementById('tab-table').addEventListener('click', function () {
      currentView = 'table';
      renderAll();
    });

    document.getElementById('tab-dmx').addEventListener('click', function () {
      currentView = 'dmx';
      renderAll();
    });

    document.getElementById('tab-new-rack').addEventListener('click', function () {
      openRackNameModal('create');
    });

    // DMX Box Quantity Controls
    function setDmxBoxCount(nextCount) {
      var prevCount = dmxState.boxCount;
      dmxState.boxCount = clampDmxBoxCount(nextCount);
      var parsed = parseDmxPortId(selectedDmxPortId);
      if (parsed.box > dmxState.boxCount) {
        selectedDmxPortId = makeDmxPortId(dmxState.boxCount, parsed.slot, parsed.side);
      } else if (dmxState.boxCount > prevCount) {
        var allPrevInputsFull = !findNextFreeDmxInPortId(prevCount, dmxState.patches, 1);
        var currentBoxFull = isDmxBoxInputsFull(parsed.box, dmxState.patches);
        if (allPrevInputsFull || (currentBoxFull && Boolean(dmxState.patches[selectedDmxPortId]))) {
          var nextFreeIn =
            findNextFreeDmxInPortId(dmxState.boxCount, dmxState.patches, prevCount + 1) ||
            findNextFreeDmxInPortId(dmxState.boxCount, dmxState.patches, 1);
          if (nextFreeIn) {
            selectedDmxPortId = nextFreeIn;
            showToast(
              'Caixinha ' + dmxState.boxCount + ' adicionada · Próxima: ' + formatDmxPortShort(nextFreeIn)
            );
          }
        }
      }
      saveDmxState();
      renderAll();
    }

    document.getElementById('btn-dmx-box-minus').addEventListener('click', function () {
      setDmxBoxCount(dmxState.boxCount - 1);
    });

    document.getElementById('btn-dmx-box-plus').addEventListener('click', function () {
      setDmxBoxCount(dmxState.boxCount + 1);
    });

    document.getElementById('input-dmx-box-count').addEventListener('change', function (e) {
      var parsed = parseInt(e.target.value, 10);
      setDmxBoxCount(Number.isNaN(parsed) ? dmxState.boxCount : parsed);
    });

    // DMX Sector Filter Bar
    document.getElementById('dmx-sector-filter-bar').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dmx-sector-key]');
      if (!btn) return;
      var key = btn.getAttribute('data-dmx-sector-key');
      if (key === '__ALL__') {
        dmxSectorFilter = null;
      } else {
        dmxSectorFilter = dmxSectorFilter === key ? null : key;
      }
      renderAll();
    });

    // DMX Ports Grid
    document.getElementById('dmx-boxes-grid').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dmx-port]');
      if (!btn) return;
      selectedDmxPortId = btn.getAttribute('data-dmx-port');
      renderDmxBoxes();
      syncDmxEditor();
    });

    // DMX Editor Controls
    document.getElementById('dmx-color-grid').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dmx-color]');
      if (!btn) return;
      dmxEditorColor = btn.getAttribute('data-dmx-color');
      renderDmxColorGrid();
    });

    document.getElementById('btn-dmx-opposite').addEventListener('click', function () {
      selectedDmxPortId = getOppositeDmxPortId(selectedDmxPortId);
      renderDmxBoxes();
      syncDmxEditor();
    });

    document.getElementById('btn-dmx-next-free').addEventListener('click', function () {
      var allIds = getAllDmxPortIds(dmxState.boxCount);
      var idx = allIds.indexOf(selectedDmxPortId);
      var ordered = idx >= 0 ? allIds.slice(idx + 1).concat(allIds.slice(0, idx + 1)) : allIds;
      var found = ordered.find(function (id) {
        return !dmxState.patches[id];
      });
      if (found) {
        selectedDmxPortId = found;
        renderDmxBoxes();
        syncDmxEditor();
      }
    });

    function syncDmxViaButtons(val) {
      var clamped = Math.min(DMX_SLOTS_PER_BOX, Math.max(1, parseInt(val, 10) || 1));
      document.getElementById('input-dmx-via').value = String(clamped);
      document.getElementById('btn-dmx-via-minus').disabled = clamped <= 1;
      document.getElementById('btn-dmx-via-plus').disabled = clamped >= DMX_SLOTS_PER_BOX;
      return clamped;
    }

    function selectDmxViaAndPort(val) {
      var nextVia = Math.min(DMX_SLOTS_PER_BOX, Math.max(1, parseInt(val, 10) || 1));
      var currentParts = parseDmxPortId(selectedDmxPortId);
      var targetPortId = makeDmxPortId(currentParts.box, nextVia, 'IN');
      if (targetPortId !== selectedDmxPortId) {
        selectedDmxPortId = targetPortId;
        renderDmxBoxes();
        syncDmxEditor();
      } else {
        syncDmxViaButtons(nextVia);
      }
    }

    document.getElementById('btn-dmx-via-minus').addEventListener('click', function () {
      var input = document.getElementById('input-dmx-via');
      selectDmxViaAndPort((parseInt(input.value, 10) || 1) - 1);
    });

    document.getElementById('btn-dmx-via-plus').addEventListener('click', function () {
      var input = document.getElementById('input-dmx-via');
      selectDmxViaAndPort((parseInt(input.value, 10) || 1) + 1);
    });

    document.getElementById('input-dmx-via').addEventListener('input', function (e) {
      var parsed = parseInt(e.target.value, 10);
      if (!isNaN(parsed)) {
        selectDmxViaAndPort(parsed);
      }
    });

    document.getElementById('input-dmx-via').addEventListener('change', function (e) {
      selectDmxViaAndPort(e.target.value);
    });

    document.getElementById('dmx-patch-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var parsed = parseDmxPortId(selectedDmxPortId);
      var viaVal = parseInt(document.getElementById('input-dmx-via').value, 10);
      var safeVia = viaVal > 0 ? Math.min(DMX_SLOTS_PER_BOX, viaVal) : parsed.slot;
      var targetPortId =
        parsed.side === 'IN' && safeVia !== parsed.slot
          ? makeDmxPortId(parsed.box, safeVia, 'IN')
          : selectedDmxPortId;
      var targetParsed = parseDmxPortId(targetPortId);
      var sectorVal = document.getElementById('input-dmx-sector').value.trim();
      var fixtureVal = document.getElementById('input-dmx-fixture').value.trim();
      var prevShort = formatDmxPortShort(targetPortId);
      var shouldCloneToOut = targetParsed.side === 'IN';
      var outPortId = makeDmxPortId(targetParsed.box, targetParsed.slot, 'OUT');
      var now = Date.now();

      dmxState.patches[targetPortId] = {
        portId: targetPortId,
        color: dmxEditorColor,
        via: safeVia,
        sector: sectorVal,
        fixture: fixtureVal,
        updatedAt: now,
      };
      if (shouldCloneToOut) {
        dmxState.patches[outPortId] = {
          portId: outPortId,
          color: dmxEditorColor,
          via: safeVia,
          sector: sectorVal,
          fixture: fixtureVal,
          updatedAt: now,
        };
      }
      saveDmxState();

      var clonedSuffix = shouldCloneToOut ? ' (+ Saída)' : '';
      if (document.getElementById('input-dmx-auto-advance').checked) {
        var nextFree = getNextFreeDmxPortId(targetPortId, dmxState.boxCount, dmxState.patches, targetPortId);
        if (nextFree) {
          var nextVia = parseDmxPortId(nextFree).slot;
          selectedDmxPortId = nextFree;
          syncDmxViaButtons(nextVia);
          showToast(prevShort + clonedSuffix + ' · Próxima: ' + formatDmxPortShort(nextFree));
        } else {
          selectedDmxPortId = targetPortId;
          syncDmxViaButtons(safeVia);
          showToast(prevShort + clonedSuffix + ' · Sem entradas livres (adicione +1 caixinha)');
        }
      } else {
        selectedDmxPortId = targetPortId;
        showToast('Porta ' + prevShort + clonedSuffix + ' salva');
      }

      renderAll();
    });

    document.getElementById('btn-dmx-remove-patch').addEventListener('click', function () {
      var parsed = parseDmxPortId(selectedDmxPortId);
      var shouldCloneRemove = parsed.side === 'IN';
      var outPortId = makeDmxPortId(parsed.box, parsed.slot, 'OUT');

      delete dmxState.patches[selectedDmxPortId];
      if (shouldCloneRemove) {
        delete dmxState.patches[outPortId];
      }
      saveDmxState();
      showToast(
        shouldCloneRemove
          ? 'Entrada ' + formatDmxPortShort(selectedDmxPortId) + ' e Saída liberadas'
          : 'Porta ' + formatDmxPortShort(selectedDmxPortId) + ' liberada'
      );
      renderAll();
    });

    // Rack Actions
    document.getElementById('btn-rename-rack').addEventListener('click', function () {
      openRackNameModal('rename');
    });

    document.getElementById('btn-delete-rack').addEventListener('click', function () {
      if (state.racks.length <= 1) return;
      var active = getActiveRack();
      openConfirm(
        'Excluir rack',
        'Tem certeza que deseja excluir o rack "' + active.name + '"?',
        'Excluir rack',
        function () {
          state.racks = state.racks.filter(function (r) {
            return r.id !== active.id;
          });
          state.activeRackId = state.racks[0].id;
          selectedOutletId = '1A';
          sectorFilter = null;
          saveState();
          showToast('Rack removido');
          renderAll();
        }
      );
    });

    document.getElementById('btn-clear-all').addEventListener('click', function () {
      if (currentView === 'dmx') {
        var dmxCount = countActiveDmxPatches(dmxState);
        openConfirm(
          'Limpar patch DMX',
          'Remover todos os ' + dmxCount + ' patches das caixinhas DMX?',
          'Sim, limpar DMX',
          function () {
            dmxState.patches = {};
            dmxSectorFilter = null;
            saveDmxState();
            showToast('Todas as portas DMX foram limpas');
            renderAll();
          }
        );
        return;
      }

      var active = getActiveRack();
      var count = countPatches(active);
      openConfirm(
        'Limpar todas as tomadas',
        'Remover todos os ' + count + ' patches de "' + active.name + '"?',
        'Sim, limpar todas',
        function () {
          active.patches = {};
          sectorFilter = null;
          saveState();
          showToast('Todas as tomadas foram limpas');
          renderAll();
        }
      );
    });

    // Form Rack Name
    document.getElementById('form-rack-name').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = document.getElementById('input-rack-name').value.trim();
      if (!name) return;
      if (nameModalMode === 'create') {
        var created = createRack(name);
        state.racks.push(created);
        state.activeRackId = created.id;
        selectedOutletId = '1A';
        sectorFilter = null;
        showToast('Rack "' + name + '" criado');
      } else if (nameModalMode === 'rename') {
        getActiveRack().name = name;
        showToast('Rack renomeado');
      }
      saveState();
      closeModal('modal-rack-name');
      renderAll();
    });

    // Confirm Modal Action
    document.getElementById('btn-confirm-action').addEventListener('click', function () {
      if (confirmCallback) confirmCallback();
      closeModal('modal-confirm');
    });

    // Table Filters
    document.querySelector('.segmented').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-status]');
      if (!btn) return;
      tableStatusFilter = btn.getAttribute('data-status');
      renderTable();
    });

    tableColorSelect.addEventListener('change', function (e) {
      tableColorFilter = e.target.value;
      renderTable();
    });

    document.getElementById('table-sector-filter').addEventListener('change', function (e) {
      sectorFilter = e.target.value === 'all' ? null : e.target.value;
      renderAll();
    });

    document.getElementById('table-search').addEventListener('input', function (e) {
      tableSearch = e.target.value;
      renderTable();
    });

    document.getElementById('btn-reset-table-filters').addEventListener('click', function () {
      tableSearch = '';
      tableStatusFilter = 'all';
      tableColorFilter = 'all';
      sectorFilter = null;
      document.getElementById('table-search').value = '';
      tableColorSelect.value = 'all';
      renderAll();
    });

    function handleTableCardClick(e) {
      var editBtn = e.target.closest('[data-edit-outlet]');
      if (editBtn) {
        selectedOutletId = editBtn.getAttribute('data-edit-outlet');
        currentView = 'rack';
        renderAll();
        return;
      }
      var delBtn = e.target.closest('[data-delete-outlet]');
      if (delBtn) {
        var id = delBtn.getAttribute('data-delete-outlet');
        delete getActiveRack().patches[id];
        saveState();
        showToast('Tomada T' + id + ' liberada');
        renderAll();
      }
    }

    document.getElementById('table-body').addEventListener('click', handleTableCardClick);
    document.getElementById('table-mobile-list').addEventListener('click', handleTableCardClick);

    // PDF & Labels Modal
    document.getElementById('btn-download-pdf').addEventListener('click', function () {
      if (currentView === 'dmx') {
        downloadDmxPatchPdf();
      } else {
        downloadPatchPdf();
      }
    });

    document.getElementById('btn-open-labels').addEventListener('click', function () {
      renderLabelsModal();
      openModal('modal-labels');
    });

    document.getElementById('labels-sector-filter').addEventListener('change', function (e) {
      var val = e.target.value === 'all' ? null : e.target.value;
      if (currentView === 'dmx') {
        dmxSectorFilter = val;
      } else {
        sectorFilter = val;
      }
      renderLabelsModal();
      renderAll();
    });

    document.getElementById('labels-include-empty').addEventListener('change', function (e) {
      includeEmptyLabels = e.target.checked;
      renderLabelsModal();
    });

    document.getElementById('btn-copy-labels').addEventListener('click', function () {
      var isDmx = currentView === 'dmx';
      var lines;
      if (isDmx) {
        lines = getFilteredDmxLabelIds().map(function (id) {
          var p = dmxState.patches[id];
          var shortId = formatDmxPortShort(id);
          if (!p) return shortId + ' | LIVRE';
          return (
            shortId +
            ' | COR: ' +
            p.color.toUpperCase() +
            ' | VIA ' +
            String(p.via).padStart(2, '0') +
            ' | APARELHO: ' +
            (p.fixture || '-') +
            ' | SETOR: ' +
            (p.sector || '-')
          );
        });
      } else {
        var rack = getActiveRack();
        lines = getFilteredLabelIds().map(function (id) {
          var p = rack.patches[id];
          if (!p) return 'T' + id + ' | LIVRE';
          return (
            'T' +
            id +
            ' | COR: ' +
            p.color.toUpperCase() +
            ' | VIA ' +
            String(p.via).padStart(2, '0') +
            ' | APARELHO: ' +
            (p.fixture || '-') +
            ' | SETOR: ' +
            (p.sector || '-')
          );
        });
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(lines.join('\n')).then(function () {
          showToast('Lista de etiquetas copiada');
        });
      }
    });

    document.getElementById('btn-print-labels').addEventListener('click', function () {
      var isDmx = currentView === 'dmx';
      if (isDmx) {
        var dmxIds = getFilteredDmxLabelIds();
        document.getElementById('print-sheet').innerHTML =
          '<div style="margin-bottom:10px;border-bottom:2px solid #0f172a;padding-bottom:6px">' +
          '<strong>Rack Patch 380x32 — Etiquetas DMX (' +
          dmxState.boxCount +
          (dmxState.boxCount === 1 ? ' caixinha' : ' caixinhas') +
          ')</strong></div>' +
          '<div class="labels-grid">' +
          dmxIds.map(buildDmxLabelCardHtml).join('') +
          '</div>';
      } else {
        var rack = getActiveRack();
        var ids = getFilteredLabelIds();
        document.getElementById('print-sheet').innerHTML =
          '<div style="margin-bottom:10px;border-bottom:2px solid #0f172a;padding-bottom:6px">' +
          '<strong>Rack Patch 380x32 — Etiquetas (' +
          escapeHtml(rack.name) +
          ')</strong></div>' +
          '<div class="labels-grid">' +
          ids
            .map(function (id) {
              return buildLabelCardHtml(id, rack);
            })
            .join('') +
          '</div>';
      }
      window.print();
    });

    document.getElementById('btn-download-labels-pdf').addEventListener('click', function () {
      if (currentView === 'dmx') {
        downloadDmxLabelsPdf();
      } else {
        downloadLabelsPdf();
      }
    });

    // Close modals via X / Cancel / Backdrop
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.getAttribute('data-close-modal'));
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach(function (backdrop) {
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) {
          backdrop.classList.add('hidden');
        }
      });
    });

    // YouTube Channel Link (configured via YOUTUBE_CHANNEL_URL)
    var btnYoutube = document.getElementById('btn-youtube-channel');
    if (btnYoutube) {
      btnYoutube.addEventListener('click', function (e) {
        e.preventDefault();
        if (window.cordova && cordova.InAppBrowser) {
          cordova.InAppBrowser.open(YOUTUBE_CHANNEL_URL, '_system');
        } else {
          window.open(YOUTUBE_CHANNEL_URL, '_system');
        }
      });
    }

    renderAll();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
