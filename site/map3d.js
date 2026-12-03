/* The 3D map: the supply chain drawn as a building.

   Each floor is one layer of the chain, from chip materials at the bottom to
   the AI labs at the top (the same floors, in the same order, as the floor
   directory further down the page). Each company is a pin on its floor, sized
   by how many cited connections it has. Each cited deal is a thread between two
   pins, coloured by the kind of deal. Nothing here is invented: every pin and
   thread comes from window.MAP_DATA (data/map.js, written by `hscm learn`).

   Map3D.mount(container, data, hooks) draws the map and returns a small
   controller; it returns null when WebGL is not available, and the page then
   relies on the directory alone. */
(function () {
  "use strict";

  // Deal types. Colours validated as a set for colour-vision deficiency on the
  // page background (dataviz validate_palette.js, all pairs); partnerships are
  // neutral and dashed rather than a fourth hue.
  const CATEGORIES = [
    { key: "goods", label: "Supplies or makes", color: "#2443c7", rels: ["supplies", "manufactures_for", "licenses_to"], flows: true },
    { key: "capacity", label: "Rents out capacity", color: "#00a383", rels: ["leases_capacity_to"], flows: true },
    { key: "money", label: "Invests, finances or buys", color: "#e07b00", rels: ["invests_in", "finances", "acquires"], flows: true },
    { key: "partner", label: "Partners", color: "#7a8494", rels: ["partners_with", "unclear"], flows: false, dashed: true },
  ];
  const CAT = Object.fromEntries(CATEGORIES.map((c, i) => [c.key, { ...c, index: i }]));
  const REL_CAT = {};
  for (const c of CATEGORIES) for (const r of c.rels) REL_CAT[r] = c.key;
  const catOf = (rel) => REL_CAT[rel] || "partner";

  // Building dimensions, in scene units.
  const W = 150; // floor width
  const D = 46; // floor depth
  const H = 14; // floor-to-floor height
  const MARGIN = 6; // keep pins this far inside a floor's edge
  const ANNEX_W = 42, ANNEX_D = 26;
  const SEG = 30; // points per thread

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const el = (tag, cls) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  };

  function webglAvailable() {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch (e) {
      return false;
    }
  }

  // --- layout ------------------------------------------------------------------
  // Floors are fixed by the data. Within a floor, pins are placed by a small,
  // deterministic force simulation: a company is pulled toward the companies it
  // deals with (so threads run mostly upright and related companies line up
  // across floors) and pushed away from its neighbours on the same floor (so
  // names have room).
  function computeLayout(data) {
    const main = data.layers.filter((l) => !l.side).slice().reverse(); // bottom to top
    const side = data.layers.filter((l) => l.side);
    const floorOf = new Map(main.map((l, i) => [l.key, i]));

    const nodes = data.nodes.map((n) => ({ id: n.id, data: n, deg: n.degree || 0, x: 0, y: 0, z: 0, fx: 0, fz: 0 }));
    const byId = new Map(nodes.map((o) => [o.id, o]));
    const nbrs = new Map(nodes.map((o) => [o.id, []]));
    const pairs = [];
    for (const e of data.edges) {
      const a = byId.get(e.source), b = byId.get(e.target);
      if (!a || !b || a === b) continue;
      nbrs.get(a.id).push(b);
      nbrs.get(b.id).push(a);
      pairs.push([a, b]);
    }

    const plates = main.map((l, i) => ({
      key: l.key, layer: l, floor: i + 1, annex: false, cx: 0, cz: 0, y: i * H, w: W, d: D, nodes: [],
    }));
    const top = (main.length - 1) * H;

    // Side layers sit in a small annex beside the building, at the height of
    // the floors their companies deal with.
    const annex = side.map((l) => {
      const fl = [];
      for (const o of nodes) {
        if (o.data.layer !== l.key) continue;
        for (const nb of nbrs.get(o.id)) if (floorOf.has(nb.data.layer)) fl.push(floorOf.get(nb.data.layer));
      }
      const want = fl.length ? fl.reduce((a, b) => a + b, 0) / fl.length : main.length / 2;
      return { key: l.key, layer: l, floor: null, annex: true, want, cx: W / 2 + 40, cz: 0, y: 0, w: ANNEX_W, d: ANNEX_D, nodes: [] };
    });
    annex.sort((a, b) => a.want - b.want);
    let prev = -Infinity;
    for (const p of annex) {
      const f = Math.max(p.want, prev + 2.4);
      p.y = f * H;
      prev = f;
    }
    const overshoot = annex.length ? annex[annex.length - 1].y - top : 0;
    if (overshoot > 0) for (const p of annex) p.y -= overshoot;

    const all = plates.concat(annex);
    const plateOf = new Map(all.map((p) => [p.key, p]));
    const fallback = annex[annex.length - 1] || plates[plates.length - 1];
    for (const o of nodes) {
      const p = plateOf.get(o.data.layer) || fallback;
      o.plate = p;
      p.nodes.push(o);
    }

    // Start: biggest company in the middle of its floor, the rest alternating
    // outwards, in three shallow rows.
    for (const p of all) {
      const list = p.nodes.slice().sort((a, b) => b.deg - a.deg || a.data.name.localeCompare(b.data.name));
      const span = p.w - 2 * MARGIN, n = list.length;
      list.forEach((o, i) => {
        const k = i === 0 ? 0 : (i % 2 ? -1 : 1) * Math.ceil(i / 2);
        o.x = p.cx + (n > 1 ? (k * span) / n : 0);
        o.z = p.cz + ((i % 3) - 1) * p.d * 0.16;
      });
    }

    const ITER = 420;
    for (let it = 0; it < ITER; it++) {
      const heat = 1 - it / ITER;
      for (const o of nodes) { o.fx = 0; o.fz = 0; }
      for (const [a, b] of pairs) {
        const dx = b.x - a.x, dz = b.z - a.z;
        // The annex follows the building, never the other way round.
        const ka = b.plate.annex && !a.plate.annex ? 0 : (a.plate.annex ? 0.03 : 0.016) / Math.sqrt(1 + a.deg);
        const kb = a.plate.annex && !b.plate.annex ? 0 : (b.plate.annex ? 0.03 : 0.016) / Math.sqrt(1 + b.deg);
        a.fx += dx * ka; a.fz += dz * ka * 0.6;
        b.fx -= dx * kb; b.fz -= dz * kb * 0.6;
      }
      for (const p of all) {
        const list = p.nodes, n = list.length;
        const room = Math.min(34, Math.max(9, ((p.w - 2 * MARGIN) / Math.max(1, n)) * 2.4));
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const A = list[i], B = list[j];
            let dx = B.x - A.x, dz = (B.z - A.z) * 0.75;
            let d2 = dx * dx + dz * dz;
            if (d2 < 1e-6) { dx = 0.05 * (j - i); dz = 0.03; d2 = dx * dx + dz * dz; }
            const d = Math.sqrt(d2);
            let f = 48 / d2;
            if (d < room) f += (room - d) * 0.32;
            const ux = dx / d, uz = dz / d;
            A.fx -= ux * f; A.fz -= uz * f * 0.8;
            B.fx += ux * f; B.fz += uz * f * 0.8;
          }
        }
      }
      const step = 0.25 + 0.75 * heat;
      // Keep each floor balanced about the middle of the building.
      for (const p of all) {
        if (!p.nodes.length) continue;
        const mx = p.nodes.reduce((s, o) => s + o.x, 0) / p.nodes.length - p.cx;
        for (const o of p.nodes) o.fx -= mx * 0.05;
      }
      for (const o of nodes) {
        const p = o.plate;
        o.fx += (p.cx - o.x) * 0.0015;
        o.fz += (p.cz - o.z) * 0.004;
        o.x = clamp(o.x + clamp(o.fx * step, -3, 3), p.cx - p.w / 2 + MARGIN, p.cx + p.w / 2 - MARGIN);
        o.z = clamp(o.z + clamp(o.fz * step, -3, 3), p.cz - p.d / 2 + MARGIN, p.cz + p.d / 2 - MARGIN);
      }
    }

    for (const o of nodes) {
      o.r = 1.05 + 0.44 * Math.sqrt(o.deg);
      o.y = o.plate.y + o.r;
    }
    return { nodes, byId, nbrs, plates, annex, all, top };
  }

  // --- mount ---------------------------------------------------------------------
  function mount(container, data, hooks = {}) {
    const T = window.THREE;
    if (!T || !webglAvailable()) return null;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const INK = new T.Color("#18202b");
    const FADED = new T.Color("#e2e7ed");

    let renderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch (e) {
      return null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.className = "m3-canvas";
    container.appendChild(canvas);
    const labelLayer = el("div", "m3-labels");
    labelLayer.setAttribute("aria-hidden", "true");
    container.appendChild(labelLayer);
    const tip = el("div", "m3-tip");
    tip.hidden = true;
    container.appendChild(tip);

    const L = computeLayout(data);
    const { nodes, byId, nbrs, all: plates, top } = L;
    const layerLabel = new Map(data.layers.map((l) => [l.key, l.label]));
    const relLabel = (r) => (data.meta.relationship_labels || {})[r] || r;

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(28, 1, 1, 6000);
    scene.add(new T.HemisphereLight(0xffffff, 0xaab4c0, 1.3));
    const sun = new T.DirectionalLight(0xffffff, 1.7);
    sun.position.set(90, 320, 200);
    scene.add(sun);

    // --- ground shadow ---------------------------------------------------------
    {
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d");
      const grd = g.createRadialGradient(128, 128, 8, 128, 128, 128);
      grd.addColorStop(0, "rgba(24,32,43,0.22)");
      grd.addColorStop(0.55, "rgba(24,32,43,0.08)");
      grd.addColorStop(1, "rgba(24,32,43,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
      const tex = new T.CanvasTexture(c);
      const shadow = new T.Mesh(
        new T.PlaneGeometry(W * 1.9, D * 3.4),
        new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(16, -1.5, 0);
      scene.add(shadow);
    }

    // --- floors --------------------------------------------------------------------
    function roundedRect(w, d, r) {
      const s = new T.Shape();
      const x = -w / 2, y = -d / 2;
      s.moveTo(x + r, y);
      s.lineTo(x + w - r, y);
      s.quadraticCurveTo(x + w, y, x + w, y + r);
      s.lineTo(x + w, y + d - r);
      s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
      s.lineTo(x + r, y + d);
      s.quadraticCurveTo(x, y + d, x, y + d - r);
      s.lineTo(x, y + r);
      s.quadraticCurveTo(x, y, x + r, y);
      return s;
    }
    const PLATE_OPACITY = 0.42, EDGE_OPACITY = 0.7;
    for (const p of plates) {
      const shape = roundedRect(p.w, p.d, 5);
      const group = new T.Group();
      const fill = new T.Mesh(
        new T.ShapeGeometry(shape, 6),
        new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: PLATE_OPACITY, depthWrite: false, side: T.DoubleSide })
      );
      fill.rotation.x = -Math.PI / 2;
      fill.renderOrder = -2;
      const pts = shape.getPoints(6);
      pts.push(pts[0]);
      const edge = new T.Line(
        new T.BufferGeometry().setFromPoints(pts),
        new T.LineBasicMaterial({ color: 0x7f8b99, transparent: true, opacity: EDGE_OPACITY })
      );
      edge.rotation.x = -Math.PI / 2;
      group.add(fill, edge);
      group.position.set(p.cx, p.y, p.cz);
      scene.add(group);
      p.group = group;
      p.fill = fill;
      p.edge = edge;
    }
    // Corner columns make the stack read as one building.
    {
      const mat = new T.LineBasicMaterial({ color: 0x9aa5b2, transparent: true, opacity: 0.55 });
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const x = sx * (W / 2 - 1.6), z = sz * (D / 2 - 1.6);
          const g = new T.BufferGeometry().setFromPoints([new T.Vector3(x, -1.5, z), new T.Vector3(x, top, z)]);
          scene.add(new T.Line(g, mat));
        }
      }
    }

    // --- pins ------------------------------------------------------------------------
    // Pins draw after the translucent floors, so a floor never washes out a
    // company seen through it.
    const pins = new T.InstancedMesh(
      new T.SphereGeometry(1, 28, 18),
      new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.04, transparent: true, opacity: 1 }),
      nodes.length
    );
    pins.renderOrder = 0;
    const m4 = new T.Matrix4();
    const setPin = (o, s) => {
      const r = o.r * s;
      m4.makeScale(r, r, r);
      m4.setPosition(o.x, o.y + (s - 1) * o.r * 0.5, o.z);
      pins.setMatrixAt(o.i, m4);
    };
    nodes.forEach((o, i) => {
      o.i = i;
      setPin(o, 1);
      pins.setColorAt(i, INK);
    });
    pins.instanceMatrix.needsUpdate = true;
    pins.instanceColor.needsUpdate = true;
    scene.add(pins);

    const ring = new T.Mesh(
      new T.RingGeometry(1.0, 1.1, 64),
      new T.MeshBasicMaterial({ color: INK, side: T.DoubleSide, transparent: true, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    scene.add(ring);
    const ring2 = ring.clone();
    ring2.visible = false;
    scene.add(ring2);
    // Grey rings mark the selected company's cited competitors.
    const MAX_RIVALS = 32;
    const rivalRings = new T.InstancedMesh(
      new T.RingGeometry(1.0, 1.09, 56),
      new T.MeshBasicMaterial({ color: 0x7f8b99, side: T.DoubleSide, transparent: true, depthWrite: false }),
      MAX_RIVALS
    );
    rivalRings.count = 0;
    rivalRings.frustumCulled = false;
    scene.add(rivalRings);
    const rivalsOf = new Map(
      nodes.map((o) => [o.id, (o.data.rivals || []).map((r) => byId.get(r.id)).filter(Boolean)])
    );
    let rivalSet = new Set();
    const rm = new T.Matrix4(), rq = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2);
    function placeRivalRings(list) {
      rivalRings.count = Math.min(list.length, MAX_RIVALS);
      list.slice(0, MAX_RIVALS).forEach((o, i) => {
        const sc = o.r * 1.75 + 1.5;
        rm.compose(new T.Vector3(o.x, o.plate.y + 0.06, o.z), rq, new T.Vector3(sc, sc, sc));
        rivalRings.setMatrixAt(i, rm);
      });
      rivalRings.instanceMatrix.needsUpdate = true;
    }
    function placeRing(r, o) {
      if (!o) { r.visible = false; return; }
      r.visible = true;
      const s = o.r * 1.75 + 1.5;
      r.scale.set(s, s, s);
      r.position.set(o.x, o.plate.y + 0.08, o.z);
    }

    // --- threads --------------------------------------------------------------------
    const mats = {};
    for (const c of CATEGORIES) {
      const base = {
        color: new T.Color(c.color), transparent: true, depthWrite: false, worldUnits: false,
        dashed: !!c.dashed, dashSize: 2.4, gapSize: 1.8,
      };
      mats[c.key] = {
        normal: new T.LineMaterial({ ...base, linewidth: 1.25, opacity: c.dashed ? 0.45 : 0.36 }),
        faded: new T.LineMaterial({ ...base, linewidth: 1.1, opacity: 0.06 }),
        hi: new T.LineMaterial({ ...base, linewidth: 2.8, opacity: 0.95 }),
      };
    }
    const allMats = Object.values(mats).flatMap((m) => Object.values(m));

    const threads = [];
    const threadsOf = new Map(nodes.map((o) => [o.id, []]));
    const v3 = (x, y, z) => new T.Vector3(x, y, z);
    for (const e of data.edges) {
      const a = byId.get(e.source), b = byId.get(e.target);
      if (!a || !b || a === b) continue;
      const cats = [...new Set(e.deals.map((d) => catOf(d.relationship)))].sort((x, y) => CAT[x].index - CAT[y].index);
      cats.forEach((cat, k) => {
        const off = cats.length > 1 ? (k - (cats.length - 1) / 2) * 2.6 : 0;
        const p0 = v3(a.x, a.y, a.z), p3 = v3(b.x, b.y, b.z);
        const dy = p3.y - p0.y;
        let c1, c2;
        if (Math.abs(dy) < 1) {
          const lift = 5 + 0.28 * p0.distanceTo(p3);
          c1 = p0.clone().add(v3(0, lift, 0));
          c2 = p3.clone().add(v3(0, lift, 0));
        } else {
          c1 = p0.clone().add(v3(0, dy * 0.45, 0));
          c2 = p3.clone().add(v3(0, -dy * 0.45, 0));
        }
        if (off) {
          let sx = -(p3.z - p0.z), sz = p3.x - p0.x;
          const len = Math.hypot(sx, sz);
          if (len < 1e-3) { sx = 1; sz = 0; } else { sx /= len; sz /= len; }
          c1.add(v3(sx * off, 0, sz * off));
          c2.add(v3(sx * off, 0, sz * off));
        }
        const pts = new T.CubicBezierCurve3(p0, c1, c2, p3).getPoints(SEG);
        const flat = new Float32Array(pts.length * 3);
        const cum = new Float32Array(pts.length);
        pts.forEach((p, i) => {
          flat[i * 3] = p.x; flat[i * 3 + 1] = p.y; flat[i * 3 + 2] = p.z;
          if (i) cum[i] = cum[i - 1] + p.distanceTo(pts[i - 1]);
        });
        const g = new T.LineGeometry();
        g.setPositions(flat);
        const line = new T.Line2(g, mats[cat].normal);
        if (CAT[cat].dashed) line.computeLineDistances();
        line.renderOrder = 1;
        scene.add(line);
        const t = {
          id: `${e.id}|${cat}`, edge: e, cat, a, b, flat, cum, len: cum[cum.length - 1], line,
          nseg: pts.length - 1, deals: e.deals.filter((d) => catOf(d.relationship) === cat),
          sx: new Float32Array(pts.length), sy: new Float32Array(pts.length),
        };
        threads.push(t);
        threadsOf.get(a.id).push(t);
        threadsOf.get(b.id).push(t);
      });
    }

    // --- moving dots (direction of goods, capacity and money) ---------------------------
    const MAXP = 1200;
    const pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 3);
    const pGeo = new T.BufferGeometry();
    pGeo.setAttribute("position", new T.Float32BufferAttribute(pPos, 3));
    pGeo.setAttribute("color", new T.Float32BufferAttribute(pCol, 3));
    pGeo.setDrawRange(0, 0);
    const dot = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.beginPath();
      g.arc(32, 32, 26, 0, Math.PI * 2);
      g.fill();
      return new T.CanvasTexture(c);
    })();
    const pMat = new T.PointsMaterial({
      size: 4.6, sizeAttenuation: false, vertexColors: true, map: dot, transparent: true, alphaTest: 0.2, depthWrite: false,
    });
    const particles = new T.Points(pGeo, pMat);
    particles.renderOrder = 2;
    particles.frustumCulled = false;
    scene.add(particles);
    const catColor = Object.fromEntries(CATEGORIES.map((c) => [c.key, new T.Color(c.color)]));

    // --- labels ------------------------------------------------------------------------
    for (const o of nodes) {
      const lab = el("div", "m3-label");
      lab.textContent = o.data.name;
      lab.dataset.id = o.id;
      lab.addEventListener("pointerenter", (ev) => setHover({ node: o }, ev));
      lab.addEventListener("pointerleave", () => setHover({}, null));
      lab.addEventListener("click", (ev) => {
        ev.stopPropagation();
        selectNode(o, { notify: true });
      });
      labelLayer.appendChild(lab);
      o.label = lab;
      o.shown = false;
    }
    for (const p of plates) {
      const b = el("button", "m3-floor");
      b.type = "button";
      b.tabIndex = -1;
      const num = p.floor ? `<span class="m3-floor-num">${p.floor}</span>` : "";
      b.innerHTML = `${num}<span class="m3-floor-name"></span>`;
      b.querySelector(".m3-floor-name").textContent = p.layer.label;
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        focusFloor(p, { notify: true });
      });
      labelLayer.appendChild(b);
      p.label = b;
    }
    function measureLabels() {
      for (const o of nodes) { o.lw = o.label.offsetWidth; o.lh = o.label.offsetHeight; }
      for (const p of plates) { p.lw = p.label.offsetWidth; p.lh = p.label.offsetHeight; }
    }

    // --- camera and controls -------------------------------------------------------------
    const controls = new T.OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.55;
    controls.enableZoom = false; // see the wheel handler: plain scrolling keeps scrolling the page
    controls.screenSpacePanning = true;
    controls.minPolarAngle = 0.12 * Math.PI;
    controls.maxPolarAngle = 0.6 * Math.PI;
    controls.enabled = !coarse;
    canvas.style.touchAction = coarse ? "pan-y" : "none";

    let width = 1, height = 1;
    const insets = { left: 0, right: 0, top: 0, bottom: 0 };
    let offsetX = 0, offsetTarget = 0, offsetY = 0, offsetYTarget = 0;
    const center = new T.Vector3(18, top * 0.47, 0);
    const DEFAULT = { phi: T.MathUtils.degToRad(77), theta: T.MathUtils.degToRad(24) };
    const tanHalf = () => Math.tan(T.MathUtils.degToRad(camera.fov / 2));

    function fitDistance(halfH, halfW) {
      const usableW = Math.max(200, width - insets.left - insets.right);
      const usableH = Math.max(200, height - insets.top - insets.bottom);
      const dh = (halfH / tanHalf()) * (height / usableH);
      const dw = halfW / (tanHalf() * (usableW / height));
      return Math.max(dh, dw);
    }
    // On a portrait screen the building is fitted by itself; the annex can be
    // turned into view.
    const defaultDistance = () => fitDistance(top * 0.5 + 36, W / 2 + (width / height < 0.8 ? 14 : ANNEX_W + 24));
    function spherePos(target, r, phi, theta) {
      const s = new T.Spherical(r, phi, theta);
      return new T.Vector3().setFromSpherical(s).add(target);
    }
    function currentSpherical() {
      return new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    }

    // --- animation state ---------------------------------------------------------------
    let tween = null;
    function flyTo(target, r, phi, theta, ms = 950) {
      const s0 = currentSpherical();
      let dTheta = theta - s0.theta;
      dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
      const to = { target: target.clone(), r, phi, theta: s0.theta + dTheta };
      if (reduceMotion || ms === 0) {
        controls.target.copy(to.target);
        camera.position.copy(spherePos(to.target, to.r, to.phi, to.theta));
        controls.update();
        tween = null;
        return;
      }
      tween = { t0: performance.now(), ms, from: { target: controls.target.clone(), r: s0.radius, phi: s0.phi, theta: s0.theta }, to };
    }
    function stepTween(now) {
      if (!tween) return;
      const k = clamp((now - tween.t0) / tween.ms, 0, 1), e = ease(k);
      const f = tween.from, t = tween.to;
      controls.target.lerpVectors(f.target, t.target, e);
      const r = f.r + (t.r - f.r) * e, phi = f.phi + (t.phi - f.phi) * e, th = f.theta + (t.theta - f.theta) * e;
      camera.position.copy(spherePos(controls.target, r, phi, th));
      if (k >= 1) tween = null;
    }

    let interacted = false;
    function markInteracted() {
      if (interacted) return;
      interacted = true;
      hooks.onInteract && hooks.onInteract();
    }
    controls.addEventListener("start", () => {
      tween = null;
      markInteracted();
    });

    const intro = { t0: 0, ms: reduceMotion ? 0 : 2600, done: reduceMotion };

    // --- state ---------------------------------------------------------------------------
    const state = {
      hover: null, hoverThread: null, selected: null, pair: null, floor: null,
      cats: new Set(CATEGORIES.map((c) => c.key)),
    };
    let focusNodes = null; // Set of node ids drawn at full strength, or null for all
    let hiThreads = null; // Set of threads drawn highlighted, or null for none

    function applyState() {
      focusNodes = null;
      hiThreads = null;
      const s = state;
      if (s.pair) {
        focusNodes = new Set([s.pair.a.id, s.pair.b.id]);
        hiThreads = new Set(threads.filter((t) => t.edge.id === s.pair.edgeId));
      } else if (s.selected) {
        focusNodes = new Set([s.selected.id, ...nbrs.get(s.selected.id).map((o) => o.id)]);
        for (const o of rivalsOf.get(s.selected.id)) focusNodes.add(o.id);
        hiThreads = new Set(threadsOf.get(s.selected.id));
      } else if (s.floor) {
        focusNodes = new Set(s.floor.nodes.map((o) => o.id));
        hiThreads = new Set(s.floor.nodes.flatMap((o) => threadsOf.get(o.id)));
      } else if (s.hover) {
        focusNodes = new Set([s.hover.id, ...nbrs.get(s.hover.id).map((o) => o.id)]);
        hiThreads = new Set(threadsOf.get(s.hover.id));
      } else if (s.hoverThread) {
        focusNodes = new Set([s.hoverThread.a.id, s.hoverThread.b.id]);
        hiThreads = new Set([s.hoverThread]);
      }
      for (const t of threads) {
        t.line.visible = s.cats.has(t.cat) && t.line.geometry.instanceCount !== 0;
        const m = mats[t.cat];
        t.line.material = hiThreads ? (hiThreads.has(t) ? m.hi : m.faded) : m.normal;
      }
      for (const o of nodes) {
        const on = !focusNodes || focusNodes.has(o.id);
        pins.setColorAt(o.i, on ? INK : FADED);
        o.dim = !on;
        if (intro.done) setPin(o, o === s.hover ? 1.28 : on ? 1 : 0.55);
      }
      pins.instanceColor.needsUpdate = true;
      pins.instanceMatrix.needsUpdate = true;
      for (const p of plates) {
        const on = s.floor === p;
        p.edge.material.color.set(on ? 0x18202b : 0x7f8b99);
        p.fill.material.color.set(on ? 0xe6ebfa : 0xffffff);
        p.label.classList.toggle("is-on", on);
      }
      placeRing(ring, s.pair ? s.pair.a : s.selected);
      placeRing(ring2, s.pair ? s.pair.b : null);
      const rivals = s.selected && !s.pair ? rivalsOf.get(s.selected.id) : [];
      rivalSet = new Set(rivals);
      placeRivalRings(rivals);
      resetParticles();
      dirty = true;
    }

    // --- picking -------------------------------------------------------------------------
    const pv = new T.Vector3();
    function projectAll() {
      camera.updateMatrixWorld();
      const k = height / (2 * tanHalf());
      for (const o of nodes) {
        pv.set(o.x, o.y, o.z).applyMatrix4(camera.matrixWorldInverse);
        const depth = -pv.z;
        pv.applyMatrix4(camera.projectionMatrix);
        o.sx = (pv.x * 0.5 + 0.5) * width;
        o.sy = (-pv.y * 0.5 + 0.5) * height;
        o.depth = depth;
        o.rpx = depth > 0 ? (o.r * k) / depth : 0;
      }
    }
    function projectThreads() {
      for (const t of threads) {
        if (!t.line.visible) continue;
        for (let i = 0; i <= t.nseg; i++) {
          pv.set(t.flat[i * 3], t.flat[i * 3 + 1], t.flat[i * 3 + 2]).project(camera);
          t.sx[i] = (pv.x * 0.5 + 0.5) * width;
          t.sy[i] = (-pv.y * 0.5 + 0.5) * height;
        }
      }
    }
    function segDist(px, py, ax, ay, bx, by) {
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy || 1;
      const u = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
      return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
    }
    function pick(ev) {
      const rect = canvas.getBoundingClientRect();
      const px = ev.clientX - rect.left, py = ev.clientY - rect.top;
      let best = null, bestD = Infinity;
      for (const o of nodes) {
        if (o.depth <= 0) continue;
        const d = Math.hypot(px - o.sx, py - o.sy);
        const reach = Math.max(11, o.rpx + 6);
        if (d <= reach && (d < bestD - 2 || (Math.abs(d - bestD) <= 2 && best && o.depth < best.depth))) {
          best = o;
          bestD = d;
        }
      }
      if (best) return { node: best };
      projectThreads();
      let bt = null, btD = 7;
      for (const t of threads) {
        if (!t.line.visible) continue;
        if (hiThreads && !hiThreads.has(t)) continue;
        for (let i = 0; i < t.nseg; i++) {
          const d = segDist(px, py, t.sx[i], t.sy[i], t.sx[i + 1], t.sy[i + 1]);
          if (d < btD) { btD = d; bt = t; }
        }
      }
      return bt ? { thread: bt } : {};
    }

    // --- tooltip -------------------------------------------------------------------------
    function showTip(html, ev) {
      if (!ev) return;
      tip.innerHTML = html;
      tip.hidden = false;
      const rect = container.getBoundingClientRect();
      let x = ev.clientX - rect.left + 16, y = ev.clientY - rect.top + 16;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      if (x + w > width - 8) x = ev.clientX - rect.left - w - 16;
      if (y + h > height - 8) y = ev.clientY - rect.top - h - 16;
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
    const hideTip = () => { tip.hidden = true; };
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    function nodeTip(o) {
      const n = o.deg === 1 ? "1 cited connection" : `${o.deg} cited connections`;
      const makes = (o.data.makes || []).slice(0, 2).map((m) => `<span>${esc(m)}</span>`).join("");
      const rival = state.selected && rivalSet.has(o) ? `<span class="m3-tip-rival">Competes with ${esc(state.selected.data.name)}</span>` : "";
      return `<strong>${esc(o.data.name)}</strong>${makes ? `<span class="m3-tip-makes">${makes}</span>` : ""}` +
        `<span>${esc(layerLabel.get(o.data.layer) || "")}, ${n}</span>${rival}`;
    }
    function threadTip(t) {
      const d = t.deals[0];
      const what = d && d.what ? `<span>${esc(d.what)}</span>` : "";
      const more = t.deals.length > 1 ? `<span>${t.deals.length} deals of this kind</span>` : "";
      const unconf = t.deals.every((x) => !x.confirmed) ? `<span class="m3-tip-flag">Reported, not confirmed by the companies</span>` : "";
      return `<span class="m3-tip-key" style="--c:${CAT[t.cat].color}"${CAT[t.cat].dashed ? ' data-dashed=""' : ""}></span>` +
        `<p><strong>${esc(t.a.data.name)}</strong> ${esc(relLabel(d ? d.relationship : ""))} <strong>${esc(t.b.data.name)}</strong></p>${what}${more}${unconf}`;
    }

    function setHover(hit, ev) {
      const node = hit.node || null, thread = node ? null : hit.thread || null;
      const changed = node !== state.hover || thread !== state.hoverThread;
      state.hover = node;
      state.hoverThread = thread;
      canvas.style.cursor = node || thread ? "pointer" : "";
      if (node) showTip(nodeTip(node), ev);
      else if (thread) showTip(threadTip(thread), ev);
      else hideTip();
      if (changed) {
        if (!state.selected && !state.pair && !state.floor) applyState();
        else {
          for (const o of nodes) setPin(o, o === node ? 1.28 : o.dim ? 0.55 : 1);
          pins.instanceMatrix.needsUpdate = true;
        }
        markDirty();
      }
    }

    // --- pointer events --------------------------------------------------------------------
    let down = null;
    canvas.addEventListener("pointerdown", (ev) => {
      down = { x: ev.clientX, y: ev.clientY, t: performance.now() };
      hideTip();
    });
    canvas.addEventListener("pointerup", (ev) => {
      if (!down) return;
      const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y), dt = performance.now() - down.t;
      down = null;
      if (moved > 6 || dt > 700) return;
      const hit = pick(ev);
      if (hit.node) selectNode(hit.node, { notify: true });
      else if (hit.thread) selectThread(hit.thread, { notify: true });
      else if (state.selected || state.pair || state.floor) clear({ notify: true });
    });
    canvas.addEventListener("pointermove", (ev) => {
      if (ev.buttons || ev.pointerType === "touch") return;
      setHover(pick(ev), ev);
    });
    canvas.addEventListener("pointerleave", () => setHover({}, null));
    canvas.addEventListener("pointercancel", () => { down = null; });

    let immersive = false;
    canvas.addEventListener(
      "wheel",
      (ev) => {
        if (!(ev.ctrlKey || ev.metaKey) && !immersive) {
          hooks.onWheelHint && hooks.onWheelHint();
          return;
        }
        ev.preventDefault();
        markInteracted();
        tween = null;
        dolly(Math.exp(clamp(ev.deltaY, -60, 60) * 0.006));
      },
      { passive: false }
    );
    function dolly(f) {
      const off = camera.position.clone().sub(controls.target);
      const base = defaultDistance();
      const r = clamp(off.length() * f, base * 0.12, base * 1.8);
      off.setLength(r);
      camera.position.copy(controls.target).add(off);
      markDirty();
    }

    container.addEventListener("keydown", (ev) => {
      if (ev.target !== container) return;
      const s = currentSpherical();
      const map = {
        ArrowLeft: [0, -0.18], ArrowRight: [0, 0.18], ArrowUp: [-0.1, 0], ArrowDown: [0.1, 0],
      };
      if (map[ev.key]) {
        ev.preventDefault();
        markInteracted();
        const [dp, dt] = map[ev.key];
        flyTo(controls.target, s.radius, clamp(s.phi + dp, controls.minPolarAngle, controls.maxPolarAngle), s.theta + dt, 260);
      } else if (ev.key === "+" || ev.key === "=") {
        ev.preventDefault();
        zoom(1);
      } else if (ev.key === "-" || ev.key === "_") {
        ev.preventDefault();
        zoom(-1);
      }
    });

    // --- selection ---------------------------------------------------------------------------
    function frameNodes(list, { lean = null, minR = 70 } = {}) {
      const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
      for (const o of list) {
        box.x0 = Math.min(box.x0, o.x); box.x1 = Math.max(box.x1, o.x);
        box.y0 = Math.min(box.y0, o.y); box.y1 = Math.max(box.y1, o.y);
        box.z0 = Math.min(box.z0, o.z); box.z1 = Math.max(box.z1, o.z);
      }
      const c = new T.Vector3((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
      if (lean) c.lerp(new T.Vector3(lean.x, lean.y, lean.z), 0.1);
      const halfH = Math.max(minR * 0.5, (box.y1 - box.y0) / 2 + 30);
      const halfW = Math.max(minR * 0.6, Math.hypot(box.x1 - box.x0, box.z1 - box.z0) / 2 + 26);
      const r = clamp(fitDistance(halfH, halfW), defaultDistance() * 0.7, defaultDistance() * 1.05);
      const s = currentSpherical();
      flyTo(c, r, clamp(s.phi, T.MathUtils.degToRad(62), T.MathUtils.degToRad(84)), s.theta);
    }

    function selectNode(o, { notify = false, fly = true } = {}) {
      state.selected = o;
      state.pair = null;
      state.floor = null;
      applyState();
      if (fly) frameNodes([o, ...nbrs.get(o.id)], { lean: o });
      markInteracted();
      if (notify && hooks.onSelect) hooks.onSelect(o.id, {});
      hooks.onFloor && hooks.onFloor(null);
    }
    function selectThread(t, { notify = false } = {}) {
      state.selected = null;
      state.floor = null;
      state.pair = { a: t.a, b: t.b, edgeId: t.edge.id };
      applyState();
      frameNodes([t.a, t.b], { minR: 90 });
      markInteracted();
      if (notify && hooks.onSelect) hooks.onSelect(t.a.id, { edgeId: t.edge.id });
      hooks.onFloor && hooks.onFloor(null);
    }
    function focusFloor(p, { notify = false } = {}) {
      state.selected = null;
      state.pair = null;
      state.floor = p;
      applyState();
      const target = new T.Vector3(p.cx, p.y + 6, p.cz);
      const r = clamp(fitDistance(60, p.w / 2 + 34), defaultDistance() * 0.55, defaultDistance());
      const s = currentSpherical();
      flyTo(target, r, T.MathUtils.degToRad(63), s.theta);
      markInteracted();
      if (notify && hooks.onClear) hooks.onClear();
      hooks.onFloor && hooks.onFloor({ key: p.key, label: p.layer.label, floor: p.floor, count: p.nodes.length });
    }
    function clear({ notify = false, fly = false } = {}) {
      const had = state.selected || state.pair || state.floor;
      state.selected = null;
      state.pair = null;
      state.floor = null;
      applyState();
      if (fly && had) resetView();
      if (notify && hooks.onClear) hooks.onClear();
      hooks.onFloor && hooks.onFloor(null);
    }
    function resetView(ms = 950) {
      flyTo(center, defaultDistance(), DEFAULT.phi, DEFAULT.theta, ms);
    }
    function zoom(dir) {
      markInteracted();
      const s = currentSpherical();
      const base = defaultDistance();
      const r = clamp(s.radius * (dir > 0 ? 0.72 : 1.38), base * 0.12, base * 1.8);
      flyTo(controls.target, r, s.phi, s.theta, 320);
    }

    // --- particles -------------------------------------------------------------------------
    let flowList = [];
    function resetParticles() {
      flowList = [];
      if (reduceMotion) return;
      const src = hiThreads ? [...hiThreads] : threads;
      for (const t of src) {
        if (!CAT[t.cat].flows || !state.cats.has(t.cat)) continue;
        const n = hiThreads ? (t.len > 90 ? 3 : 2) : 1;
        for (let k = 0; k < n; k++) flowList.push({ t, phase: (k / n + ((t.a.i * 7 + t.b.i * 13) % 17) / 17) % 1 });
        if (flowList.length >= MAXP) break;
      }
      const c = pGeo.getAttribute("color");
      flowList.forEach((p, i) => {
        const col = catColor[p.t.cat];
        c.array[i * 3] = col.r; c.array[i * 3 + 1] = col.g; c.array[i * 3 + 2] = col.b;
      });
      c.needsUpdate = true;
      pGeo.setDrawRange(0, flowList.length);
      pMat.size = hiThreads ? 5.5 : 3.6;
      pMat.opacity = hiThreads ? 1 : 0.75;
    }
    function stepParticles(now) {
      if (!flowList.length) return;
      const pos = pGeo.getAttribute("position");
      const speed = 16; // scene units per second
      flowList.forEach((p, i) => {
        const t = p.t;
        const u = ((now / 1000) * speed / Math.max(30, t.len) + p.phase) % 1;
        const target = u * t.len;
        let j = 1;
        while (j < t.cum.length - 1 && t.cum[j] < target) j++;
        const s0 = t.cum[j - 1], s1 = t.cum[j], f = s1 > s0 ? (target - s0) / (s1 - s0) : 0;
        for (let k = 0; k < 3; k++) pos.array[i * 3 + k] = t.flat[(j - 1) * 3 + k] + (t.flat[j * 3 + k] - t.flat[(j - 1) * 3 + k]) * f;
      });
      pos.needsUpdate = true;
    }

    // --- labels: place the most important names first, skip any that would overlap --------
    let labelsReady = false;
    function labelPriority(o) {
      if (o === state.selected) return 1e6;
      if (state.pair && (o === state.pair.a || o === state.pair.b)) return 1e6;
      if (o === state.hover) return 9e5;
      if (rivalSet.has(o)) return 5e5 + o.deg;
      return o.deg + (o.data.is_seed ? 40 : 0);
    }
    function eligible(o, minDeg) {
      if (o === state.hover) return true;
      if (focusNodes) return focusNodes.has(o.id);
      return o.deg >= minDeg || o.data.is_seed;
    }
    const placed = [];
    const overlaps = (r) => {
      for (const q of placed) if (r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y) return true;
      return false;
    };
    function moveLabel(elm, x, y, show) {
      if (show) {
        const tr = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        if (elm._tr !== tr) { elm.style.transform = tr; elm._tr = tr; }
      }
      if (elm._shown !== show) { elm.classList.toggle("is-shown", show); elm._shown = show; }
    }
    function updateLabels() {
      placed.length = 0;
      if (!labelsReady) {
        for (const o of nodes) moveLabel(o.label, 0, 0, false);
        for (const p of plates) moveLabel(p.label, 0, 0, false);
        return;
      }
      // Floor names sit at whichever end of the floor is on the left of the screen.
      // The annex is named on its outer end, away from the building.
      for (const p of plates) {
        let best = null;
        for (const sx of [-1, 1]) {
          pv.set(p.cx + sx * (p.w / 2 + 2), p.y, p.cz).project(camera);
          const x = (pv.x * 0.5 + 0.5) * width, y = (-pv.y * 0.5 + 0.5) * height;
          if (!best || (p.annex ? x > best.x : x < best.x)) best = { x, y };
        }
        const r = p.annex
          ? { x: best.x - p.lw, y: best.y - p.lh - 10, w: p.lw, h: p.lh }
          : { x: best.x - p.lw - 6, y: best.y - p.lh / 2, w: p.lw, h: p.lh };
        const show = pv.z < 1 && r.x > -p.lw * 0.5 && r.x + r.w < width + p.lw * 0.5 && r.y > -10 && r.y < height;
        moveLabel(p.label, r.x, r.y, show);
        if (show) placed.push(r);
      }
      const s = currentSpherical();
      const ratio = s.radius / defaultDistance();
      const minDeg = ratio > 0.85 ? 5 : ratio > 0.62 ? 3 : ratio > 0.42 ? 2 : 1;
      const order = nodes.slice().sort((a, b) => labelPriority(b) - labelPriority(a));
      for (const o of order) {
        let show = false, x = 0, y = 0;
        if (o.depth > 0 && eligible(o, minDeg)) {
          const must = o === state.selected || o === state.hover || (state.pair && (o === state.pair.a || o === state.pair.b));
          const gap = o.rpx + 3;
          // Above the pin first, then to the right, left, and below.
          const spots = [
            [o.sx - o.lw / 2, o.sy - gap - o.lh],
            [o.sx + gap, o.sy - o.lh / 2],
            [o.sx - gap - o.lw, o.sy - o.lh / 2],
            [o.sx - o.lw / 2, o.sy + gap],
          ];
          for (const [sx, sy] of must ? spots.slice(0, 1) : spots) {
            const r = { x: sx, y: sy, w: o.lw, h: o.lh };
            const inView = sx > 2 && sx + o.lw < width - 2 && sy > 2 && sy + o.lh < height - 2;
            if (inView && (must || !overlaps(r))) {
              show = true;
              x = sx;
              y = sy;
              placed.push(r);
              break;
            }
          }
        }
        moveLabel(o.label, x, y, show);
        o.label.classList.toggle("is-key", o === state.selected || (state.pair && (o === state.pair.a || o === state.pair.b)));
        o.label.classList.toggle("is-rival", rivalSet.has(o));
      }
    }

    // --- intro: floors rise from the bottom up, then the threads draw upward ---------------
    function stepIntro(now) {
      if (intro.done) return;
      if (!intro.t0) intro.t0 = now;
      const p = clamp((now - intro.t0) / intro.ms, 0, 1);
      plates.forEach((pl, i) => {
        const order = pl.floor ? pl.floor - 1 : 8 + i * 0.3;
        const k = ease(clamp((p * 1.5 - order * 0.045) / 0.28, 0, 1));
        pl.fill.material.opacity = PLATE_OPACITY * k;
        pl.edge.material.opacity = EDGE_OPACITY * k;
        pl.group.position.y = pl.y - (1 - k) * 10;
        for (const o of pl.nodes) setPin(o, Math.max(0.001, k));
      });
      pins.instanceMatrix.needsUpdate = true;
      const g = clamp((p - 0.42) / 0.5, 0, 1);
      for (const t of threads) {
        const n = Math.ceil(ease(g) * t.nseg);
        t.line.geometry.instanceCount = n;
        t.line.visible = n > 0 && state.cats.has(t.cat);
      }
      if (p >= 1) {
        intro.done = true;
        for (const t of threads) t.line.geometry.instanceCount = Infinity;
        for (const o of nodes) setPin(o, 1);
        pins.instanceMatrix.needsUpdate = true;
        labelsReady = true;
        applyState();
        hooks.onReady && hooks.onReady();
      }
    }

    // --- render loop -----------------------------------------------------------------------
    let visible = true, raf = 0, started = false, dirty = true;
    const markDirty = () => { dirty = true; };
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      const swaying = !interacted && !reduceMotion && intro.done && !tween && !state.selected && !state.pair && !state.floor;
      const busy = dirty || tween || !intro.done || swaying || flowList.length || Math.abs(offsetX - offsetTarget) > 0.5 || Math.abs(offsetY - offsetYTarget) > 0.5;
      if (!controls.update() && !busy) return;
      dirty = false;
      // Settle the projection centre toward the free space between overlays.
      if (Math.abs(offsetX - offsetTarget) > 0.5 || Math.abs(offsetY - offsetYTarget) > 0.5) {
        const k = reduceMotion ? 1 : 0.12;
        offsetX += (offsetTarget - offsetX) * k;
        offsetY += (offsetYTarget - offsetY) * k;
        camera.setViewOffset(width, height, -offsetX, -offsetY, width, height);
      }
      stepIntro(now);
      stepTween(now);
      if (swaying) {
        // A slow sway until the reader takes the controls.
        const s = currentSpherical();
        const th = DEFAULT.theta + Math.sin((now - intro.t0 - intro.ms) / 9000) * 0.22;
        camera.position.copy(spherePos(controls.target, s.radius, s.phi, th));
      }
      controls.update();
      stepParticles(now);
      renderer.render(scene, camera);
      projectAll();
      updateLabels();
    }

    function resize() {
      const r = container.getBoundingClientRect();
      width = Math.max(1, Math.round(r.width));
      height = Math.max(1, Math.round(r.height));
      renderer.setSize(width, height, false);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      camera.aspect = width / height;
      offsetTarget = (insets.left - insets.right) / 2;
      offsetYTarget = (insets.top - insets.bottom) / 2;
      offsetX = offsetTarget;
      offsetY = offsetYTarget;
      camera.setViewOffset(width, height, -offsetX, -offsetY, width, height);
      camera.updateProjectionMatrix();
      for (const m of allMats) m.resolution.set(width, height);
      dirty = true;
    }

    const ro = new ResizeObserver(() => {
      const before = defaultDistance();
      resize();
      if (!started) return;
      // Keep the same framing when the box changes size.
      if (!state.selected && !state.pair && !state.floor && !interacted) resetView(0);
      else if (Math.abs(defaultDistance() - before) > 1) controls.update();
    });
    ro.observe(container);
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting) && document.visibilityState !== "hidden";
    });
    io.observe(container);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") visible = false;
      else visible = container.getBoundingClientRect().bottom > 0;
    });

    resize();
    // Start a little further out and lower, and ease into the resting view.
    controls.target.copy(center);
    camera.position.copy(spherePos(center, defaultDistance() * (reduceMotion ? 1 : 1.18), DEFAULT.phi + (reduceMotion ? 0 : 0.06), DEFAULT.theta - (reduceMotion ? 0 : 0.5)));
    controls.update();
    if (!reduceMotion) flyTo(center, defaultDistance(), DEFAULT.phi, DEFAULT.theta, 2600);
    measureLabels();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { measureLabels(); markDirty(); });
    applyState();
    if (reduceMotion) {
      labelsReady = true;
      hooks.onReady && setTimeout(hooks.onReady, 0);
    }
    started = true;
    raf = requestAnimationFrame(frame);

    const counts = Object.fromEntries(CATEGORIES.map((c) => [c.key, threads.filter((t) => t.cat === c.key).length]));

    return {
      counts,
      select(id, { fly = true } = {}) {
        const o = byId.get(id);
        if (o) selectNode(o, { fly });
      },
      showPair(fromId, toId, edgeId) {
        const a = byId.get(fromId), b = byId.get(toId);
        if (!a || !b) return;
        state.selected = null;
        state.floor = null;
        state.pair = { a, b, edgeId };
        applyState();
        frameNodes([a, b], { minR: 90 });
        markInteracted();
      },
      focusFloor(key) {
        const p = plates.find((q) => q.key === key);
        if (p) focusFloor(p);
      },
      clear(opts = {}) { clear(opts); },
      setCategory(key, on) {
        if (on) state.cats.add(key);
        else state.cats.delete(key);
        applyState();
      },
      resetView() {
        markInteracted();
        clear({});
        resetView();
      },
      zoom,
      setInsets(next) {
        Object.assign(insets, next);
        offsetTarget = (insets.left - insets.right) / 2;
        offsetYTarget = (insets.top - insets.bottom) / 2;
      },
      setImmersive(on) {
        immersive = on;
        controls.enabled = on || !coarse;
        controls.enableZoom = on && coarse; // pinch to zoom while exploring on a phone
        canvas.style.touchAction = on || !coarse ? "none" : "pan-y";
        if (on) markInteracted();
      },
      get interacted() { return interacted; },
      resize,
    };
  }

  window.Map3D = { CATEGORIES, catOf, mount, webglAvailable, layout: computeLayout };
})();
