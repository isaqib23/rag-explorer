import { useMemo, useState, useRef } from "react";
import {
  Maximize2,
  Minimize2,
  Plus,
  Minus,
  RotateCcw,
  Info,
  Box,
  ChevronDown,
} from "lucide-react";
import { color, number, score, type Index, type Run } from "./core";

type Props = {
  idx: Index;
  run: Run | null;
  open: (id: number) => void;
  focus: number | null;
  hover: (id: number | null) => void;
  explain: () => void;
};
const tau = 2 * Math.PI;
const limit = (n: number) => Math.min(1, Math.max(-1, n));
const origin = [0, 0];
function layout(idx: Index, run: Run | null, grouped: boolean) {
  const query = run?.xy ?? origin;
  const scale = [0, 1].map((d) =>
    Math.max(0.00001, ...idx.xy.map((p) => Math.abs(p[d])), Math.abs(query[d])),
  );
  const sourceStats = idx.sources.map((source) => {
    const rows = idx.chunks
      .filter((c) => c.source === source)
      .map((c) => idx.xy[c.id]);
    return [0, 1].map((d) => {
      const mean = rows.reduce((s, p) => s + p[d], 0) / rows.length;
      const std = Math.sqrt(
        rows.reduce((s, p) => s + (p[d] - mean) ** 2, 0) / rows.length,
      );
      return { mean, std: std || 1 };
    });
  });
  const positions = idx.chunks.map(({ source, id }) => {
    const xy = idx.xy[id],
      rank = run?.hits.indexOf(id) ?? -1;
    if (!grouped)
      return [(xy[0] / scale[0]) * 275, (xy[1] / scale[1]) * 140, 0];
    // Exploded view: retrieved passages form an inner ring, sized by rank.
    if (rank >= 0 && run) {
      const a = (tau * rank) / run.hits.length - 2.78;
      const r = 0.84 + (rank / run.hits.length) * 0.45;
      return [Math.cos(a) * r * 114, Math.sin(a) * r * 70, 0];
    }
    const i = idx.sources.indexOf(source);
    const a = (tau * i) / idx.sources.length + 3.55;
    const stats = sourceStats[i];
    const [dx, dy] = xy.map((n, d) =>
      limit((n - stats[d].mean) / (stats[d].std * 2.3)),
    );
    const spread = idx.sources.length === 1 ? 2 : 1;
    const height = run ? limit(run.cosine[id] * 3) : 0;
    return [
      (spread === 1 ? Math.cos(a) * 223 : 0) + dx * 86 * spread,
      (spread === 1 ? Math.sin(a) * 112 : 0) + dy * 61 * spread,
      height * 29,
    ];
  });
  return {
    positions,
    query: grouped
      ? [0, 0, 0]
      : [(query[0] / scale[0]) * 275, (query[1] / scale[1]) * 140, 0],
  };
}
export function VectorMap({ idx, run, open, focus, hover, explain }: Props) {
  const [large, expand] = useState(false);
  const [zoom, scale] = useState(1);
  const [angle, rotate] = useState(0);
  const [grouped, group] = useState(true);
  const drag = useRef<number | null>(null);
  const map = useMemo(() => layout(idx, run, grouped), [idx, run, grouped]);
  function project([x, y, z]: number[]) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    return [
      350 + (x * c - y * s * 1.8) * zoom,
      195 + (x * s * 0.55 + y * c - z) * zoom,
    ];
  }
  const pts = map.positions.map(project);
  const [qx, qy] = project(map.query);
  const selected = focus === null ? null : idx.chunks[focus];
  const hits = run?.hits ?? [];
  const dialog = useRef<HTMLDialogElement>(null);
  const plot = (
    <section className="card map">
      <div className="panel-title">
        <Box />
        <h2>Vector space</h2>
        <button
          className="icon info"
          aria-label="About the vector map"
          onClick={explain}
        >
          <Info />
        </button>
        <label className="choice ml">
          <select
            aria-label="Projection"
            value={grouped ? "groups" : "pca"}
            onChange={(e) => group(e.target.value === "groups")}
          >
            <option value="groups">By source</option>
            <option value="pca">PCA 2D</option>
          </select>
          <ChevronDown />
        </label>
        <button
          className="icon"
          aria-label={large ? "Collapse map" : "Expand map"}
          onClick={() => {
            if (large) dialog.current?.close();
            else {
              expand(true);
              dialog.current?.showModal();
            }
          }}
        >
          {large ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div className="scene">
        <svg
          viewBox="0 0 700 380"
          role="img"
          aria-label="Interactive chunk embeddings. Drag to rotate and select a point to inspect its text."
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = e.clientX;
            }
          }}
          onPointerMove={(e) => {
            if (drag.current !== null) {
              rotate((a) => a + (e.clientX - drag.current!) * 0.007);
              drag.current = e.clientX;
            }
          }}
          onLostPointerCapture={() => (drag.current = null)}
        >
          <defs>
            <pattern
              id="grid"
              width="68"
              height="34"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M0 17L34 0 68 17 34 34Z"
                fill="none"
                stroke="#dad9ee"
                strokeWidth=".85"
              />
            </pattern>
            <radialGradient id="fade">
              <stop offset="0%" stopColor="white" />
              <stop offset="64%" stopColor="white" stopOpacity=".84" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </radialGradient>
            <mask id="edge">
              <ellipse cx="350" cy="206" rx="415" ry="222" fill="url(#fade)" />
            </mask>
          </defs>
          <g pointerEvents="none">
            {grouped && (
              <rect
                x="-80"
                y="-10"
                width="860"
                height="460"
                fill="url(#grid)"
                mask="url(#edge)"
              />
            )}
            {grouped &&
              pts.map(
                ([x, y], i) =>
                  i % 3 === 0 && (
                    <path
                      key={i}
                      d={`M${x} ${y}v${20 + Math.abs(map.positions[i][2])}`}
                      stroke={color(idx, idx.chunks[i].source)}
                      strokeOpacity=".17"
                    />
                  ),
              )}
            {hits.map((id) => (
              <line
                key={id}
                x1={qx}
                y1={qy}
                x2={pts[id][0]}
                y2={pts[id][1]}
                stroke={focus === id ? "#272238" : "#7764ba"}
                strokeWidth={focus === id ? 2.5 : 1.6}
                strokeDasharray="5 5"
              />
            ))}
          </g>
          {[...idx.chunks]
            .sort(
              (a, b) =>
                Number(hits.includes(a.id)) - Number(hits.includes(b.id)),
            )
            .map(({ id, source }) => {
              const [x, y] = pts[id],
                t = color(idx, source),
                hit = hits.includes(id),
                active = focus === id;
              const radius = active
                ? 8
                : hit
                  ? 7
                  : idx.chunks.length > 550
                    ? 2.6
                    : 3.9 + ((id * 47) % 13) / 9;
              return (
                <g
                  key={id}
                  transform={`translate(${x} ${y})`}
                  className="point"
                  onPointerEnter={() => hover(id)}
                  onPointerLeave={() => hover(null)}
                  onClick={() => {
                    if (large) dialog.current?.close();
                    hover(null);
                    open(id);
                  }}
                >
                  {(hit || active) && (
                    <>
                      <circle r={active ? 21 : 17} fill={t} opacity=".14" />
                      <circle
                        r="11"
                        fill="white"
                        stroke={t}
                        strokeWidth="1.6"
                      />
                    </>
                  )}
                  <circle
                    r={radius}
                    fill={t}
                    opacity={hit || active ? 1 : 0.64 + ((id * 7) % 10) * 0.037}
                    stroke="white"
                    strokeWidth=".85"
                  />
                </g>
              );
            })}
          {run && (
            <g transform={`translate(${qx} ${qy})`} pointerEvents="none">
              <circle r="24" fill="#6037ef" opacity=".11" />
              <circle r="15" fill="#252039" stroke="white" strokeWidth="2.8" />
              <path d="M0-9Q1-1 9 0Q1 1 0 9Q-1 1-9 0Q-1-1 0-9" fill="white" />
              <rect
                x="-29"
                y="-48"
                width="58"
                height="24"
                rx="7"
                fill="#252039"
              />
              <text
                textAnchor="middle"
                fill="white"
                y="-32"
                fontSize="12.5"
                fontWeight="600"
              >
                Query
              </text>
            </g>
          )}
        </svg>
        {selected && (
          <div className="tooltip">
            <b>
              {selected.source} · #{number(selected.id)}
            </b>{" "}
            {run && score(run, selected.id)}
            <br />
            {selected.text.slice(0, 105)}…
          </div>
        )}
        <div className="zoom">
          <button
            aria-label="Zoom in"
            disabled={zoom >= 3}
            onClick={() => scale((z) => z + 0.2)}
          >
            <Plus />
          </button>
          <button
            aria-label="Zoom out"
            disabled={zoom <= 0.5}
            onClick={() => scale((z) => z - 0.2)}
          >
            <Minus />
          </button>
          <button
            aria-label="Reset view"
            onClick={() => {
              scale(1);
              rotate(0);
            }}
          >
            <RotateCcw />
          </button>
        </div>
      </div>
      <div className="legend">
        {idx.sources.map((name) => (
          <span title={name} key={name}>
            <i style={{ background: color(idx, name) }} />
            {name.replace(/\.[^.]+$/, "").replaceAll("_", " ")}
          </span>
        ))}
      </div>
    </section>
  );
  return (
    <>
      {!large && plot}
      <dialog className="full" ref={dialog} onClose={() => expand(false)}>
        {large && plot}
      </dialog>
    </>
  );
}
