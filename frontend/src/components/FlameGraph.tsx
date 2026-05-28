import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";

interface FlameGraphProps {
  data: string;
  width?: number;
  height?: number;
}

interface FlameNode {
  name: string;
  value: number;
  children?: FlameNode[];
}

function parseFlameGraphText(text: string): FlameNode {
  const root: FlameNode = { name: "root", value: 0, children: [] };

  if (!text.trim()) {
    return root;
  }

  const lines = text.trim().split("\n");
  for (const line of lines) {
    const parts = line.trim().split(" ");
    if (parts.length < 2) continue;

    const count = parseInt(parts[parts.length - 1], 10);
    if (isNaN(count)) continue;

    const path = parts.slice(0, -1).join(" ").split(";");

    let current = root;
    root.value += count;

    for (let i = 0; i < path.length; i++) {
      const name = path[i];
      let child = current.children?.find((c) => c.name === name);
      if (!child) {
        child = { name, value: 0, children: [] };
        if (!current.children) current.children = [];
        current.children.push(child);
      }
      child.value += count;
      current = child;
    }
  }

  return root;
}

interface RectData {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  data: FlameNode;
  depth: number;
  parent: RectData | null;
  children?: RectData[];
}

function getColor(depth: number, index: number) {
  const hue = (index * 37 + depth * 17) % 360;
  const saturation = 70;
  const lightness = 45 + (depth % 3) * 8;
  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

export default function FlameGraph({ data, width = 1200, height = 600 }: FlameGraphProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hovered, setHovered] = useState<RectData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!svgRef.current) return;

    try {
      const root = parseFlameGraphText(data);

      d3.select(svgRef.current).selectAll("*").remove();

      const svg = d3
        .select(svgRef.current)
        .attr("width", width)
        .attr("height", height)
        .style("font-family", "JetBrains Mono, monospace");

      if (!root.children || root.children.length === 0 || root.value === 0) {
        svg
          .append("text")
          .attr("x", width / 2)
          .attr("y", height / 2)
          .attr("text-anchor", "middle")
          .attr("fill", "#6b7280")
          .attr("font-size", "14px")
          .text("暂无栈数据，请等待数据收集");
        setError(null);
        return;
      }

      const partition = d3.partition<FlameNode>().size([width, height]);

      const hierarchy = d3
        .hierarchy(root)
        .sum((d) => d.value)
        .sort((a, b) => b.value - a.value);

      const nodes = partition(hierarchy).descendants() as RectData[];

      const cellHeight = 18;
      const maxDepth = d3.max(nodes, (d) => d.depth) || 1;
      const adjustedHeight = Math.max(height, maxDepth * cellHeight + 40);

      svg.attr("height", adjustedHeight);

      const g = svg.append("g").attr("transform", "translate(0, 20)");

      const tooltip = d3
        .select("body")
        .append("div")
        .attr("class", "flamegraph-tooltip")
        .style("position", "absolute")
        .style("visibility", "hidden")
        .style("background", "#0a0e17")
        .style("border", "1px solid #00f0ff33")
        .style("border-radius", "6px")
        .style("padding", "8px 12px")
        .style("font-family", "JetBrains Mono, monospace")
        .style("font-size", "12px")
        .style("color", "#fff")
        .style("pointer-events", "none")
        .style("z-index", "1000")
        .style("box-shadow", "0 4px 20px rgba(0, 240, 255, 0.2)");

      const rects = g
        .selectAll("g")
        .data(nodes)
        .enter()
        .append("g")
        .attr("transform", (d) => `translate(${d.x0},${adjustedHeight - (d.depth + 1) * cellHeight})`);

      rects
        .append("rect")
        .attr("width", (d) => Math.max(0, d.x1 - d.x0 - 1))
        .attr("height", cellHeight - 1)
        .attr("fill", (d, i) => getColor(d.depth, i))
        .attr("rx", 2)
        .style("cursor", "pointer")
        .style("transition", "opacity 0.15s")
        .on("mouseover", function (event, d) {
          d3.select(this).style("opacity", 0.8);
          setHovered(d);
          const pct = ((d.data.value / root.value) * 100).toFixed(2);
          tooltip
            .style("visibility", "visible")
            .html(
              `<div style="color:#00f0ff;margin-bottom:4px">${d.data.name}</div><div>调用次数: ${d.data.value.toLocaleString()} (${pct}%)</div><div>调用深度: ${d.depth}</div>`
            );
        })
        .on("mousemove", function (event) {
          tooltip
            .style("top", event.pageY + 10 + "px")
            .style("left", event.pageX + 10 + "px");
        })
        .on("mouseout", function () {
          d3.select(this).style("opacity", 1);
          setHovered(null);
          tooltip.style("visibility", "hidden");
        });

      rects
        .append("text")
        .attr("x", 4)
        .attr("y", cellHeight / 2 + 4)
        .attr("font-size", "11px")
        .attr("fill", "#0a0e17")
        .attr("pointer-events", "none")
        .text((d) => {
          const w = d.x1 - d.x0;
          if (w < 30) return "";
          const name = d.data.name;
          const maxChars = Math.floor(w / 7);
          if (name.length <= maxChars) return name;
          return name.slice(0, maxChars - 3) + "...";
        });

      setError(null);
    } catch (err) {
      console.error("Flame graph render error:", err);
      setError("火焰图渲染失败");
    }

    return () => {
      if (svgRef.current) {
        d3.select(svgRef.current).selectAll("*").remove();
      }
      d3.selectAll(".flamegraph-tooltip").remove();
    };
  }, [data, width, height]);

  if (error) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500 font-sans">
        {error}
      </div>
    );
  }

  return (
    <div className="relative w-full overflow-auto rounded-lg border border-white/5 bg-dark-card/50 p-4">
      <svg ref={svgRef} className="min-w-full" />
      {hovered && (
        <div className="absolute bottom-3 left-4 text-xs text-gray-500 font-mono">
          当前选中: <span className="text-cyan-glow">{hovered.data.name}</span>
          <span className="mx-2">|</span>
          次数: <span className="text-white">{hovered.data.value.toLocaleString()}</span>
        </div>
      )}
    </div>
  );
}
